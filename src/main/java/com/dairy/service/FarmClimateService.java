package com.dairy.service;

import com.dairy.model.Setting;
import com.dairy.repository.SettingRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Month-by-month climate of the farm's location, for the breeding calendar.
 *
 * The location is the farm's {@code farm.location} row in the settings table (a town name; Hoskote when
 * the row is missing). It is looked up in India on Open-Meteo's geocoder, then the last five full years of
 * hourly weather from its archive are averaged per calendar month. Each hour's temperature and humidity
 * give that hour's temperature-humidity index (THI); per day we keep the peak, the coolest hour (night
 * recovery) and the hours at THI 72 or more. Rainfall is the monthly total. The same is kept per calendar
 * week (days 1-7, 8-14, 15-21, 22-28, 29+ of each month) as a heat load: THI degree-hours above 72 a day.
 * Cached per location for a day.
 */
@Service
public class FarmClimateService {

    public static final String LOCATION_KEY = "farm.location";
    public static final String DEFAULT_LOCATION = "Hoskote";
    public static final String COUNTRY_KEY = "farm.country";
    public static final String DEFAULT_COUNTRY = "IN";
    private static final int YEARS = 5;
    /** THI from which cows feel heat stress; hours at or above it are counted. */
    private static final double STRESS_THI = 72;
    private static final Logger log = LoggerFactory.getLogger(FarmClimateService.class);

    private final SettingRepository settings;
    private final ObjectMapper mapper = new ObjectMapper();
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
    private final Map<String, Cached> cache = new ConcurrentHashMap<>();

    private record Cached(Map<String, Object> data, LocalDate on) {}

    public FarmClimateService(SettingRepository settings) {
        this.settings = settings;
    }

    public String location() {
        return settings.findById(LOCATION_KEY).map(Setting::getSettingValue)
                .filter(s -> s != null && !s.isBlank()).orElse(DEFAULT_LOCATION).trim();
    }

    public Map<String, Object> climate() {
        return climateFor(location());
    }

    private String country() {
        return settings.findById(COUNTRY_KEY).map(Setting::getSettingValue)
                .filter(s -> s != null && s.trim().length() == 2).orElse(DEFAULT_COUNTRY).trim().toUpperCase(Locale.ROOT);
    }

    private Map<String, Object> climateFor(String location) {
        String key = location.toLowerCase(Locale.ROOT);
        Cached c = cache.get(key);
        if (c != null && c.on().equals(LocalDate.now())) return c.data();
        try {
            Map<String, Object> data = fetch(location);
            cache.put(key, new Cached(data, LocalDate.now()));
            return data;
        } catch (IllegalArgumentException e) {
            throw e;
        } catch (Exception e) {
            log.warn("Climate lookup for {} failed", location, e);
            if (c != null) return c.data(); // yesterday's is fine
            throw new IllegalStateException("Climate service unreachable");
        }
    }

