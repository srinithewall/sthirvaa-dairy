"""
Sthirvaa shed agent - runs on a computer at the farm (old laptop, mini PC, Raspberry Pi).

Every few minutes it takes a photo from each camera on the farm network, checks whether the photo
is usable (too dark? blurred?), and sends it to the dairy app. Around feed times it takes photos
more often. A heartbeat every minute tells the app the farm is online and lets "Take photo now"
in the app reach the cameras.

Camera sources (set in config.toml):
  http    - a snapshot URL. Phone with the "IP Webcam" app: http://PHONE_IP:8080/shot.jpg
            Most IP cameras also have one (Hikvision: /ISAPI/Streaming/channels/101/picture)
  rtsp    - an RTSP stream, e.g. rtsp://user:pass@192.168.1.64:554/Streaming/Channels/102
  webcam  - a camera plugged into this computer (index 0 is the first one)

Camera addresses and passwords never leave this computer. If the internet is down, photos are kept
in the outbox folder and sent when it comes back.

Usage:
  python shed_agent.py --test     take one photo from each camera into test_frames/, send nothing
  python shed_agent.py            run for ever
"""
from __future__ import annotations

import argparse
import json
import logging
import logging.handlers
import os
import sys
import threading
import time
import tomllib
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path

import cv2
import numpy as np
import requests

VERSION = "0.1.0"
HERE = Path(__file__).resolve().parent
log = logging.getLogger("shed-agent")


# ----------------------------------------------------------------------------- config

@dataclass
class Camera:
    key: str
    name: str
    type: str  # http | rtsp | webcam
    url: str = ""
    index: int = 0
    username: str = ""
    password: str = ""
    kind: str = ""  # phone | ip | webcam - shown in the app
    # Better-quality still for the scheduled photos (http cameras). The phone app's /photo.jpg is a
    # real camera photo; /shot.jpg (url) is a quick video frame, used for live view.
    photo_url: str = ""
    # Video stream for smoother live view (phone: http://IP:8080/video). Optional.
    live_url: str = ""
    # shed: cows, photo every few minutes plus feed-time bursts. store: store room (feed bags), own interval.
    role: str = "shed"
    # This camera's own photo interval in minutes; 0 = the shared one (the app's setting).
    every_minutes: int = 0

    def describe(self) -> str:
        if self.type == "webcam":
            return f"webcam #{self.index}"
        # Hide any password embedded in the URL.
        u = self.url
        if "@" in u and "://" in u:
            scheme, rest = u.split("://", 1)
            u = scheme + "://***@" + rest.split("@", 1)[1]
        return u


@dataclass
class BurstWindow:
    start: str  # "HH:MM"
    minutes: int
    upload_every_seconds: int = 120
    save_every_seconds: int = 30

    def active(self, now: datetime) -> bool:
        h, m = (int(x) for x in self.start.split(":"))
        begin = now.replace(hour=h, minute=m, second=0, microsecond=0)
        return begin <= now < begin + timedelta(minutes=self.minutes)


@dataclass
class Config:
    server: str
    token: str
    cameras: list[Camera]
    snapshot_minutes: int = 5
    max_width: int = 1920
    jpeg_quality: int = 88
    dark_below: float = 35.0
    blurred_below: float = 40.0
    outbox_dir: Path = HERE / "outbox"
    dataset_dir: Path | None = HERE / "dataset"
    outbox_max_files: int = 3000
    bursts: list[BurstWindow] = field(default_factory=list)
    live_fps: float = 8.0
    live_width: int = 640
    live_quality: int = 65


