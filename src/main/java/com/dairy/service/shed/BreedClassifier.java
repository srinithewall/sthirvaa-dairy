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

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.*;

/**
 * Names the breed of each cow box: the farm's HF, Jersey, Gir and Buffalo, plus common Indian
 * breeds (Sahiwal, Red Sindhi, Tharparkar, Kankrej, Hallikar, Amritmahal, Ongole) so a cow of
 * another breed shows its own name instead of being forced into the nearest farm breed.
 *
 * 1. Coat colour picks the group: black-and-white (HF), brown or light (any breed but HF and buffalo),
 *    all black (HF cross or buffalo, but only if that is also the top pick among every breed: a dark
 *    coat is not always HF or buffalo); white, grey or mixed coats are compared against every breed.
 * 2. Inside a group, cows staff have already named win (picture fingerprint match);
 *    with none taught yet, a ready-trained picture model (CLIP) makes a guess.
 *
 * Guesses are marked as such: the farm's own examples are what make this reliable.
 */
@Service
public class BreedClassifier {

    private static final Logger log = LoggerFactory.getLogger(BreedClassifier.class);
    public static final String MODEL = "clip-l14-q";
    /** Bump when the breed list or rules change, so photos are named again (MODEL stays: taught examples keep matching). */
    public static final String RULES = "v4";
    /** Same names and order as models/breed_text.json. */
    public static final List<String> BREEDS = List.of("HF", "Jersey", "Gir", "Buffalo",
        "Sahiwal", "Red Sindhi", "Tharparkar", "Kankrej", "Hallikar", "Amritmahal", "Ongole");
    private static final String VISION = "models/clip-l14-vision-q.onnx";
    private static final String TEXT = "models/breed_text.json";
    private static final int SIZE = 224;
    private static final float[] MEAN = {0.48145466f, 0.4578275f, 0.40821073f};
    private static final float[] STD = {0.26862954f, 0.26130258f, 0.27577711f};
    /** A taught example of the same coat group this close is taken to be the same animal (CLIP L/14: same animal across photos ~0.87, a different brown breed ~0.75). */
    private static final double SAME_ANIMAL = 0.85;
    /**
     * Below this the picture model's pick is not shown: the cow is "not sure" rather than a wrong breed.
     * The farm asked for at least 60% sureness; on the test photos every pick above that was right.
     */
    private static final double SURE = 0.6;

    /** HF, BROWN, BLACK or UNCLEAR, from the share of white, black and brown pixels in the middle of the box. */
    public record Coat(double white, double black, double brown, String group) {}

    /**
     * method: COLOUR (coat settles it), TAUGHT (matched staff examples), GUESS (picture model, sure enough),
     * UNSURE (no breed given), PARTIAL (cow cut off at the edge).
     */
    public record Guess(String breed, double score, String coat, String method) {}

    /** A staff-named example, ready for matching. */
    public record Example(String breed, float[] embedding) {}

    /** STANDING or LYING when at least 60% sure, else null (not sure). */
    public record Posture(String posture, double score) {}

    private OrtEnvironment env;
    private OrtSession session;
    private Map<String, float[]> text;
    private float[] standing, lying;
    private boolean failed;

    public synchronized boolean available() {
        if (session != null) return true;
        if (failed) return false;
        ClassPathResource vis = new ClassPathResource(VISION), txt = new ClassPathResource(TEXT);
        if (!vis.exists() || !txt.exists()) {
            log.warn("Breed naming is off: {} or {} is not in the build", VISION, TEXT);
            failed = true;
            return false;
        }
        try (InputStream in = vis.getInputStream(); InputStream t = txt.getInputStream()) {
            JsonNode root = new ObjectMapper().readTree(t);
            JsonNode emb = root.get("embeddings");
            Map<String, float[]> m = new LinkedHashMap<>();
            for (String b : BREEDS) {
                JsonNode arr = emb.get(b);
                float[] v = new float[arr.size()];
                for (int i = 0; i < v.length; i++) v[i] = (float) arr.get(i).asDouble();
                m.put(b, v);
            }
            env = OrtEnvironment.getEnvironment();
            OrtSession.SessionOptions opts = new OrtSession.SessionOptions();
            opts.setIntraOpNumThreads(2);
            session = env.createSession(in.readAllBytes(), opts);
            text = m;
            standing = vector(root.get("posture").get("standing"));
            lying = vector(root.get("posture").get("lying"));
            log.info("Breed model loaded ({})", VISION);
            return true;
        } catch (Exception e) {
            log.error("Breed model failed to load", e);
            failed = true;
            return false;
        }
    }

