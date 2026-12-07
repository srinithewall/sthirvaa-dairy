package com.dairy.service.shed;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtSession;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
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
import java.util.*;

/**
 * Counts feed bags in a store room photo with an open-vocabulary detector (YOLO-World) exported
 * to ONNX with its classes fixed: models/bags.onnx, described by models/bags.json
 * ({"model": ..., "classes": [...], "bag": [ids], "person": [ids], "minScore": 0.x}).
 *
 * A person in the photo means bags may be moving or hidden, so the count is reported but the
 * caller does not use it to change the stock.
 */
@Service
public class BagCounter {

    private static final Logger log = LoggerFactory.getLogger(BagCounter.class);
    private static final String MODEL_FILE = "models/bags.onnx";
    private static final String META_FILE = "models/bags.json";
    private static final int SIZE = 640;
    private static final float NMS_IOU = 0.5f;

    public record Result(int bags, boolean person, List<CowDetector.Box> boxes, long millis) {}

    private OrtEnvironment env;
    private OrtSession session;
    private Set<Integer> bagIds, personIds;
    private List<String> classes;
    private float minScore;
    private String model = "";
    private boolean failed;

    public synchronized boolean available() {
        if (session != null) return true;
        if (failed) return false;
        ClassPathResource res = new ClassPathResource(MODEL_FILE), meta = new ClassPathResource(META_FILE);
        if (!res.exists() || !meta.exists()) {
            log.warn("Bag counting is off: {} or {} is not in the build", MODEL_FILE, META_FILE);
            failed = true;
            return false;
        }
        try (InputStream in = res.getInputStream(); InputStream m = meta.getInputStream()) {
            JsonNode j = new ObjectMapper().readTree(m);
            classes = new ArrayList<>();
            j.get("classes").forEach(c -> classes.add(c.asText()));
            bagIds = new HashSet<>();
            j.get("bag").forEach(c -> bagIds.add(c.asInt()));
            personIds = new HashSet<>();
            if (j.has("person")) j.get("person").forEach(c -> personIds.add(c.asInt()));
            minScore = (float) j.path("minScore").asDouble(0.25);
            model = j.path("model").asText("bags");
            env = OrtEnvironment.getEnvironment();
            OrtSession.SessionOptions opts = new OrtSession.SessionOptions();
            opts.setIntraOpNumThreads(2);
            session = env.createSession(in.readAllBytes(), opts);
            log.info("Bag counting model loaded ({}, classes {})", MODEL_FILE, classes);
            return true;
        } catch (Exception e) {
            log.error("Bag counting model failed to load", e);
            failed = true;
            return false;
        }
    }

    public String model() {
        return model;
    }

    public synchronized Result count(byte[] imageBytes) throws Exception {
        if (!available()) throw new IllegalStateException("Bag counting model is not available.");
        long t0 = System.currentTimeMillis();
        BufferedImage img = ImageIO.read(new ByteArrayInputStream(imageBytes));
        if (img == null) throw new IllegalArgumentException("Not an image.");
        int w = img.getWidth(), h = img.getHeight();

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

        int plane = SIZE * SIZE;
        int[] rgb = boxed.getRGB(0, 0, SIZE, SIZE, null, 0, SIZE);
        float[] data = new float[3 * plane];
        for (int i = 0; i < plane; i++) {
            int p = rgb[i];
            data[i] = ((p >> 16) & 0xFF) / 255f;
            data[plane + i] = ((p >> 8) & 0xFF) / 255f;
            data[2 * plane + i] = (p & 0xFF) / 255f;
        }

        List<CowDetector.Box> bags = new ArrayList<>();
        boolean person = false;
        try (OnnxTensor input = OnnxTensor.createTensor(env, FloatBuffer.wrap(data), new long[]{1, 3, SIZE, SIZE});
             OrtSession.Result out = session.run(Map.of(session.getInputNames().iterator().next(), input))) {
            // [1][4 + classes][candidates]: cx, cy, w, h in 640-space, then class scores.
            float[][] pred = ((float[][][]) out.get(0).getValue())[0];
            int n = pred[0].length;
            for (int i = 0; i < n; i++) {
                int best = -1;
                float bestScore = 0;
                for (int c = 0; c < classes.size(); c++) {
                    float s = pred[4 + c][i];
                    if (s > bestScore) { bestScore = s; best = c; }
                }
                if (best < 0 || bestScore < minScore) continue;
                if (personIds.contains(best)) {
                    if (bestScore >= 0.4f) person = true;
                    continue;
                }
                if (!bagIds.contains(best)) continue;
                double x1 = clamp((pred[0][i] - pred[2][i] / 2 - padX) / scale, 0, w);
                double y1 = clamp((pred[1][i] - pred[3][i] / 2 - padY) / scale, 0, h);
                double x2 = clamp((pred[0][i] + pred[2][i] / 2 - padX) / scale, 0, w);
                double y2 = clamp((pred[1][i] + pred[3][i] / 2 - padY) / scale, 0, h);
                if (x2 - x1 < 4 || y2 - y1 < 4) continue;
                bags.add(new CowDetector.Box(x1 / w, y1 / h, (x2 - x1) / w, (y2 - y1) / h, bestScore, "bag"));
            }
        }
        List<CowDetector.Box> kept = nms(bags);
        return new Result(kept.size(), person, kept, System.currentTimeMillis() - t0);
    }

    private static List<CowDetector.Box> nms(List<CowDetector.Box> boxes) {
        List<CowDetector.Box> sorted = new ArrayList<>(boxes);
        sorted.sort(Comparator.comparingDouble(CowDetector.Box::score).reversed());
        List<CowDetector.Box> keep = new ArrayList<>();
        for (CowDetector.Box b : sorted) {
            boolean overlaps = false;
            for (CowDetector.Box k : keep) {
                if (iou(b, k) > NMS_IOU) { overlaps = true; break; }
            }
            if (!overlaps) keep.add(b);
        }
        keep.sort(Comparator.comparingDouble((CowDetector.Box b) -> b.y()).thenComparingDouble(CowDetector.Box::x));
        return keep;
    }

    private static double iou(CowDetector.Box a, CowDetector.Box b) {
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