def load_config(path: Path) -> Config:
    with open(path, "rb") as f:
        raw = tomllib.load(f)
    srv = raw.get("server", {})
    cams = [Camera(key=c["key"], name=c.get("name", c["key"]), type=c.get("type", "http"), url=c.get("url", ""),
                   index=int(c.get("index", 0)), username=c.get("username", ""), password=c.get("password", ""),
                   photo_url=c.get("photo_url", ""), live_url=c.get("live_url", ""),
                   role=c.get("role", "shed").lower(),
                   every_minutes=int(c.get("every_minutes", 60 if c.get("role", "shed").lower() == "store" else 0)),
                   kind=c.get("kind", {"http": "phone", "rtsp": "ip", "webcam": "webcam"}.get(c.get("type", "http"), "")))
            for c in raw.get("camera", [])]
    if not cams:
        sys.exit("config: add at least one [[camera]]")
    keys = [c.key for c in cams]
    if len(keys) != len(set(keys)):
        sys.exit("config: every camera needs its own key")
    photo = raw.get("photos", {})
    store = raw.get("storage", {})
    live = raw.get("live", {})
    ds = store.get("dataset_dir", "dataset")
    return Config(
        server=srv.get("url", "").rstrip("/"),
        token=srv.get("device_token", ""),
        cameras=cams,
        snapshot_minutes=int(photo.get("every_minutes", 5)),
        max_width=int(photo.get("max_width", 1920)),
        jpeg_quality=int(photo.get("jpeg_quality", 88)),
        dark_below=float(photo.get("dark_below", 35)),
        blurred_below=float(photo.get("blurred_below", 40)),
        outbox_dir=(HERE / store.get("outbox_dir", "outbox")),
        dataset_dir=(HERE / ds) if ds else None,
        outbox_max_files=int(store.get("outbox_max_files", 3000)),
        bursts=[BurstWindow(start=b["start"], minutes=int(b.get("minutes", 90)),
                            upload_every_seconds=int(b.get("upload_every_seconds", 120)),
                            save_every_seconds=int(b.get("save_every_seconds", 30)))
                for b in raw.get("burst", [])],
        live_fps=float(live.get("fps", 8)),
        live_width=int(live.get("max_width", 640)),
        live_quality=int(live.get("jpeg_quality", 65)),
    )


# ----------------------------------------------------------------------------- grabbing

class GrabError(Exception):
    pass


def grab(cam: Camera, photo: bool = True) -> tuple[np.ndarray, bytes | None]:
    """One frame from the camera as a BGR image, plus the camera's own JPEG bytes when it sent one."""
    if cam.type == "http":
        url = cam.photo_url if photo and cam.photo_url else cam.url
        auth = (cam.username, cam.password) if cam.username else None
        try:
            # A full photo (autofocus, noise reduction) can take a few seconds on a phone.
            r = requests.get(url, auth=auth, timeout=30)
        except requests.RequestException as e:
            raise GrabError(f"cannot reach camera: {e.__class__.__name__}") from e
        if r.status_code == 401:
            # Many IP cameras want digest auth.
            r = requests.get(url, auth=requests.auth.HTTPDigestAuth(cam.username, cam.password), timeout=30)
        if r.status_code != 200:
            raise GrabError(f"camera answered HTTP {r.status_code}")
        img = cv2.imdecode(np.frombuffer(r.content, np.uint8), cv2.IMREAD_COLOR)
        if img is None:
            raise GrabError("camera did not send a picture")
        return img, r.content

    if cam.type in ("rtsp", "webcam"):
        src = cam.url if cam.type == "rtsp" else cam.index
        cap = cv2.VideoCapture(src, cv2.CAP_FFMPEG) if cam.type == "rtsp" else cv2.VideoCapture(src)
        try:
            if not cap.isOpened():
                raise GrabError("cannot open stream")
            frame = None
            # Skip the first frames: they are often stale or grey while the stream starts.
            for _ in range(8 if cam.type == "rtsp" else 5):
                ok, f = cap.read()
                if ok:
                    frame = f
            if frame is None:
                raise GrabError("stream gave no frame")
            return frame, None
        finally:
            cap.release()

    raise GrabError(f"unknown camera type '{cam.type}'")