    public Guess classify(BufferedImage img, CowDetector.Box b, List<Example> examples) throws Exception {
        return classify(img, b, examples, null);
    }

    /** Whether the box sits at the photo's edge with only a sliver of the cow showing. */
    public static boolean partial(CowDetector.Box b) {
        boolean atEdge = b.x() < 0.01 || b.x() + b.w() > 0.99;
        return atEdge && b.w() < 0.15;
    }

    /** As above, reusing a fingerprint already made for the box (null: made here if needed). */
    public Guess classify(BufferedImage img, CowDetector.Box b, List<Example> examples, float[] embedding) throws Exception {
        Coat coat = coat(img, b);
        // A sliver of a cow at the photo's edge: count it, but don't name it.
        if (partial(b)) return new Guess(null, 0, coat.group(), "PARTIAL");
        if ("HF".equals(coat.group())) return new Guess("HF", 0.95, coat.group(), "COLOUR");

        List<String> candidates = switch (coat.group()) {
            case "BROWN" -> BREEDS.stream().filter(x -> !x.equals("HF") && !x.equals("Buffalo")).toList();
            case "BLACK" -> List.of("HF", "Buffalo");
            default -> BREEDS;
        };
        float[] e = embedding != null ? embedding : embed(img, b);

        Map<String, Double> best = new LinkedHashMap<>();
        for (Example ex : examples) {
            if (!candidates.contains(ex.breed()) || ex.embedding().length != e.length) continue;
            best.merge(ex.breed(), dot(e, ex.embedding()), Math::max);
        }
        if (best.size() == candidates.size() && candidates.size() > 1) {
            Map.Entry<String, Double> top = softmaxTop(best, 50);
            if (top.getValue() < SURE) return new Guess(null, top.getValue(), coat.group(), "UNSURE");
            return new Guess(top.getKey(), top.getValue(), coat.group(), "TAUGHT");
        }
        Optional<Map.Entry<String, Double>> close = best.entrySet().stream()
            .filter(en -> en.getValue() >= SAME_ANIMAL).max(Map.Entry.comparingByValue());
        if (close.isPresent()) return new Guess(close.get().getKey(), close.get().getValue(), coat.group(), "TAUGHT");

        Map<String, Double> zs = new LinkedHashMap<>();
        for (String c : candidates) zs.put(c, dot(e, text.get(c)));
        Map.Entry<String, Double> top = softmaxTop(zs, 100);
        if (top.getValue() < SURE) return new Guess(null, top.getValue(), coat.group(), "UNSURE");
        if ("BLACK".equals(coat.group())) {
            // HF-or-buffalo is a forced choice; trust it only if no other breed looks closer.
            String overall = null;
            double bestSim = -2;
            for (String c : BREEDS) {
                double sim = dot(e, text.get(c));
                if (sim > bestSim) { bestSim = sim; overall = c; }
            }
            if (!top.getKey().equals(overall)) return new Guess(null, top.getValue(), coat.group(), "UNSURE");
        }
        return new Guess(top.getKey(), top.getValue(), coat.group(), "GUESS");
    }

    /**
     * Standing or lying, from the same fingerprint as the breed. Box shape alone can't tell:
     * a standing cow seen side-on is as wide as a lying one.
     */
    public Posture posture(float[] e) {
        Map<String, Double> sims = new LinkedHashMap<>();
        sims.put("STANDING", dot(e, standing));
        sims.put("LYING", dot(e, lying));
        Map.Entry<String, Double> top = softmaxTop(sims, 100);
        return new Posture(top.getValue() >= SURE ? top.getKey() : null, top.getValue());
    }

    private static float[] vector(JsonNode arr) {
        float[] v = new float[arr.size()];
        for (int i = 0; i < v.length; i++) v[i] = (float) arr.get(i).asDouble();
        return v;
    }

