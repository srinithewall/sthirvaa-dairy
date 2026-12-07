package com.dairy.service.shed;

import com.dairy.model.shed.*;
import com.dairy.repo.shed.*;
import com.dairy.repository.SettingRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * The shed monitor's server side: devices at the farm send camera photos and heartbeats here,
 * staff read the latest photos and log weighed feed. Alerts live in ShedAlertService.
 */
@Service
public class ShedService {

    private static final Logger log = LoggerFactory.getLogger(ShedService.class);
    public static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Set<String> KINDS = Set.of("SCHEDULED", "BURST", "MANUAL");
    private static final Set<String> QUALITIES = Set.of("OK", "DARK", "BLURRED");

    /** Store room cameras photograph the feed bags once an hour. */
    public static final int STORE_MINUTES = 60;

    /** A device is online when it sent a heartbeat within this many minutes. */
    public static final int ONLINE_MINUTES = 3;

    private final ShedDeviceRepository devices;
    private final ShedCameraRepository cameras;
    private final ShedSnapshotRepository snapshots;
    private final FeedWeighingRepository weighings;
    private final ShedAlertService alerts;
    private final SettingRepository settings;
    private final S3Client s3;
    private final CowDetector detector;
    private final BreedClassifier breeds;
    private final ShedBreedExampleRepository examples;
    private final com.dairy.repo.HerdRepository herds;
    private final BagCounter bags;
    private final StoreBagChangeRepository bagChanges;
    private static final com.fasterxml.jackson.databind.ObjectMapper JSON = new com.fasterxml.jackson.databind.ObjectMapper();

    @Value("${r2.bucket}")
    private String bucket;

    @Value("${r2.public-url}")
    private String publicUrl;

    public ShedService(ShedDeviceRepository devices, ShedCameraRepository cameras, ShedSnapshotRepository snapshots,
                       FeedWeighingRepository weighings, ShedAlertService alerts, SettingRepository settings, S3Client s3,
                       CowDetector detector, BreedClassifier breeds, ShedBreedExampleRepository examples,
                       com.dairy.repo.HerdRepository herds, BagCounter bags, StoreBagChangeRepository bagChanges) {
        this.bags = bags;
        this.bagChanges = bagChanges;
        this.detector = detector;
        this.breeds = breeds;
        this.examples = examples;
        this.herds = herds;
        this.devices = devices;
        this.cameras = cameras;
        this.snapshots = snapshots;
        this.weighings = weighings;
        this.alerts = alerts;
        this.settings = settings;
        this.s3 = s3;
    }

    public static LocalDateTime now() {
        return LocalDateTime.now(IST);
    }

    /** Minutes between scheduled photos; the agent reads it from each heartbeat reply. */
    public int snapshotMinutes() {
        return settings.findById("shed_snapshot_minutes")
            .map(s -> parseInt(s.getSettingValue(), 5))
            .map(m -> Math.max(1, Math.min(60, m)))
            .orElse(5);
    }

    // ---------------------------------------------------------------- devices

    public record NewToken(ShedDevice device, String token) {}

    @Transactional
    public NewToken createDevice(String name) {
        if (name == null || name.isBlank()) throw new IllegalArgumentException("Enter a name for the device.");
        ShedDevice d = new ShedDevice();
        d.setName(name.trim());
        d.setCreatedAt(now());
        String token = newToken();
        d.setTokenHash(sha256(token));
        return new NewToken(devices.save(d), token);
    }

    @Transactional
    public NewToken rotateToken(Long id) {
        ShedDevice d = devices.findById(id).orElseThrow(() -> new IllegalArgumentException("Device not found."));
        String token = newToken();
        d.setTokenHash(sha256(token));
        return new NewToken(devices.save(d), token);
    }

    @Transactional
    public void retireDevice(Long id) {
        devices.findById(id).ifPresent(d -> {
            d.setActive(false);
            // A retired device's token must never work again.
            d.setTokenHash(sha256(newToken()));
            devices.save(d);
            alerts.resolveForDevice(d.getId());
        });
    }