def measure(img: np.ndarray, cfg: Config) -> tuple[float, float, str]:
    """Brightness (0-255), sharpness (Laplacian variance at 640 px wide) and a verdict."""
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    h, w = gray.shape
    if w > 640:
        gray = cv2.resize(gray, (640, int(h * 640 / w)), interpolation=cv2.INTER_AREA)
    brightness = float(gray.mean())
    sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    if brightness < cfg.dark_below:
        verdict = "DARK"
    elif sharpness < cfg.blurred_below:
        verdict = "BLURRED"
    else:
        verdict = "OK"
    return round(brightness, 1), round(sharpness, 1), verdict


def encode(img: np.ndarray, cfg: Config, original: bytes | None = None) -> tuple[bytes, int, int]:
    h, w = img.shape[:2]
    # The camera's own JPEG needs no second compression when it is already small enough.
    # (Only when it is a sensible size: a phone at 100% quality sends ~2 MB for 720p.)
    if original and original[:2] == b"\xff\xd8" and w <= cfg.max_width and len(original) <= 600_000:
        return original, w, h
    if w > cfg.max_width:
        img = cv2.resize(img, (cfg.max_width, int(h * cfg.max_width / w)), interpolation=cv2.INTER_AREA)
        h, w = img.shape[:2]
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, cfg.jpeg_quality])
    if not ok:
        raise GrabError("could not encode photo")
    return buf.tobytes(), w, h


# ----------------------------------------------------------------------------- agent

class StreamReader:
    """Reads a video stream on its own thread and keeps only the newest frame."""

    def __init__(self, source):
        self.source = source
        self.frame = None
        self.error = ""
        self.ready = threading.Event()
        self.closed = threading.Event()
        threading.Thread(target=self._run, daemon=True).start()

    def _run(self) -> None:
        src = self.source
        cap = cv2.VideoCapture(src, cv2.CAP_FFMPEG) if isinstance(src, str) else cv2.VideoCapture(src)
        try:
            if not cap.isOpened():
                self.error = "cannot open video stream"
                self.ready.set()
                return
            fails = 0
            while not self.closed.is_set():
                ok, f = cap.read()
                if not ok:
                    fails += 1
                    if fails > 50:
                        self.error = "video stream stopped"
                        self.frame = None
                        self.ready.set()
                        return
                    time.sleep(0.05)
                    continue
                fails = 0
                self.frame = f
                self.ready.set()
        finally:
            cap.release()

    def latest(self, timeout: float):
        self.ready.wait(timeout)
        return self.frame

    def close(self) -> None:
        self.closed.set()


