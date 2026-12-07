package com.dairy.service.shed;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtSession;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;

import javax.imageio.ImageIO;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.nio.FloatBuffer;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;

/**
 * Finds cows in a photo with a small ready-trained model (YOLO11n, COCO classes, exported to ONNX
 * and bundled at models/yolo11n.onnx). Runs on the server CPU in a fraction of a second.
 *
 * The model was trained on general photos, not this shed: counts are a starting point to be
 * checked against real shed photos (and night IR photos) before they are trusted for alerts.
 */
@Service
public class CowDetector {

    private static final Logger log = LoggerFactory.getLogger(CowDetector.class);
    public static final String MODEL = "yolo11n-coco";
    private static final String RESOURCE = "models/yolo11n.onnx";
    private static final int SIZE = 640;
    /** COCO class ids the model may give a cow: cow, and its common mix-ups sheep and horse. */
    private static final Map<Integer, String> CATTLE = Map.of(19, "cow", 18, "sheep", 17, "horse");
    private static final int COW = 19;
    private static final float MIN_SCORE = 0.30f;
    private static final float NMS_IOU = 0.45f;

    /** A detected cow; x, y, w, h are fractions (0-1) of the photo's width and height, from the top-left. */
    public record Box(double x, double y, double w, double h, double score, String label,
                      String breed, Double breedScore, String coat, String breedBy,
                      String posture, Double postureScore) {
        public Box(double x, double y, double w, double h, double score, String label) {
            this(x, y, w, h, score, label, null, null, null, null, null, null);
        }

        public Box withBreed(String breed, Double breedScore, String coat, String breedBy) {
            return new Box(x, y, w, h, score, label, breed, breedScore, coat, breedBy, posture, postureScore);
        }

        /** posture: STANDING, LYING, or null when not sure. */
        public Box withPosture(String posture, Double postureScore) {
            return new Box(x, y, w, h, score, label, breed, breedScore, coat, breedBy, posture, postureScore);
        }
    }

    public record Result(List<Box> cows, int width, int height, long millis) {}

    private OrtEnvironment env;
    private OrtSession session;
    private boolean failed;

    /** Whether the model file is present and loads. */
    public synchronized boolean available() {
        if (session != null) return true;
        if (failed) return false;
        ClassPathResource res = new ClassPathResource(RESOURCE);
        if (!res.exists()) {
            log.warn("Cow detection is off: {} is not in the build", RESOURCE);
            failed = true;
            return false;
        }
        try (InputStream in = res.getInputStream()) {
            env = OrtEnvironment.getEnvironment();
            OrtSession.SessionOptions opts = new OrtSession.SessionOptions();
            // Leave CPU for the rest of the app.
            opts.setIntraOpNumThreads(2);
            session = env.createSession(in.readAllBytes(), opts);
            log.info("Cow detection model loaded ({})", RESOURCE);
            return true;
        } catch (Exception e) {
            log.error("Cow detection model failed to load", e);
            failed = true;
            return false;
        }
    }

    public synchronized Result detect(byte[] imageBytes) throws Exception {
        if (!available()) throw new IllegalStateException("Cow detection model is not available.");
        long t0 = System.currentTimeMillis();
        BufferedImage img = ImageIO.read(new ByteArrayInputStream(imageBytes));
        if (img == null) throw new IllegalArgumentException("Not an image.");
        int w = img.getWidth(), h = img.getHeight();

        // Letterbox to 640x640: keep proportions, pad with grey.
        double scale = Math.min((double) SIZE / w, (double) SIZE / h);
        int nw = (int) Math.round(w * scale), nh = (int) Math.round(h * scale);
        int padX = (SIZE - nw) / 2, padY = (SIZE - nh) / 2;
        BufferedImage boxed = new BufferedImage(SIZE, SIZE, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = boxed.createGraphics();
        g.setColor(new Color(114, 114, 114));
        g.fillRect(0, 0, SIZE, SIZE);
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
        g.drawImage(img, padX, padY, nw, nh, null);
        g.dispose();

        int[] rgb = boxed.getRGB(0, 0, SIZE, SIZE, null, 0, SIZE);
        int plane = SIZE * SIZE;
        float[] data = new float[3 * plane];
        for (int i = 0; i < plane; i++) {
            int p = rgb[i];
            data[i] = ((p >> 16) & 0xFF) / 255f;
            data[plane + i] = ((p >> 8) & 0xFF) / 255f;
            data[2 * plane + i] = (p & 0xFF) / 255f;
        }

        List<Box> found = new ArrayList<>();
        try (OnnxTensor input = OnnxTensor.createTensor(env, FloatBuffer.wrap(data), new long[]{1, 3, SIZE, SIZE});
             OrtSession.Result out = session.run(Map.of(session.getInputNames().iterator().next(), input))) {
            // [1][4 + 80 classes][8400 candidates]: cx, cy, w, h in 640-space, then class scores.
            float[][] pred = ((float[][][]) out.get(0).getValue())[0];
            int n = pred[0].length;
            for (int i = 0; i < n; i++) {
                int best = -1;
                float bestScore = 0;
                for (int cls : CATTLE.keySet()) {
                    float s = pred[4 + cls][i];
                    if (s > bestScore) { bestScore = s; best = cls; }
                }
                // Sheep/horse only count when clearly confident; cow at the normal threshold.
                float need = best == COW ? MIN_SCORE : MIN_SCORE + 0.15f;
                if (best < 0 || bestScore < need) continue;
                double x1 = (pred[0][i] - pred[2][i] / 2 - padX) / scale;
                double y1 = (pred[1][i] - pred[3][i] / 2 - padY) / scale;
                double x2 = (pred[0][i] + pred[2][i] / 2 - padX) / scale;
                double y2 = (pred[1][i] + pred[3][i] / 2 - padY) / scale;
                x1 = clamp(x1, 0, w); x2 = clamp(x2, 0, w); y1 = clamp(y1, 0, h); y2 = clamp(y2, 0, h);
                if (x2 - x1 < 4 || y2 - y1 < 4) continue;
                found.add(new Box(x1 / w, y1 / h, (x2 - x1) / w, (y2 - y1) / h, bestScore, CATTLE.get(best)));
            }
        }
        List<Box> cows = nms(found);
        return new Result(cows, w, h, System.currentTimeMillis() - t0);
    }

    /** Keeps the best box where several overlap the same animal. */
    private static List<Box> nms(List<Box> boxes) {
        List<Box> sorted = new ArrayList<>(boxes);
        sorted.sort(Comparator.comparingDouble(Box::score).reversed());
        List<Box> keep = new ArrayList<>();
        for (Box b : sorted) {
            boolean overlaps = false;
            for (Box k : keep) {
                if (iou(b, k) > NMS_IOU) { overlaps = true; break; }
            }
            if (!overlaps) keep.add(b);
        }
        keep.sort(Comparator.comparingDouble(Box::x));
        return keep;
    }

    private static double iou(Box a, Box b) {
        double ix = Math.max(0, Math.min(a.x() + a.w(), b.x() + b.w()) - Math.max(a.x(), b.x()));
        double iy = Math.max(0, Math.min(a.y() + a.h(), b.y() + b.h()) - Math.max(a.y(), b.y()));
        double inter = ix * iy;
        double union = a.w() * a.h() + b.w() * b.h() - inter;
        return union <= 0 ? 0 : inter / union;
    }

    private static double clamp(double v, double lo, double hi) {
        return Math.max(lo, Math.min(hi, v));
    }
}