    @Transactional
    public void requestCapture(Long id) {
        ShedDevice d = devices.findById(id).filter(ShedDevice::getActive)
            .orElseThrow(() -> new IllegalArgumentException("Device not found."));
        d.setCaptureRequestedAt(now());
        devices.save(d);
    }

    /** Takes (and clears) a pending "Take photo now" request for this device. */
    @Transactional
    public boolean takeCaptureRequest(ShedDevice device) {
        if (device.getCaptureRequestedAt() == null) return false;
        device.setCaptureRequestedAt(null);
        devices.save(device);
        return true;
    }

    /** The device a token belongs to, or empty when the token is unknown or retired. */
    public Optional<ShedDevice> authenticate(String token) {
        if (token == null || token.isBlank()) return Optional.empty();
        return devices.findByTokenHashAndActiveTrue(sha256(token.trim()));
    }

    // ---------------------------------------------------------------- agent calls

    public record CameraReport(String key, String name, String kind, String role, String status, String error) {}

    /** Records a heartbeat and returns what the agent should do next. */
    @Transactional
    public Map<String, Object> heartbeat(ShedDevice device, String agentVersion, String ip, List<CameraReport> reports) {
        LocalDateTime now = now();
        device.setLastSeenAt(now);
        device.setLastIp(ip);
        if (agentVersion != null) device.setAgentVersion(agentVersion.length() > 20 ? agentVersion.substring(0, 20) : agentVersion);
        boolean capture = device.getCaptureRequestedAt() != null;
        device.setCaptureRequestedAt(null);
        devices.save(device);
        alerts.resolve("AGENT_OFFLINE:" + device.getId());

        for (CameraReport r : reports == null ? List.<CameraReport>of() : reports) {
            if (r.key() == null || r.key().isBlank()) continue;
            ShedCamera c = camera(device, r.key(), r.name(), r.kind(), r.role());
            c.setStatus("ERROR".equalsIgnoreCase(r.status()) ? "ERROR" : "OK");
            c.setLastError(r.error() == null || r.error().isBlank() ? null : truncate(r.error(), 300));
            c.setLastStatusAt(now);
            cameras.save(c);
        }

        Map<String, Object> reply = new LinkedHashMap<>();
        reply.put("serverTime", now.toString());
        reply.put("snapshotMinutes", snapshotMinutes());
        reply.put("captureNow", capture);
        return reply;
    }

    @Transactional
    public ShedSnapshot saveSnapshot(ShedDevice device, String cameraKey, String cameraName, String cameraKind,
                                     String cameraRole, MultipartFile file, String takenAt, String kind, Integer width, Integer height,
                                     Double brightness, Double sharpness, String quality) throws Exception {
        if (file == null || file.isEmpty()) throw new IllegalArgumentException("No photo in the upload.");
        if (cameraKey == null || cameraKey.isBlank()) throw new IllegalArgumentException("cameraKey is required.");
        String type = file.getContentType();
        if (type == null || !type.startsWith("image/")) throw new IllegalArgumentException("Only images can be uploaded.");

        LocalDateTime when = parseTime(takenAt);
        ShedCamera cam = camera(device, cameraKey, cameraName, cameraKind, cameraRole);

        String key = "shed/" + device.getId() + "/" + when.toLocalDate() + "/" + safe(cameraKey) + "-"
            + when.format(DateTimeFormatter.ofPattern("HHmmss")) + "-" + UUID.randomUUID().toString().substring(0, 8) + ".jpg";
        s3.putObject(PutObjectRequest.builder().bucket(bucket).key(key).contentType("image/jpeg").build(),
            RequestBody.fromBytes(file.getBytes()));

        ShedSnapshot s = new ShedSnapshot();
        s.setCameraId(cam.getId());
        s.setTakenAt(when);
        s.setObjectKey(key);
        s.setImageUrl(publicUrl + (publicUrl.endsWith("/") ? "" : "/") + key);
        s.setKind(kind != null && KINDS.contains(kind.toUpperCase()) ? kind.toUpperCase() : "SCHEDULED");
        s.setWidth(width);
        s.setHeight(height);
        s.setSizeBytes((int) file.getSize());
        s.setBrightness(brightness);
        s.setSharpness(sharpness);
        s.setQuality(quality != null && QUALITIES.contains(quality.toUpperCase()) ? quality.toUpperCase() : "OK");
        snapshots.save(s);

        if (cam.getLastSnapshotAt() == null || when.isAfter(cam.getLastSnapshotAt())) {
            cam.setLastSnapshotAt(when);
            cam.setStatus("OK");
            cam.setLastError(null);
            cameras.save(cam);
        }
        // A photo is proof of life for both the camera and the device.
        device.setLastSeenAt(now());
        devices.save(device);
        alerts.resolve("CAMERA_OFFLINE:" + cam.getId());
        alerts.resolve("AGENT_OFFLINE:" + device.getId());
        if (cam.isStore()) {
            try {
                countBags(cam, s, file.getBytes());
            } catch (Exception e) {
                log.warn("Bag count failed for photo {}: {}", s.getId(), e.toString());
            }
        }
        return s;
    }