class Agent:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.http = requests.Session()
        self.http.headers["X-Shed-Token"] = cfg.token
        self.http.headers["User-Agent"] = f"sthirvaa-shed-agent/{VERSION}"
        self.status: dict[str, tuple[str, str]] = {c.key: ("OK", "") for c in cfg.cameras}
        self.capture_now = threading.Event()
        self.stop = threading.Event()
        self.cfg.outbox_dir.mkdir(parents=True, exist_ok=True)

    # --- server calls

    def heartbeat(self) -> None:
        body = {"agentVersion": VERSION, "cameras": [
            {"key": c.key, "name": c.name, "kind": c.kind, "role": c.role,
             "status": self.status[c.key][0], "error": self.status[c.key][1]}
            for c in self.cfg.cameras]}
        try:
            r = self.http.post(f"{self.cfg.server}/api/shed/agent/heartbeat", json=body, timeout=20)
            if r.status_code == 401:
                log.error("Server refused the device token. Create a new one in the app (Shed > Setup).")
                return
            r.raise_for_status()
            reply = r.json()
            minutes = int(reply.get("snapshotMinutes") or self.cfg.snapshot_minutes)
            if minutes != self.cfg.snapshot_minutes:
                log.info("Photo interval is now %s min (set in the app)", minutes)
                self.cfg.snapshot_minutes = minutes
            if reply.get("captureNow"):
                log.info("App asked for a photo now")
                self.capture_now.set()
        except requests.RequestException as e:
            log.warning("Heartbeat failed (internet down?): %s", e.__class__.__name__)

    def upload(self, meta: dict, jpeg: bytes) -> bool:
        try:
            r = self.http.post(f"{self.cfg.server}/api/shed/agent/snapshot", data=meta,
                               files={"file": ("photo.jpg", jpeg, "image/jpeg")}, timeout=60)
            if r.status_code == 401:
                log.error("Server refused the device token; keeping photo in outbox.")
                return False
            if 400 <= r.status_code < 500:
                log.error("Server rejected photo (%s): %s - dropping it", r.status_code, r.text[:200])
                return True  # retrying will not help
            r.raise_for_status()
            return True
        except requests.RequestException as e:
            log.warning("Upload failed (%s); photo kept in outbox", e.__class__.__name__)
            return False

    def queue(self, meta: dict, jpeg: bytes) -> None:
        name = f"{datetime.now().strftime('%Y%m%d-%H%M%S')}-{meta['cameraKey']}-{uuid.uuid4().hex[:6]}"
        (self.cfg.outbox_dir / f"{name}.jpg").write_bytes(jpeg)
        (self.cfg.outbox_dir / f"{name}.json").write_text(json.dumps(meta))
        files = sorted(self.cfg.outbox_dir.glob("*.json"))
        # Long outage: keep the newest photos, drop the oldest.
        for old in files[: max(0, len(files) - self.cfg.outbox_max_files)]:
            old.unlink(missing_ok=True)
            old.with_suffix(".jpg").unlink(missing_ok=True)

    def flush_outbox(self, limit: int = 30) -> None:
        for meta_file in sorted(self.cfg.outbox_dir.glob("*.json"))[:limit]:
            jpg = meta_file.with_suffix(".jpg")
            if not jpg.exists():
                meta_file.unlink(missing_ok=True)
                continue
            if not self.upload(json.loads(meta_file.read_text()), jpg.read_bytes()):
                return  # still offline
            meta_file.unlink(missing_ok=True)
            jpg.unlink(missing_ok=True)
            log.info("Sent queued photo %s", jpg.name)

    # --- photos

    def take(self, cam: Camera, kind: str, upload: bool = True) -> None:
        taken = datetime.now().astimezone()
        try:
            img, raw = grab(cam)
        except Exception as e:  # noqa: BLE001 - any failure is reported, never crashes the loop
            msg = str(e)[:250]
            if self.status[cam.key] != ("ERROR", msg):
                log.warning("%s: %s", cam.name, msg)
            self.status[cam.key] = ("ERROR", msg)
            return
        if self.status[cam.key][0] == "ERROR":
            log.info("%s is back", cam.name)
        self.status[cam.key] = ("OK", "")
        brightness, sharpness, verdict = measure(img, self.cfg)
        jpeg, w, h = encode(img, self.cfg, raw)

        if self.cfg.dataset_dir is not None:
            # Every frame is kept locally to label later for the AI models (milestone M2).
            day = self.cfg.dataset_dir / taken.strftime("%Y-%m-%d") / cam.key
            day.mkdir(parents=True, exist_ok=True)
            (day / f"{taken.strftime('%H%M%S')}-{kind.lower()}.jpg").write_bytes(jpeg)

        if not upload:
            return
        meta = {"cameraKey": cam.key, "cameraName": cam.name, "cameraKind": cam.kind, "cameraRole": cam.role,
                "takenAt": taken.isoformat(timespec="seconds"), "kind": kind, "width": str(w), "height": str(h),
                "brightness": str(brightness), "sharpness": str(sharpness), "quality": verdict}
        log.info("%s %s: %s (brightness %s, sharpness %s, %s KB)", cam.name, kind.lower(), verdict,
                 brightness, sharpness, len(jpeg) // 1024)
        if not self.upload(meta, jpeg):
            self.queue(meta, jpeg)

    def take_all(self, kind: str, upload: bool = True, cams: list | None = None) -> None:
        cams = self.cfg.cameras if cams is None else cams
        if not cams:
            return
        threads = [threading.Thread(target=self.take, args=(c, kind, upload), daemon=True) for c in cams]
        for t in threads:
            t.start()
        for t in threads:
            t.join(timeout=90)

    # --- live view

    def live_frame(self, cam: Camera, readers: dict) -> np.ndarray:
        """A frame for live view. A video stream (RTSP, webcam, or the phone's /video) is read
        continuously in the background so each frame sent is the newest one, not a stale buffer."""
        source = cam.live_url or (cam.url if cam.type == "rtsp" else None)
        if cam.type == "webcam":
            source = cam.index
        if source is None:
            return grab(cam, photo=False)[0]  # snapshot-only camera: one photo per frame
        reader = readers.get(cam.key)
        if reader is None:
            reader = StreamReader(source)
            readers[cam.key] = reader
        frame = reader.latest(timeout=8)
        if frame is None:
            reader.close()
            readers.pop(cam.key, None)
            raise GrabError(reader.error or "stream gave no frame")
        return frame

    def live_loop(self) -> None:
        """While someone watches a camera in the app, send it about live_fps frames a second."""
        by_key = {c.key: c for c in self.cfg.cameras}
        readers: dict = {}
        wanted: set[str] = set()
        last_poll = 0.0
        while not self.stop.is_set():
            t0 = time.monotonic()
            if not wanted or t0 - last_poll > 5:
                last_poll = t0
                try:
                    r = self.http.post(f"{self.cfg.server}/api/shed/agent/live-poll", timeout=10)
                    reply = r.json() if r.ok else {}
                    now_wanted = set(reply.get("cameras", []))
                    if reply.get("captureNow"):
                        log.info("App asked for a photo now")
                        self.capture_now.set()
                except (requests.RequestException, ValueError):
                    now_wanted = set()
                started = now_wanted - wanted
                if started:
                    log.info("Live view opened: %s", ", ".join(sorted(started)))
                for gone in wanted - now_wanted:
                    log.info("Live view closed: %s", gone)
                    reader = readers.pop(gone, None)
                    if reader is not None:
                        reader.close()
                wanted = {k for k in now_wanted if k in by_key}
            if not wanted:
                self.stop.wait(2)
                continue
            for key in list(wanted):
                try:
                    img = self.live_frame(by_key[key], readers)
                    h, w = img.shape[:2]
                    if w > self.cfg.live_width:
                        img = cv2.resize(img, (self.cfg.live_width, int(h * self.cfg.live_width / w)), interpolation=cv2.INTER_AREA)
                    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, self.cfg.live_quality])
                    r = self.http.post(f"{self.cfg.server}/api/shed/agent/live-frame", data={"cameraKey": key},
                                       files={"file": ("live.jpg", buf.tobytes(), "image/jpeg")}, timeout=15)
                    if r.ok and not r.json().get("continue", False):
                        wanted.discard(key)
                        log.info("Live view closed: %s", key)
                except Exception as e:  # noqa: BLE001 - keep trying while the viewer is open
                    log.warning("Live %s: %s", key, str(e)[:120])
            spare = 1.0 / max(0.2, self.cfg.live_fps) - (time.monotonic() - t0)
            if spare > 0:
                self.stop.wait(spare)

    # --- loops

    def heartbeat_loop(self) -> None:
        while not self.stop.is_set():
            self.heartbeat()
            self.stop.wait(60)

    def run(self) -> None:
        log.info("Shed agent %s starting: %d camera(s), server %s", VERSION, len(self.cfg.cameras), self.cfg.server)
        for c in self.cfg.cameras:
            log.info("  %s [%s] %s", c.name, c.key, c.describe())
        threading.Thread(target=self.heartbeat_loop, daemon=True).start()
        threading.Thread(target=self.live_loop, daemon=True).start()

        last_slot: dict[str, datetime] = {}
        last_burst_upload = 0.0
        last_burst_save = 0.0
        last_flush = 0.0
        while not self.stop.is_set():
            now = datetime.now()
            # Photos land on round times (06:00, 06:05...; a store camera on the hour) so cameras line up.
            due = []
            for c in self.cfg.cameras:
                every = c.every_minutes or self.cfg.snapshot_minutes
                mins = now.hour * 60 + now.minute
                slot = now.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(minutes=mins - mins % every)
                if last_slot.get(c.key) != slot:
                    last_slot[c.key] = slot
                    due.append(c)
            shed_cams = [c for c in self.cfg.cameras if c.role == "shed"]

            if self.capture_now.is_set():
                self.capture_now.clear()
                self.take_all("MANUAL")
            elif due:
                self.take_all("SCHEDULED", cams=due)
                # A scheduled photo also counts as the burst photo; don't take a second one at once.
                if any(c.role == "shed" for c in due):
                    last_burst_upload = last_burst_save = time.monotonic()
            else:
                # Feed-time bursts are for the cows only, not the store room.
                burst = next((b for b in self.cfg.bursts if b.active(now)), None)
                t = time.monotonic()
                if burst and t - last_burst_upload >= burst.upload_every_seconds:
                    last_burst_upload = last_burst_save = t
                    self.take_all("BURST", cams=shed_cams)
                elif burst and self.cfg.dataset_dir and t - last_burst_save >= burst.save_every_seconds:
                    last_burst_save = t
                    self.take_all("BURST", upload=False, cams=shed_cams)

            if time.monotonic() - last_flush > 60:
                last_flush = time.monotonic()
                self.flush_outbox()
            self.stop.wait(2)


