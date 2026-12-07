package com.dairy.controller;

import com.dairy.model.shed.FeedWeighing;
import com.dairy.model.shed.ShedAlert;
import com.dairy.model.shed.ShedDevice;
import com.dairy.model.shed.ShedSnapshot;
import com.dairy.repo.shed.ShedDeviceRepository;
import com.dairy.service.shed.ShedAlertService;
import com.dairy.service.shed.ShedLiveService;
import com.dairy.service.shed.ShedService;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** The Shed screen: latest camera photos, device/camera health, alerts and weighed feed. */
@RestController
@RequestMapping("/api/shed")
public class ShedController {

    private final ShedService shed;
    private final ShedAlertService alerts;
    private final ShedDeviceRepository devices;
    private final ShedLiveService live;

    public ShedController(ShedService shed, ShedAlertService alerts, ShedDeviceRepository devices, ShedLiveService live) {
        this.shed = shed;
        this.alerts = alerts;
        this.devices = devices;
        this.live = live;
    }

    @GetMapping("/overview")
    public Map<String, Object> overview() {
        return shed.overview();
    }

    @GetMapping("/snapshots")
    public List<ShedSnapshot> snapshots(@RequestParam Long cameraId,
                                        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return shed.snapshotsFor(cameraId, date != null ? date : ShedService.now().toLocalDate());
    }

    /** Cow count for the camera's last photo (counted on first request). */
    @GetMapping("/cameras/{id}/stats")
    public Map<String, Object> stats(@PathVariable Long id) throws Exception {
        return shed.stats(id);
    }

    /** Store room camera: feed-bag stock, last photo with bags outlined, and the change history. */
    @GetMapping("/cameras/{id}/store")
    public Map<String, Object> storeRoom(@PathVariable Long id) throws Exception {
        return shed.storeRoom(id);
    }

    /** Staff name the breed of one cow in a photo; later photos of the same animals follow it. */
    @PostMapping("/snapshots/{id}/boxes/{index}/breed")
    public Map<String, Object> teachBreed(@PathVariable Long id, @PathVariable int index,
                                          @RequestBody Map<String, String> body, Authentication auth) throws Exception {
        return shed.teachBreed(id, index, body.get("breed"), auth != null ? auth.getName() : null);
    }

    @DeleteMapping("/snapshots/{id}")
    public ResponseEntity<Void> deleteSnapshot(@PathVariable Long id) {
        return shed.deleteSnapshot(id) ? ResponseEntity.noContent().build() : ResponseEntity.notFound().build();
    }

    /** Deletes all of one camera's photos from one day. */
    @DeleteMapping("/snapshots")
    public Map<String, Object> deleteSnapshots(@RequestParam Long cameraId,
                                               @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return Map.of("deleted", shed.deleteSnapshots(cameraId, date));
    }

    /** "Take photo now": the agent sees it on its next heartbeat, within about a minute. */
    @PostMapping("/devices/{id}/capture")
    public ResponseEntity<?> capture(@PathVariable Long id) {
        shed.requestCapture(id);
        return ResponseEntity.ok(Map.of("requested", true));
    }

    // ---- live view

    /** The newest live frame (JPEG). 204 while the farm computer is still starting to send. */
    @GetMapping("/cameras/{id}/live")
    public ResponseEntity<byte[]> live(@PathVariable Long id) {
        ShedLiveService.Frame f = live.latestFor(id);
        if (f == null) return ResponseEntity.noContent().header(HttpHeaders.CACHE_CONTROL, "no-store").build();
        return ResponseEntity.ok()
            .contentType(MediaType.IMAGE_JPEG)
            .header(HttpHeaders.CACHE_CONTROL, "no-store")
            .header("X-Frame-Time", String.valueOf(f.at().toEpochMilli()))
            .header(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS, "X-Frame-Time")
            .body(f.jpeg());
    }

    /**
     * A one-off ticket for the MJPEG live stream (/api/shed/stream/{ticket}). The sign-in and
     * permission checks happen here, once, instead of on every frame.
     */
    @GetMapping("/cameras/{id}/live-ticket")
    public Map<String, Object> liveTicket(@PathVariable Long id) {
        return Map.of("ticket", live.issueTicket(id), "maxSeconds", ShedLiveService.STREAM_MAX_MS / 1000);
    }

    /** Viewer closed: tell the agent to stop at once instead of after the timeout. */
    @DeleteMapping("/cameras/{id}/live")
    public ResponseEntity<Void> stopLive(@PathVariable Long id) {
        live.stop(id);
        return ResponseEntity.noContent().build();
    }

    // ---- devices (admin)

    @GetMapping("/devices")
    @PreAuthorize("hasRole('ADMIN')")
    public List<ShedDevice> devices() {
        return devices.findByActiveTrueOrderByIdAsc();
    }

    public record NewDevice(String name) {}

    /** Creates a device and returns its token. The token is shown once; only its hash is kept. */
    @PostMapping("/devices")
    @PreAuthorize("hasRole('ADMIN')")
    public Map<String, Object> createDevice(@RequestBody NewDevice body) {
        return tokenReply(shed.createDevice(body.name()));
    }

    @PostMapping("/devices/{id}/token")
    @PreAuthorize("hasRole('ADMIN')")
    public Map<String, Object> rotate(@PathVariable Long id) {
        return tokenReply(shed.rotateToken(id));
    }

    @DeleteMapping("/devices/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<Void> retire(@PathVariable Long id) {
        shed.retireDevice(id);
        return ResponseEntity.noContent().build();
    }

    // ---- alerts

    @GetMapping("/alerts")
    public List<ShedAlert> alerts(@RequestParam(defaultValue = "7") int days) {
        return alerts.recent(Math.max(1, Math.min(90, days)));
    }

    @PostMapping("/alerts/{id}/ack")
    public ResponseEntity<ShedAlert> ack(@PathVariable Long id, Authentication auth) {
        return alerts.acknowledge(id, auth != null ? auth.getName() : null)
            .map(ResponseEntity::ok).orElse(ResponseEntity.notFound().build());
    }

    // ---- feed weighings

    @GetMapping("/feed-weighings")
    public Map<String, Object> weighings(@RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        LocalDate d = date != null ? date : ShedService.now().toLocalDate();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("summary", shed.feedSummary(d));
        out.put("items", shed.weighingsFor(d));
        return out;
    }

    @PostMapping("/feed-weighings")
    public FeedWeighing addWeighing(@RequestBody FeedWeighing body, Authentication auth) {
        return shed.saveWeighing(body, auth != null ? auth.getName() : null, null);
    }

    @DeleteMapping("/feed-weighings/{id}")
    public ResponseEntity<Void> deleteWeighing(@PathVariable Long id) {
        shed.deleteWeighing(id);
        return ResponseEntity.noContent().build();
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, String>> badRequest(IllegalArgumentException e) {
        return ResponseEntity.badRequest().body(Map.of("message", e.getMessage()));
    }

    private static Map<String, Object> tokenReply(ShedService.NewToken t) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("device", t.device());
        m.put("token", t.token());
        return m;
    }
}