    // ---------------------------------------------------------------- store room

    /**
     * Counts the feed bags in a store room photo. A new count becomes the stock only when the next
     * usable photo shows the same number, so someone walking past or a bag half-hidden for one
     * photo does not write a false change into the history. Dark, blurred or person-in-the-way
     * photos are kept but not counted.
     */
    private void countBags(ShedCamera cam, ShedSnapshot s, byte[] bytes) throws Exception {
        if (!bags.available()) return;
        if (!"OK".equals(s.getQuality())) {
            s.setBagSkip(s.getQuality());
            snapshots.save(s);
            return;
        }
        BagCounter.Result r = bags.count(bytes);
        s.setBagCount(r.bags());
        s.setDetections(JSON.writeValueAsString(r.boxes()));
        s.setCountModel(truncate(bags.model(), 30));
        s.setCountedAt(now());
        s.setCountMs((int) r.millis());
        if (r.person()) {
            s.setBagSkip("PERSON");
            snapshots.save(s);
            return;
        }
        snapshots.save(s);

        int n = r.bags();
        if (cam.getBagCount() == null) {
            // First count ever: the starting stock.
            recordBagChange(cam, s, null, n, s.getTakenAt());
        } else if (n == cam.getBagCount()) {
            cam.setBagPending(null);
            cam.setBagPendingSnapshotId(null);
        } else if (cam.getBagPending() != null && n == cam.getBagPending()) {
            ShedSnapshot first = cam.getBagPendingSnapshotId() == null ? s
                : snapshots.findById(cam.getBagPendingSnapshotId()).orElse(s);
            recordBagChange(cam, first, cam.getBagCount(), n, first.getTakenAt());
        } else {
            cam.setBagPending(n);
            cam.setBagPendingSnapshotId(s.getId());
        }
        cameras.save(cam);
    }

    private void recordBagChange(ShedCamera cam, ShedSnapshot s, Integer from, int to, LocalDateTime at) {
        StoreBagChange ch = new StoreBagChange();
        ch.setCameraId(cam.getId());
        ch.setChangedAt(at);
        ch.setConfirmedAt(now());
        ch.setFromCount(from);
        ch.setToCount(to);
        ch.setDelta(from == null ? null : to - from);
        ch.setSnapshotId(s.getId());
        ch.setImageUrl(s.getImageUrl());
        if (from != null) {
            bagChanges.findByCameraIdOrderByChangedAtDesc(cam.getId(), org.springframework.data.domain.PageRequest.of(0, 1))
                .stream().findFirst().ifPresent(prev -> ch.setBeforeImageUrl(prev.getImageUrl()));
        }
        bagChanges.save(ch);
        cam.setBagCount(to);
        cam.setBagCountAt(at);
        cam.setBagPending(null);
        cam.setBagPendingSnapshotId(null);
    }