    /** Coat colour shares in the middle of the box (skips the edges, where neighbours and floor creep in). */
    public static Coat coat(BufferedImage img, CowDetector.Box b) {
        int w = img.getWidth(), h = img.getHeight();
        int x1 = (int) ((b.x() + 0.2 * b.w()) * w), x2 = (int) ((b.x() + 0.8 * b.w()) * w);
        int y1 = (int) ((b.y() + 0.15 * b.h()) * h), y2 = (int) ((b.y() + 0.65 * b.h()) * h);
        int step = Math.max(1, Math.min(x2 - x1, y2 - y1) / 80);
        long n = 0, white = 0, black = 0, brown = 0;
        float[] hsb = new float[3];
        for (int y = Math.max(0, y1); y < Math.min(h, y2); y += step) {
            for (int x = Math.max(0, x1); x < Math.min(w, x2); x += step) {
                int p = img.getRGB(x, y);
                Color.RGBtoHSB((p >> 16) & 0xFF, (p >> 8) & 0xFF, p & 0xFF, hsb);
                float hue = hsb[0] * 360, s = hsb[1], v = hsb[2];
                n++;
                if (v > 0.647f && s < 0.235f) white++;
                else if (v < 0.275f) black++;
                else if (hue > 5 && hue < 45 && s > 0.275f && v < 0.92f) brown++;
            }
        }
        if (n == 0) return new Coat(0, 0, 0, "UNCLEAR");
        double W = (double) white / n, K = (double) black / n, B = (double) brown / n;
        String group = B >= 0.30 ? "BROWN"
            : W >= 0.10 && K >= 0.25 ? "HF"
            : K >= 0.60 && W < 0.10 ? "BLACK"
            : "UNCLEAR";
        return new Coat(W, K, B, group);
    }

    /** Picture fingerprint of the box, unit length. */
    public synchronized float[] embed(BufferedImage img, CowDetector.Box b) throws Exception {
        if (!available()) throw new IllegalStateException("Breed model is not available.");
        int w = img.getWidth(), h = img.getHeight();
        int x = (int) (b.x() * w), y = (int) (b.y() * h);
        int cw = Math.max(1, Math.min(w - x, (int) Math.round(b.w() * w)));
        int ch = Math.max(1, Math.min(h - y, (int) Math.round(b.h() * h)));
        BufferedImage crop = img.getSubimage(x, y, cw, ch);

        // Pad to a square so the whole cow fits, then scale to 224.
        int side = Math.max(cw, ch);
        double scale = (double) SIZE / side;
        int nw = (int) Math.round(cw * scale), nh = (int) Math.round(ch * scale);
        BufferedImage sq = new BufferedImage(SIZE, SIZE, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = sq.createGraphics();
        g.setColor(new Color(124, 116, 104));
        g.fillRect(0, 0, SIZE, SIZE);
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
        g.drawImage(crop, (SIZE - nw) / 2, (SIZE - nh) / 2, nw, nh, null);
        g.dispose();

        int plane = SIZE * SIZE;
        int[] rgb = sq.getRGB(0, 0, SIZE, SIZE, null, 0, SIZE);
        float[] data = new float[3 * plane];
        for (int i = 0; i < plane; i++) {
            int p = rgb[i];
            data[i] = (((p >> 16) & 0xFF) / 255f - MEAN[0]) / STD[0];
            data[plane + i] = (((p >> 8) & 0xFF) / 255f - MEAN[1]) / STD[1];
            data[2 * plane + i] = ((p & 0xFF) / 255f - MEAN[2]) / STD[2];
        }
        try (OnnxTensor input = OnnxTensor.createTensor(env, FloatBuffer.wrap(data), new long[]{1, 3, SIZE, SIZE});
             OrtSession.Result out = session.run(Map.of(session.getInputNames().iterator().next(), input))) {
            float[] e = ((float[][]) out.get(0).getValue())[0];
            double norm = 0;
            for (float f : e) norm += f * f;
            norm = Math.sqrt(norm);
            for (int i = 0; i < e.length; i++) e[i] /= (float) norm;
            return e;
        }
    }

    public static String encode(float[] v) {
        ByteBuffer bb = ByteBuffer.allocate(v.length * 4).order(ByteOrder.LITTLE_ENDIAN);
        for (float f : v) bb.putFloat(f);
        return Base64.getEncoder().encodeToString(bb.array());
    }

    public static float[] decode(String s) {
        ByteBuffer bb = ByteBuffer.wrap(Base64.getDecoder().decode(s)).order(ByteOrder.LITTLE_ENDIAN);
        float[] v = new float[bb.remaining() / 4];
        for (int i = 0; i < v.length; i++) v[i] = bb.getFloat();
        return v;
    }

    private static double dot(float[] a, float[] b) {
        double s = 0;
        for (int i = 0; i < a.length; i++) s += a[i] * b[i];
        return s;
    }

    private static Map.Entry<String, Double> softmaxTop(Map<String, Double> sims, double temp) {
        double max = Collections.max(sims.values()), sum = 0;
        Map<String, Double> p = new LinkedHashMap<>();
        for (var en : sims.entrySet()) {
            double v = Math.exp(temp * (en.getValue() - max));
            p.put(en.getKey(), v);
            sum += v;
        }
        String best = null;
        double bestP = -1;
        for (var en : p.entrySet()) {
            double v = en.getValue() / sum;
            if (v > bestP) { bestP = v; best = en.getKey(); }
        }
        return Map.entry(best, bestP);
    }
}
