package com.dairy.controller;

import com.dairy.model.shed.FeedWeighing;
import com.dairy.model.shed.ShedCamera;
import com.dairy.model.shed.ShedDevice;
import com.dairy.model.shed.ShedSnapshot;
import com.dairy.repo.shed.ShedCameraRepository;
import com.dairy.service.shed.ShedLiveService;
import com.dairy.service.shed.ShedService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Calls from the shed agent at the farm. No user login: the agent sends its device token in the
 * X-Shed-Token header (open in SecurityConfig, checked here).
 */
@RestController
@RequestMapping("/api/shed/agent")
public class ShedAgentController {

    private final ShedService shed;
    private final ShedLiveService live;
    private final ShedCameraRepository cameras;

    public ShedAgentController(ShedService shed, ShedLiveService live, ShedCameraRepository cameras) {
        this.shed = shed;
        this.live = live;
        this.cameras = cameras;
    }

    /**
     * Asked every couple of seconds: which of this device's cameras someone is watching live, and
     * whether someone pressed "Take photo now" (so it happens in seconds, not at the next heartbeat).
     */
    @PostMapping("/live-poll")
    public ResponseEntity<?> livePoll(@RequestHeader(value = "X-Shed-Token", required = false) String token) {
        Optional<ShedDevice> d = shed.authenticate(token);
        if (d.isEmpty()) return unauthorized();
        List<String> keys = cameras.findByDeviceIdInOrderByIdAsc(List.of(d.get().getId())).stream()
            .filter(c -> live.watched(c.getId())).map(ShedCamera::getCameraKey).toList();
        return ResponseEntity.ok(Map.of("cameras", keys, "captureNow", shed.takeCaptureRequest(d.get())));
    }

    /** One live frame; the reply says whether to keep sending this camera. */
    @PostMapping(value = "/live-frame", consumes = "multipart/form-data")
    public ResponseEntity<?> liveFrame(@RequestHeader(value = "X-Shed-Token", required = false) String token,
                                       @RequestParam("file") MultipartFile file,
                                       @RequestParam("cameraKey") String cameraKey) throws Exception {
        if (token == null || token.isBlank()) return unauthorized();
        // Cached: a live frame must not wait on the database (several arrive each second).
        Long cameraId = live.cameraFor(token, cameraKey, () -> shed.authenticate(token)
            .flatMap(d -> cameras.findByDeviceIdAndCameraKey(d.getId(), cameraKey))
            .map(ShedCamera::getId).orElse(null));
        if (cameraId == null) return unauthorized();
        return ResponseEntity.ok(Map.of("continue", live.put(cameraId, file.getBytes())));
    }

    public record Heartbeat(String agentVersion, List<ShedService.CameraReport> cameras) {}

    @PostMapping("/heartbeat")
    public ResponseEntity<?> heartbeat(@RequestHeader(value = "X-Shed-Token", required = false) String token,
                                       @RequestBody Heartbeat body, HttpServletRequest req) {
        Optional<ShedDevice> d = shed.authenticate(token);
        if (d.isEmpty()) return unauthorized();
        return ResponseEntity.ok(shed.heartbeat(d.get(), body.agentVersion(), clientIp(req), body.cameras()));
    }

    @PostMapping(value = "/snapshot", consumes = "multipart/form-data")
    public ResponseEntity<?> snapshot(@RequestHeader(value = "X-Shed-Token", required = false) String token,
                                      @RequestParam("file") MultipartFile file,
                                      @RequestParam("cameraKey") String cameraKey,
                                      @RequestParam(value = "cameraName", required = false) String cameraName,
                                      @RequestParam(value = "cameraKind", required = false) String cameraKind,
                                      @RequestParam(value = "cameraRole", required = false) String cameraRole,
                                      @RequestParam(value = "takenAt", required = false) String takenAt,
                                      @RequestParam(value = "kind", required = false) String kind,
                                      @RequestParam(value = "width", required = false) Integer width,
                                      @RequestParam(value = "height", required = false) Integer height,
                                      @RequestParam(value = "brightness", required = false) Double brightness,
                                      @RequestParam(value = "sharpness", required = false) Double sharpness,
                                      @RequestParam(value = "quality", required = false) String quality) throws Exception {
        Optional<ShedDevice> d = shed.authenticate(token);
        if (d.isEmpty()) return unauthorized();
        ShedSnapshot s = shed.saveSnapshot(d.get(), cameraKey, cameraName, cameraKind, cameraRole, file, takenAt, kind,
            width, height, brightness, sharpness, quality);
        return ResponseEntity.ok(Map.of("id", s.getId(), "imageUrl", s.getImageUrl()));
    }

    /** For a weighing scale wired to the agent; same shape as the manual entry. */
    @PostMapping("/feed-weighings")
    public ResponseEntity<?> weighing(@RequestHeader(value = "X-Shed-Token", required = false) String token,
                                      @RequestBody FeedWeighing body) {
        Optional<ShedDevice> d = shed.authenticate(token);
        if (d.isEmpty()) return unauthorized();
        return ResponseEntity.ok(shed.saveWeighing(body, "device:" + d.get().getName(), d.get().getId()));
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, String>> badRequest(IllegalArgumentException e) {
        return ResponseEntity.badRequest().body(Map.of("message", e.getMessage()));
    }

    private static ResponseEntity<Map<String, String>> unauthorized() {
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("message", "Unknown or retired device token."));
    }

    private static String clientIp(HttpServletRequest req) {
        String fwd = req.getHeader("X-Forwarded-For");
        String ip = fwd != null && !fwd.isBlank() ? fwd.split(",")[0].trim() : req.getRemoteAddr();
        return ip != null && ip.length() > 64 ? ip.substring(0, 64) : ip;
    }
}