def run_test(cfg: Config) -> None:
    out = HERE / "test_frames"
    out.mkdir(exist_ok=True)
    print(f"Testing {len(cfg.cameras)} camera(s)...")
    for c in cfg.cameras:
        try:
            start = time.monotonic()
            img, raw = grab(c)
            b, s, v = measure(img, cfg)
            jpeg, w, h = encode(img, cfg, raw)
            path = out / f"{c.key}.jpg"
            path.write_bytes(jpeg)
            print(f"  OK   {c.name}: {img.shape[1]}x{img.shape[0]} -> {w}x{h}, {len(jpeg)//1024} KB, "
                  f"brightness {b}, sharpness {s} => {v}  ({time.monotonic()-start:.1f}s)  saved {path}")
        except Exception as e:  # noqa: BLE001
            print(f"  FAIL {c.name} ({c.describe()}): {e}")
    if cfg.server and cfg.token:
        try:
            r = requests.post(f"{cfg.server}/api/shed/agent/heartbeat", headers={"X-Shed-Token": cfg.token},
                              json={"agentVersion": VERSION, "cameras": []}, timeout=20)
            print(f"Server: HTTP {r.status_code} {'(token OK)' if r.ok else r.text[:200]}")
        except requests.RequestException as e:
            print(f"Server: cannot reach {cfg.server}: {e.__class__.__name__}")


