package com.vocl.hackathon.data;

import android.content.Context;
import android.content.SharedPreferences;

import com.vocl.hackathon.model.Models;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Local SharedPreferences history store for completed drill autopsies,
 * powering Grades history, daily streak pill, and per-drill best-score badges.
 */
public final class LocalHistoryStore {

    private static final String PREFS = "vocl_hackathon_history";
    private static final String KEY_SESSIONS = "saved_sessions_v1";
    private static final int MAX_SESSIONS = 100;

    public static final class SavedSession {
        public String id;
        public Models.Problem problem;
        public Models.AutopsyScorecard scorecard;
        public int durationSec;
        public long completedAtMs;

        public JSONObject toJson() {
            JSONObject obj = new JSONObject();
            try {
                obj.put("id", id);
                obj.put("problem", problem.toJson());
                obj.put("scorecard", scorecard.toJson());
                obj.put("durationSec", durationSec);
                obj.put("completedAtMs", completedAtMs);
            } catch (Exception ignored) {}
            return obj;
        }

        public static SavedSession fromJson(JSONObject obj) {
            SavedSession s = new SavedSession();
            s.id = obj.optString("id", "");
            JSONObject pObj = obj.optJSONObject("problem");
            JSONObject scObj = obj.optJSONObject("scorecard");
            if (pObj == null || scObj == null) return null;
            s.problem = Models.Problem.fromJson(pObj);
            s.scorecard = Models.AutopsyScorecard.fromJson(scObj);
            s.durationSec = obj.optInt("durationSec", 0);
            s.completedAtMs = obj.optLong("completedAtMs", System.currentTimeMillis());
            return s;
        }
    }

    private LocalHistoryStore() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static void save(Context ctx, Models.Problem problem, Models.AutopsyScorecard scorecard, int durationSec) {
        save(ctx, null, problem, scorecard, durationSec);
    }

    public static void save(Context ctx, String sessionId, Models.Problem problem, Models.AutopsyScorecard scorecard, int durationSec) {
        if (problem == null || scorecard == null) return;
        List<SavedSession> existing = loadAll(ctx);
        SavedSession record = new SavedSession();
        record.id = (sessionId != null && !sessionId.trim().isEmpty())
                ? sessionId.trim()
                : (problem.id + "_" + System.currentTimeMillis());
        record.problem = problem;
        record.scorecard = scorecard;
        record.durationSec = durationSec;
        record.completedAtMs = System.currentTimeMillis();

        List<SavedSession> next = new ArrayList<>();
        next.add(record);
        for (SavedSession s : existing) {
            if (s != null && !record.id.equals(s.id)) {
                next.add(s);
            }
        }
        persistList(ctx, next);
    }

    public static synchronized List<SavedSession> mergeCloudSessions(Context ctx, List<SavedSession> cloudSessions) {
        List<SavedSession> existing = loadAll(ctx);
        if (cloudSessions == null || cloudSessions.isEmpty()) {
            return existing;
        }
        Map<String, SavedSession> byId = new HashMap<>();
        for (SavedSession s : existing) {
            if (s != null && s.id != null && !s.id.isEmpty()) {
                byId.put(s.id, s);
            }
        }
        for (SavedSession cloud : cloudSessions) {
            if (cloud != null && cloud.id != null && !cloud.id.isEmpty()) {
                byId.put(cloud.id, cloud);
            }
        }
        List<SavedSession> merged = new ArrayList<>(byId.values());
        merged.sort((a, b) -> Long.compare(b.completedAtMs, a.completedAtMs));
        persistList(ctx, merged);
        return loadAll(ctx);
    }

    private static void persistList(Context ctx, List<SavedSession> list) {
        List<SavedSession> capped = list.size() > MAX_SESSIONS ? list.subList(0, MAX_SESSIONS) : list;
        JSONArray arr = new JSONArray();
        for (SavedSession s : capped) {
            arr.put(s.toJson());
        }
        prefs(ctx).edit().putString(KEY_SESSIONS, arr.toString()).apply();
    }

    public static List<SavedSession> loadAll(Context ctx) {
        List<SavedSession> result = new ArrayList<>();
        String raw = prefs(ctx).getString(KEY_SESSIONS, "[]");
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj != null) {
                    SavedSession s = SavedSession.fromJson(obj);
                    if (s != null) result.add(s);
                }
            }
        } catch (Exception ignored) {}
        return result;
    }

    public static void clear(Context ctx) {
        prefs(ctx).edit().remove(KEY_SESSIONS).apply();
    }

    public static Map<String, Double> bestScoresByProblem(List<SavedSession> sessions) {
        Map<String, Double> map = new HashMap<>();
        for (SavedSession s : sessions) {
            if (s.problem == null || s.scorecard == null) continue;
            Double prev = map.get(s.problem.id);
            if (prev == null || s.scorecard.overallScore > prev) {
                map.put(s.problem.id, s.scorecard.overallScore);
            }
        }
        return map;
    }

    public static Map<String, Integer> attemptCountsByProblem(List<SavedSession> sessions) {
        Map<String, Integer> map = new HashMap<>();
        for (SavedSession s : sessions) {
            if (s.problem == null) continue;
            Integer prev = map.get(s.problem.id);
            map.put(s.problem.id, prev == null ? 1 : prev + 1);
        }
        return map;
    }

    public static int computeDailyStreak(List<SavedSession> sessions) {
        if (sessions == null || sessions.isEmpty()) return 0;
        Set<String> activeDays = new HashSet<>();
        Calendar cal = Calendar.getInstance();
        for (SavedSession s : sessions) {
            cal.setTimeInMillis(s.completedAtMs);
            activeDays.add(dayKey(cal));
        }

        Calendar cursor = Calendar.getInstance();
        String todayKey = dayKey(cursor);
        if (!activeDays.contains(todayKey)) {
            cursor.add(Calendar.DAY_OF_YEAR, -1);
            if (!activeDays.contains(dayKey(cursor))) {
                return 0;
            }
        }

        int streak = 0;
        while (activeDays.contains(dayKey(cursor))) {
            streak++;
            cursor.add(Calendar.DAY_OF_YEAR, -1);
        }
        return streak;
    }

    private static String dayKey(Calendar cal) {
        return cal.get(Calendar.YEAR) + "-" + cal.get(Calendar.DAY_OF_YEAR);
    }
}