    private JsonNode get(String url) throws Exception {
        HttpRequest req = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(30)).GET().build();
        HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
        if (res.statusCode() != 200) throw new IllegalStateException("HTTP " + res.statusCode());
        return mapper.readTree(res.body());
    }

    private Map<String, Object> fetch(String location) throws Exception {
        // A bare town name can match abroad ("Bangalore" -> Pakistan), so search only the farm's country.
        JsonNode geo = get("https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&format=json&countryCode="
                + country() + "&name=" + URLEncoder.encode(location, StandardCharsets.UTF_8));
        JsonNode place = geo.path("results").path(0);
        if (place.isMissingNode()) throw new IllegalArgumentException("Place not found: " + location);
        double lat = place.path("latitude").asDouble(), lon = place.path("longitude").asDouble();

        int lastYear = LocalDate.now().getYear() - 1;
        String url = String.format(Locale.ROOT,
                "https://archive-api.open-meteo.com/v1/archive?latitude=%.4f&longitude=%.4f&start_date=%d-01-01&end_date=%d-12-31"
                        + "&hourly=temperature_2m,relative_humidity_2m,precipitation&daily=precipitation_sum&timezone=auto",
                lat, lon, lastYear - YEARS + 1, lastYear);
        JsonNode body = get(url);

        // Hour by hour: temperature and humidity of the same hour give that hour's THI.
        JsonNode hourly = body.path("hourly"), hTime = hourly.path("time"),
                hTemp = hourly.path("temperature_2m"), hRh = hourly.path("relative_humidity_2m");
        JsonNode hRain = hourly.path("precipitation");
        // Calendar weeks as the app shows them: each month split at the 1st, 8th, 15th, 22nd and 29th.
        double[] wLoad = new double[60], wHours = new double[60], wRain = new double[60];
        Map<Integer, Set<String>> wDays = new HashMap<>();
        Map<String, double[]> days = new TreeMap<>(); // date -> {peak THI, lowest THI, hours >= 72, max temp}
        for (int i = 0; i < hTime.size(); i++) {
            if (hTemp.path(i).isNull() || hRh.path(i).isNull()) continue;
            double t = hTemp.path(i).asDouble(), x = thi(t, hRh.path(i).asDouble());
            double[] d = days.computeIfAbsent(hTime.path(i).asText().substring(0, 10),
                    k -> new double[]{-999, 999, 0, -999});
            d[0] = Math.max(d[0], x);
            d[1] = Math.min(d[1], x);
            if (x >= STRESS_THI) d[2]++;
            d[3] = Math.max(d[3], t);
            String iso = hTime.path(i).asText();
            int slot = slotOf(iso);
            wLoad[slot] += Math.max(0, x - STRESS_THI);
            if (x >= STRESS_THI) wHours[slot]++;
            wRain[slot] += hRain.path(i).isNull() ? 0 : hRain.path(i).asDouble();
            wDays.computeIfAbsent(slot, k -> new HashSet<>()).add(iso.substring(0, 10));
        }
        double[] peak = new double[12], night = new double[12], hot = new double[12], tMax = new double[12];
        int[] n = new int[12];
        for (Map.Entry<String, double[]> e : days.entrySet()) {
            int m = Integer.parseInt(e.getKey().substring(5, 7)) - 1;
            double[] d = e.getValue();
            peak[m] += d[0]; night[m] += d[1]; hot[m] += d[2]; tMax[m] += d[3]; n[m]++;
        }
        JsonNode daily = body.path("daily"), dTime = daily.path("time"), rain = daily.path("precipitation_sum");
        double[] rainSum = new double[12];
        for (int i = 0; i < dTime.size(); i++) {
            if (rain.path(i).isNull()) continue;
            rainSum[Integer.parseInt(dTime.path(i).asText().substring(5, 7)) - 1] += rain.path(i).asDouble();
        }

        List<Map<String, Object>> months = new ArrayList<>();
        for (int m = 0; m < 12; m++) {
            Map<String, Object> mo = new LinkedHashMap<>();
            boolean has = n[m] > 0;
            mo.put("month", m);
            mo.put("tMax", has ? round1(tMax[m] / n[m]) : null);
            mo.put("thi", has ? round1(peak[m] / n[m]) : null);        // typical daily peak
            mo.put("nightThi", has ? round1(night[m] / n[m]) : null);  // typical coolest hour
            mo.put("hotHours", has ? round1(hot[m] / n[m]) : null);    // hours a day at THI 72+
            mo.put("rainMm", Math.round(rainSum[m] / YEARS));
            months.add(mo);
        }
        // Typical afternoon (daily max) temperature per week.
        double[] wTmax = new double[60];
        int[] wTn = new int[60];
        for (Map.Entry<String, double[]> e : days.entrySet()) {
            int slot = slotOf(e.getKey());
            wTmax[slot] += e.getValue()[3];
            wTn[slot]++;
        }
        List<Map<String, Object>> weeks = new ArrayList<>();
        for (int slot = 0; slot < 60; slot++) {
            int nd = wDays.getOrDefault(slot, Set.of()).size();
            Map<String, Object> w = new LinkedHashMap<>();
            w.put("month", slot / 5);
            w.put("week", slot % 5);
            w.put("heatLoad", nd == 0 ? null : round1(wLoad[slot] / nd));  // THI degree-hours above 72, per day
            w.put("hotHours", nd == 0 ? null : round1(wHours[slot] / nd)); // hours a day at THI 72+
            w.put("rainMm", round1(wRain[slot] / YEARS));                  // rain in that week, per year
            w.put("tMax", wTn[slot] == 0 ? null : round1(wTmax[slot] / wTn[slot]));
            weeks.add(w);
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("location", location);
        out.put("place", place.path("name").asText(location));
        out.put("region", String.join(", ", nonBlank(place.path("admin2").asText(""), place.path("admin1").asText(""))));
        out.put("latitude", lat);
        out.put("longitude", lon);
        out.put("years", (lastYear - YEARS + 1) + "-" + lastYear);
        out.put("months", months);
        out.put("weeks", weeks);
        return out;
    }

    /** Temperature-humidity index (NRC 1971): above ~72 cattle start to feel heat stress. */
    static double thi(double tempC, double rhPct) {
        return (1.8 * tempC + 32) - (0.55 - 0.0055 * rhPct) * (1.8 * tempC - 26);
    }

    /** Week slot 0-59: month * 5 + week of month (days 1-7, 8-14, 15-21, 22-28, 29+). */
    static int slotOf(String isoDateTime) {
        int m = Integer.parseInt(isoDateTime.substring(5, 7)) - 1, d = Integer.parseInt(isoDateTime.substring(8, 10));
        return m * 5 + Math.min(4, (d - 1) / 7);
    }

    private static double round1(double v) { return Math.round(v * 10) / 10.0; }

    private static List<String> nonBlank(String... xs) {
        return Arrays.stream(xs).filter(s -> s != null && !s.isBlank()).toList();
    }
}