    /** Store room screen: the confirmed stock, the last photo with its bags outlined, and every change. */
    public Map<String, Object> storeRoom(Long cameraId) throws Exception {
        ShedCamera cam = cameras.findById(cameraId).orElseThrow(() -> new IllegalArgumentException("Camera not found."));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("available", bags.available());
        out.put("bagCount", cam.getBagCount());
        out.put("bagCountAt", cam.getBagCountAt());
        out.put("pending", cam.getBagPending());
        ShedSnapshot last = snapshots.findFirstByCameraIdOrderByTakenAtDesc(cameraId).orElse(null);
        out.put("snapshot", last);
        out.put("detections", last == null || last.getDetections() == null || last.getBagCount() == null ? List.of()
            : JSON.readValue(last.getDetections(), List.class));
        out.put("history", bagChanges.findByCameraIdOrderByChangedAtDesc(cameraId, org.springframework.data.domain.PageRequest.of(0, 200)));
        return out;
    }

    private ShedCamera camera(ShedDevice device, String key, String name, String kind, String role) {
        String k = truncate(key.trim(), 40);
        ShedCamera c = cameras.findByDeviceIdAndCameraKey(device.getId(), k).orElseGet(() -> {
            ShedCamera n = new ShedCamera();
            n.setDeviceId(device.getId());
            n.setCameraKey(k);
            n.setName(k);
            n.setCreatedAt(now());
            return n;
        });
        if (name != null && !name.isBlank()) c.setName(truncate(name.trim(), 80));
        if (kind != null && !kind.isBlank()) c.setKind(truncate(kind.trim().toLowerCase(), 20));
        if (role != null && !role.isBlank()) c.setRole("STORE".equalsIgnoreCase(role.trim()) ? "STORE" : "SHED");
        return cameras.save(c);
    }

    // ---------------------------------------------------------------- screens

    public Map<String, Object> overview() {
        LocalDateTime now = now();
        LocalDateTime midnight = now.toLocalDate().atStartOfDay();
        int minutes = snapshotMinutes();
        List<ShedDevice> active = devices.findByActiveTrueOrderByIdAsc();
        Map<Long, ShedDevice> byId = new HashMap<>();
        active.forEach(d -> byId.put(d.getId(), d));

        List<Map<String, Object>> deviceRows = new ArrayList<>();
        for (ShedDevice d : active) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", d.getId());
            m.put("name", d.getName());
            m.put("lastSeenAt", d.getLastSeenAt());
            m.put("online", isOnline(d, now));
            m.put("agentVersion", d.getAgentVersion());
            m.put("captureRequested", d.getCaptureRequestedAt() != null);
            deviceRows.add(m);
        }