def setup_logging() -> None:
    (HERE / "logs").mkdir(exist_ok=True)
    fmt = logging.Formatter("%(asctime)s %(levelname)s %(message)s", "%Y-%m-%d %H:%M:%S")
    fh = logging.handlers.RotatingFileHandler(HERE / "logs" / "agent.log", maxBytes=2_000_000, backupCount=5, encoding="utf-8")
    fh.setFormatter(fmt)
    sh = logging.StreamHandler()
    sh.setFormatter(fmt)
    log.addHandler(fh)
    log.addHandler(sh)
    log.setLevel(logging.INFO)


def main() -> None:
    p = argparse.ArgumentParser(description="Sthirvaa shed camera agent")
    p.add_argument("--config", default=str(HERE / "config.toml"))
    p.add_argument("--test", action="store_true", help="take one photo per camera into test_frames/ and check the server")
    a = p.parse_args()
    cfg_path = Path(a.config)
    if not cfg_path.exists():
        sys.exit(f"No {cfg_path.name} yet: copy config.example.toml to config.toml and fill it in.")
    cfg = load_config(cfg_path)
    if a.test:
        run_test(cfg)
        return
    if not cfg.server or not cfg.token:
        sys.exit("config: set [server] url and device_token")
    setup_logging()
    agent = Agent(cfg)
    try:
        agent.run()
    except KeyboardInterrupt:
        log.info("Stopped")


if __name__ == "__main__":
    os.chdir(HERE)
    main()
