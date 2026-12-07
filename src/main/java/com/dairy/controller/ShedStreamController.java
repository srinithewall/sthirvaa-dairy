package com.dairy.controller;

import com.dairy.service.shed.ShedLiveService;
import jakarta.servlet.ServletOutputStream;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;

/**
 * The live view as one MJPEG stream, so a browser shows it with a plain img tag and frames flow
 * as soon as they arrive. Open in SecurityConfig: the ticket (from /api/shed/cameras/{id}/live-ticket,
 * which checks the user) is the permission, and it works once and only for a minute.
 */
@RestController
@RequestMapping("/api/shed/stream")
public class ShedStreamController {

    private static final String BOUNDARY = "shedframe";

    private final ShedLiveService live;

    public ShedStreamController(ShedLiveService live) {
        this.live = live;
    }

    @GetMapping("/{ticket}")
    public void stream(@PathVariable String ticket, HttpServletResponse res) throws IOException {
        Long cameraId = live.redeem(ticket);
        if (cameraId == null) {
            res.sendError(HttpServletResponse.SC_FORBIDDEN, "Live link expired - open live view again.");
            return;
        }
        res.setContentType("multipart/x-mixed-replace; boundary=" + BOUNDARY);
        res.setHeader("Cache-Control", "no-store");
        // Stops proxies (nginx) from buffering the stream.
        res.setHeader("X-Accel-Buffering", "no");
        ServletOutputStream out = res.getOutputStream();
        long end = System.currentTimeMillis() + ShedLiveService.STREAM_MAX_MS;
        Instant sent = Instant.EPOCH;
        try {
            while (System.currentTimeMillis() < end) {
                ShedLiveService.Frame f = live.latestFor(cameraId);
                if (f != null && f.at().isAfter(sent)) {
                    sent = f.at();
                    out.write(("--" + BOUNDARY + "\r\nContent-Type: image/jpeg\r\nContent-Length: "
                        + f.jpeg().length + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
                    out.write(f.jpeg());
                    out.write("\r\n".getBytes(StandardCharsets.US_ASCII));
                    out.flush();
                } else {
                    Thread.sleep(20);
                }
            }
        } catch (IOException e) {
            // Viewer closed the stream.
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