        List<Map<String, Object>> cameraRows = new ArrayList<>();
        List<ShedCamera> cams = active.isEmpty() ? List.of() : cameras.findByDeviceIdInOrderByIdAsc(byId.keySet());
        for (ShedCamera c : cams) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", c.getId());
            m.put("deviceId", c.getDeviceId());
            m.put("name", c.getName());
            m.put("kind", c.getKind());
            m.put("role", c.isStore() ? "STORE" : "SHED");
            m.put("bagCount", c.getBagCount());
            m.put("bagCountAt", c.getBagCountAt());
            m.put("status", c.getStatus());
            m.put("lastError", c.getLastError());
            m.put("lastSnapshotAt", c.getLastSnapshotAt());
            int every = c.isStore() ? STORE_MINUTES : minutes;
            m.put("sending", c.getLastSnapshotAt() != null
                && c.getLastSnapshotAt().isAfter(now.minusMinutes(cameraSilentMinutes(every))));
            m.put("latest", snapshots.findFirstByCameraIdOrderByTakenAtDesc(c.getId()).orElse(null));
            long total = snapshots.countByCameraIdAndTakenAtBetween(c.getId(), midnight, now.plusMinutes(1));
            long ok = snapshots.countByCameraIdAndTakenAtBetweenAndQuality(c.getId(), midnight, now.plusMinutes(1), "OK");
            LocalDateTime from = c.getCreatedAt() != null && c.getCreatedAt().isAfter(midnight) ? c.getCreatedAt() : midnight;
            long expected = Math.max(1, Duration.between(from, now).toMinutes() / every);
            m.put("photosToday", total);
            m.put("usableToday", ok);
            m.put("expectedToday", expected);
            cameraRows.add(m);
        }

        Map<String, Object> feed = feedSummary(now.toLocalDate());

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("serverTime", now);
        out.put("snapshotMinutes", minutes);
        out.put("devices", deviceRows);
        out.put("cameras", cameraRows);
        out.put("alerts", alerts.open());
        out.put("feedToday", feed);
        return out;
    }

    public List<ShedSnapshot> snapshotsFor(Long cameraId, LocalDate date) {
        return snapshots.findByCameraIdAndTakenAtBetweenOrderByTakenAtAsc(cameraId, date.atStartOfDay(), date.plusDays(1).atStartOfDay());
    }

    /**
     * The cow-count report for a camera's last usable photo: how many cows, and how many of each
     * breed. A dark or blurred photo would read as "no cows", so the newest clear photo is used;
     * only when there is none is the newest photo counted (and flagged as not trustworthy).
     * Counted on first request and saved with the photo.
     */
    @Transactional
    public Map<String, Object> stats(Long cameraId) throws Exception {
        Optional<ShedSnapshot> latest = snapshots.findFirstByCameraIdAndQualityOrderByTakenAtDesc(cameraId, "OK")
            .or(() -> snapshots.findFirstByCameraIdOrderByTakenAtDesc(cameraId));
        if (latest.isEmpty()) {
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("available", detector.available());
            out.put("snapshot", null);
            return out;
        }
        ShedSnapshot s = latest.get();
        if ((s.getCowCount() == null || !countModel().equals(s.getCountModel())) && detector.available()) {
            count(s);
        }
        return report(s);
    }

    /** Which models the count and breeds came from; a photo counted by older models is counted again. */
    private String countModel() {
        return breeds.available() ? CowDetector.MODEL + "+" + BreedClassifier.MODEL + "/" + BreedClassifier.RULES : CowDetector.MODEL;
    }

    private void count(ShedSnapshot s) throws Exception {
        byte[] bytes = photo(s);
        CowDetector.Result r = detector.detect(bytes);
        List<CowDetector.Box> boxes = r.cows();
        if (breeds.available()) boxes = nameBreeds(bytes, boxes, s.getId());
        s.setCowCount(boxes.size());
        s.setDetections(JSON.writeValueAsString(boxes));
        s.setCountedAt(now());
        s.setCountModel(countModel());
        s.setCountMs((int) r.millis());
        snapshots.save(s);
    }

    private List<CowDetector.Box> nameBreeds(byte[] bytes, List<CowDetector.Box> boxes, Long snapshotId) throws Exception {
        java.awt.image.BufferedImage img = javax.imageio.ImageIO.read(new java.io.ByteArrayInputStream(bytes));
        List<BreedClassifier.Example> taught = new ArrayList<>();
        Map<Integer, String> namedHere = new HashMap<>();
        for (ShedBreedExample e : examples.findByEmbedModel(BreedClassifier.MODEL)) {
            if (snapshotId.equals(e.getSnapshotId())) namedHere.put(e.getBoxIndex(), e.getBreed());
            else taught.add(new BreedClassifier.Example(e.getBreed(), BreedClassifier.decode(e.getEmbedding())));
        }
        List<CowDetector.Box> out = new ArrayList<>();
        for (int i = 0; i < boxes.size(); i++) {
            CowDetector.Box b = boxes.get(i);
            // One picture fingerprint per cow serves both breed and posture; a sliver at the edge gets neither.
            float[] e = BreedClassifier.partial(b) ? null : breeds.embed(img, b);
            if (e != null) {
                BreedClassifier.Posture p = breeds.posture(e);
                b = b.withPosture(p.posture(), round2(p.score()));
            }
            if (namedHere.containsKey(i)) {
                out.add(b.withBreed(namedHere.get(i), 1.0, BreedClassifier.coat(img, b).group(), "STAFF"));
                continue;
            }
            BreedClassifier.Guess g = breeds.classify(img, b, taught, e);
            out.add(b.withBreed(g.breed(), g.breed() == null ? null : round2(g.score()), g.coat(), g.method()));
        }
        return out;
    }

    /**
     * Staff name the breed of one cow box. The box's picture fingerprint is kept, so the same
     * animals are recognised in later photos.
     */
    @Transactional
    public Map<String, Object> teachBreed(Long snapshotId, int index, String breed, String by) throws Exception {
        if (!BreedClassifier.BREEDS.contains(breed)) throw new IllegalArgumentException("Unknown breed: " + breed);
        if (!breeds.available()) throw new IllegalArgumentException("Breed model is not installed on the server.");
        ShedSnapshot s = snapshots.findById(snapshotId).orElseThrow(() -> new IllegalArgumentException("Photo not found."));
        if (s.getDetections() == null) throw new IllegalArgumentException("This photo has not been counted yet.");
        List<CowDetector.Box> boxes = new ArrayList<>(List.of(JSON.readValue(s.getDetections(), CowDetector.Box[].class)));
        if (index < 0 || index >= boxes.size()) throw new IllegalArgumentException("No cow " + (index + 1) + " in this photo.");

        java.awt.image.BufferedImage img = javax.imageio.ImageIO.read(new java.io.ByteArrayInputStream(photo(s)));
        CowDetector.Box b = boxes.get(index);
        ShedBreedExample ex = examples.findBySnapshotIdAndBoxIndex(snapshotId, index).orElseGet(ShedBreedExample::new);
        ex.setSnapshotId(snapshotId);
        ex.setBoxIndex(index);
        ex.setBox(JSON.writeValueAsString(b));
        ex.setBreed(breed);
        ex.setEmbedModel(BreedClassifier.MODEL);
        ex.setEmbedding(BreedClassifier.encode(breeds.embed(img, b)));
        ex.setCreatedBy(by);
        ex.setCreatedAt(now());
        examples.save(ex);

        boxes.set(index, b.withBreed(breed, 1.0, BreedClassifier.coat(img, b).group(), "STAFF"));
        s.setDetections(JSON.writeValueAsString(boxes));
        snapshots.save(s);
        return report(s);
    }

    private Map<String, Object> report(ShedSnapshot s) throws Exception {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("available", detector.available());
        out.put("breedAvailable", breeds.available());
        out.put("snapshot", s);
        out.put("cowCount", s.getCowCount());
        List<Map<String, Object>> boxes = s.getDetections() == null ? List.of()
            : JSON.readValue(s.getDetections(), new com.fasterxml.jackson.core.type.TypeReference<List<Map<String, Object>>>() {});
        out.put("detections", boxes);
        Map<String, Integer> seen = new LinkedHashMap<>();
        for (String b : BreedClassifier.BREEDS) seen.put(b, 0);
        int unnamed = 0;
        for (Map<String, Object> b : boxes) {
            if (b.get("breed") instanceof String name && seen.containsKey(name)) seen.merge(name, 1, Integer::sum);
            else unnamed++;
        }
        Map<String, Integer> posture = new LinkedHashMap<>();
        posture.put("STANDING", 0);
        posture.put("LYING", 0);
        posture.put("UNSURE", 0);
        for (Map<String, Object> b : boxes) {
            Object p = b.get("posture");
            posture.merge(p instanceof String name && posture.containsKey(name) ? name : "UNSURE", 1, Integer::sum);
        }
        out.put("postureCounts", posture);
        out.put("breeds", BreedClassifier.BREEDS);
        out.put("breedCounts", seen);
        out.put("unnamed", unnamed);
        out.put("herdBreeds", herdBreeds());
        out.put("taughtCount", examples.count());
        out.put("trusted", "OK".equals(s.getQuality()));
        out.put("ageMinutes", Duration.between(s.getTakenAt(), now()).toMinutes());
        return out;
    }

    /** Active grown cattle in the herd records, by breed group, to set beside what the camera sees. */
    private Map<String, Integer> herdBreeds() {
        Map<String, Integer> out = new LinkedHashMap<>();
        for (String b : BreedClassifier.BREEDS) out.put(b, 0);
        out.put("Other", 0);
        for (com.dairy.model.Herd h : herds.findByStatus("ACTIVE")) {
            String type = h.getAnimalType() == null ? "" : h.getAnimalType().toUpperCase();
            if (!type.equals("COW") && !type.equals("BUFFALO")) continue;
            if ("CALF".equalsIgnoreCase(h.getAnimalStatus())) continue;
            out.merge(breedGroup(type, h.getBreed()), 1, Integer::sum);
        }
        return out;
    }

    static String breedGroup(String type, String breed) {
        String b = breed == null ? "" : breed.toLowerCase();
        if ("BUFFALO".equals(type) || b.contains("buffalo") || b.contains("murrah")) return "Buffalo";
        if (b.contains("holstein") || b.contains("friesian") || b.matches(".*\\bhf\\b.*")) return "HF";
        if (b.contains("jersey")) return "Jersey";
        if (b.contains("gir")) return "Gir";
        for (String name : BreedClassifier.BREEDS) {
            if (b.contains(name.toLowerCase())) return name;
        }
        if (b.contains("sindhi")) return "Red Sindhi";
        if (b.contains("amrit")) return "Amritmahal";
        return "Other";
    }

    private byte[] photo(ShedSnapshot s) {
        return s3.getObjectAsBytes(software.amazon.awssdk.services.s3.model.GetObjectRequest.builder()
            .bucket(bucket).key(s.getObjectKey()).build()).asByteArray();
    }

    /** Deletes one photo from R2 and the database. */
    @Transactional
    public boolean deleteSnapshot(Long id) {
        return snapshots.findById(id).map(s -> {
            deleteObject(s.getObjectKey());
            snapshots.delete(s);
            return true;
        }).orElse(false);
    }

    /** Deletes all of a camera's photos from one day; returns how many. */
    @Transactional
    public int deleteSnapshots(Long cameraId, LocalDate date) {
        List<ShedSnapshot> list = snapshotsFor(cameraId, date);
        list.forEach(s -> deleteObject(s.getObjectKey()));
        snapshots.deleteAll(list);
        return list.size();
    }

    private void deleteObject(String key) {
        if (key == null) return;
        try {
            s3.deleteObject(software.amazon.awssdk.services.s3.model.DeleteObjectRequest.builder().bucket(bucket).key(key).build());
        } catch (Exception e) {
            // The row goes anyway; a leftover file in R2 costs next to nothing.
            log.warn("Could not delete shed photo {} from R2: {}", key, e.getMessage());
        }
    }

    public static int cameraSilentMinutes(int snapshotMinutes) {
        return Math.max(15, snapshotMinutes * 3);
    }

    public static boolean isOnline(ShedDevice d, LocalDateTime now) {
        return d.getLastSeenAt() != null && d.getLastSeenAt().isAfter(now.minusMinutes(ONLINE_MINUTES));
    }

    // ---------------------------------------------------------------- feed weighings

    @Transactional
    public FeedWeighing saveWeighing(FeedWeighing w, String enteredBy, Long deviceId) {
        if (w.getKind() == null || !Set.of("OFFERED", "LEFTOVER").contains(w.getKind().toUpperCase()))
            throw new IllegalArgumentException("Choose Offered or Leftover.");
        if (w.getFeedName() == null || w.getFeedName().isBlank()) throw new IllegalArgumentException("Enter the feed.");
        if (w.getGrossKg() == null || w.getGrossKg() <= 0) throw new IllegalArgumentException("Enter the weight on the scale.");
        double tare = w.getTareKg() == null ? 0 : w.getTareKg();
        if (tare < 0 || tare > w.getGrossKg()) throw new IllegalArgumentException("Basin weight must be less than the scale reading.");
        if (w.getGrossKg() > 2000) throw new IllegalArgumentException("That weight looks wrong.");
        w.setId(null);
        w.setKind(w.getKind().toUpperCase());
        w.setSource(deviceId != null ? "SCALE" : "MANUAL");
        w.setFeedName(truncate(w.getFeedName().trim(), 100));
        w.setTareKg(round2(tare));
        w.setGrossKg(round2(w.getGrossKg()));
        w.setNetKg(round2(w.getGrossKg() - tare));
        if (w.getWeighedAt() == null) w.setWeighedAt(now());
        if (w.getNote() != null) w.setNote(w.getNote().isBlank() ? null : truncate(w.getNote().trim(), 200));
        w.setDeviceId(deviceId);
        w.setEnteredBy(enteredBy);
        w.setCreatedAt(now());
        return weighings.save(w);
    }

    public List<FeedWeighing> weighingsFor(LocalDate date) {
        return weighings.findByWeighedAtBetweenOrderByWeighedAtDesc(date.atStartOfDay(), date.plusDays(1).atStartOfDay());
    }

    public void deleteWeighing(Long id) {
        weighings.deleteById(id);
    }

    public Map<String, Object> feedSummary(LocalDate date) {
        double offered = 0, leftover = 0;
        int count = 0, leftoverEntries = 0;
        for (FeedWeighing w : weighingsFor(date)) {
            if ("OFFERED".equals(w.getKind())) offered += w.getNetKg();
            else { leftover += w.getNetKg(); leftoverEntries++; }
            count++;
        }
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("date", date);
        m.put("offeredKg", round2(offered));
        m.put("leftoverKg", round2(leftover));
        m.put("entries", count);
        m.put("leftoverEntries", leftoverEntries);
        // Leftover share of what was offered. Null until leftovers are weighed: "not weighed" must
        // never show as 0% (which would read as "the cows ate everything").
        m.put("leftoverPct", offered > 0 && leftoverEntries > 0 ? Math.round(leftover * 1000 / offered) / 10.0 : null);
        return m;
    }

    // ---------------------------------------------------------------- helpers

    private static LocalDateTime parseTime(String s) {
        LocalDateTime now = now();
        if (s == null || s.isBlank()) return now;
        try {
            LocalDateTime t = OffsetDateTime.parse(s).atZoneSameInstant(IST).toLocalDateTime();
            // A device clock far in the future would push photos past "latest"; trust the server then.
            return t.isAfter(now.plusMinutes(5)) ? now : t;
        } catch (Exception e) {
            try {
                LocalDateTime t = LocalDateTime.parse(s);
                return t.isAfter(now.plusMinutes(5)) ? now : t;
            } catch (Exception e2) {
                return now;
            }
        }
    }

    private static String newToken() {
        byte[] b = new byte[24];
        RANDOM.nextBytes(b);
        return "shd_" + Base64.getUrlEncoder().withoutPadding().encodeToString(b);
    }

    static String sha256(String s) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte x : d) sb.append(String.format("%02x", x));
            return sb.toString();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static String safe(String s) {
        return s.replaceAll("[^A-Za-z0-9_-]", "_");
    }

    private static String truncate(String s, int n) {
        return s.length() > n ? s.substring(0, n) : s;
    }

    private static double round2(double v) {
        return Math.round(v * 100) / 100.0;
    }

    private static int parseInt(String s, int fallback) {
        try {
            return Integer.parseInt(s.trim());
        } catch (Exception e) {
            return fallback;
        }
    }
}
