package com.dairy.service.shed;

import org.springframework.stereotype.Service;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;

/**
 * Live view, relayed through the server so it works from anywhere without opening ports at the
 * farm. While someone has a camera's live view open, the agent sends that camera's frames here
 * (several a second) and the viewer receives them as one MJPEG stream. Frames are kept in memory
 * only - never stored - and the agent stops sending a few seconds after the last viewer leaves.
 *
 * Nothing on the per-frame path touches the database: the agent's token and camera are cached
 * here, and the viewer is checked once when it takes a ticket for the stream.
 */
@Service
public class ShedLiveService {

    /** A camera counts as watched for this long after a viewer was last served. */
    static final long VIEWER_TIMEOUT_MS = 15_000;
    /** Older frames are not shown as live. */
    static final long FRAME_MAX_AGE_MS = 10_000;
    static final int MAX_FRAME_BYTES = 1_500_000;
    /** A ticket must be used this soon after it is issued. */
    static final long TICKET_TTL_MS = 60_000;
    /** One stream runs at most this long; the viewer asks again to keep watching. */
    public static final long STREAM_MAX_MS = 5 * 60_000;
    /** Cached device/camera lookups for agent uploads are refreshed after this. */
    static final long AGENT_CACHE_MS = 60_000;

    private static final SecureRandom RANDOM = new SecureRandom();

    public record Frame(byte[] jpeg, Instant at) {}

    private record Ticket(Long cameraId, Instant issued) {}

    private record CachedCamera(Long cameraId, Instant loaded) {}

    /** cameraId -> newest frame */
    private final Map<Long, Frame> frames = new ConcurrentHashMap<>();
    /** cameraId -> when a viewer was last served */
    private final Map<Long, Instant> viewers = new ConcurrentHashMap<>();
    private final Map<String, Ticket> tickets = new ConcurrentHashMap<>();
    /** token + camera key -> camera id (null id = unknown token/camera) */
    private final Map<String, CachedCamera> agentCameras = new ConcurrentHashMap<>();

    // ---------------------------------------------------------------- viewer side

    /** A one-off ticket for this camera's stream; the caller has already checked the user. */
    public String issueTicket(Long cameraId) {
        Instant now = Instant.now();
        tickets.values().removeIf(t -> t.issued().isBefore(now.minusMillis(TICKET_TTL_MS)));
        byte[] b = new byte[18];
        RANDOM.nextBytes(b);
        String id = Base64.getUrlEncoder().withoutPadding().encodeToString(b);
        tickets.put(id, new Ticket(cameraId, now));
        viewers.put(cameraId, now); // wake the agent while the viewer connects
        return id;
    }

    /** The camera a ticket opens, or null; each ticket opens one stream. */
    public Long redeem(String ticket) {
        Ticket t = ticket == null ? null : tickets.remove(ticket);
        if (t == null || t.issued().isBefore(Instant.now().minusMillis(TICKET_TTL_MS))) return null;
        return t.cameraId();
    }

    /** The newest fresh frame, or null. Marks the camera as watched. */
    public Frame latestFor(Long cameraId) {
        viewers.put(cameraId, Instant.now());
        Frame f = frames.get(cameraId);
        if (f == null || f.at().isBefore(Instant.now().minusMillis(FRAME_MAX_AGE_MS))) return null;
        return f;
    }

    public void stop(Long cameraId) {
        viewers.remove(cameraId);
        frames.remove(cameraId);
    }

    public boolean watched(Long cameraId) {
        Instant seen = viewers.get(cameraId);
        if (seen == null) return false;
        if (seen.isBefore(Instant.now().minusMillis(VIEWER_TIMEOUT_MS))) {
            viewers.remove(cameraId);
            frames.remove(cameraId);
            return false;
        }
        return true;
    }

    /** Of these cameras, the ones someone is watching. */
    public List<Long> watchedAmong(List<Long> cameraIds) {
        return cameraIds.stream().filter(this::watched).toList();
    }

    // ---------------------------------------------------------------- agent side

    /** The camera for an agent upload, from cache when possible (loader hits the database). */
    public Long cameraFor(String token, String cameraKey, Supplier<Long> loader) {
        String k = token + "|" + cameraKey;
        CachedCamera c = agentCameras.get(k);
        if (c == null || c.loaded().isBefore(Instant.now().minusMillis(AGENT_CACHE_MS))) {
            c = new CachedCamera(loader.get(), Instant.now());
            agentCameras.put(k, c);
        }
        return c.cameraId();
    }

    /** Stores a frame from the agent; returns whether anyone still wants this camera. */
    public boolean put(Long cameraId, byte[] jpeg) {
        if (jpeg == null || jpeg.length == 0 || jpeg.length > MAX_FRAME_BYTES) return watched(cameraId);
        if (!watched(cameraId)) return false;
        frames.put(cameraId, new Frame(jpeg, Instant.now()));
        return true;
    }
}
