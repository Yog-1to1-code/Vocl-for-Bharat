package com.vocl.hackathon.model;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

public final class Models {
    private Models() {}

    /**
     * Shared 4-tier Apple Dark Mode semantic color scale for every score readout.
     * < 4.0 -> #FF4245 (Red), 4.0-5.9 -> #FF9230 (Orange),
     * 6.0-7.4 -> #FFD600 (Yellow), >= 7.5 -> #30D158 (Green).
     */
    public static int scoreColor(double score) {
        if (score >= 7.5) return android.graphics.Color.parseColor("#30D158");
        if (score >= 6.0) return android.graphics.Color.parseColor("#FFD600");
        if (score >= 4.0) return android.graphics.Color.parseColor("#FF9230");
        return android.graphics.Color.parseColor("#FF4245");
    }

    public enum LiveSessionState {
        IDLE,
        CONNECTING,
        LISTENING,
        SPEAKING,
        ANALYZING,
        PAUSED,
        ENDING,
        COMPLETED,
        ERROR
    }

    public static class Problem {
        public String id;
        public String title;
        public Integer leetcodeNumber;
        public String category;
        public String difficulty;
        public int estimatedMinutes;
        public List<String> tags = new ArrayList<>();
        public String prompt;
        public List<String> constraints = new ArrayList<>();
        public String optimalComplexity;
        public List<String> expectedEdgeCases = new ArrayList<>();
        public List<String> socraticHints = new ArrayList<>();

        public static Problem fromJson(JSONObject obj) {
            Problem p = new Problem();
            p.id = obj.optString("id", "");
            p.title = obj.optString("title", "");
            int lcNum = obj.optInt("leetcodeNumber", -1);
            p.leetcodeNumber = lcNum > 0 ? lcNum : null;
            p.category = obj.optString("category", "DSA");
            p.difficulty = obj.optString("difficulty", "Medium");
            p.estimatedMinutes = obj.optInt("estimatedMinutes", 10);
            p.tags = toStringList(obj.optJSONArray("tags"));
            p.prompt = obj.optString("prompt", "");
            p.constraints = toStringList(obj.optJSONArray("constraints"));
            p.optimalComplexity = obj.optString("optimalComplexity", "");
            p.expectedEdgeCases = toStringList(obj.optJSONArray("expectedEdgeCases"));
            p.socraticHints = toStringList(obj.optJSONArray("socraticHints"));
            return p;
        }

        public JSONObject toJson() throws JSONException {
            JSONObject obj = new JSONObject();
            obj.put("id", id);
            obj.put("title", title);
            if (leetcodeNumber != null) {
                obj.put("leetcodeNumber", leetcodeNumber);
            }
            obj.put("category", category);
            obj.put("difficulty", difficulty);
            obj.put("estimatedMinutes", estimatedMinutes);
            obj.put("tags", new JSONArray(tags));
            obj.put("prompt", prompt);
            obj.put("constraints", new JSONArray(constraints));
            obj.put("optimalComplexity", optimalComplexity);
            obj.put("expectedEdgeCases", new JSONArray(expectedEdgeCases));
            obj.put("socraticHints", new JSONArray(socraticHints));
            return obj;
        }
    }

    public static class QuotaStatus {
        public boolean isUnlimited;
        public int usedSeconds;
        public Integer remainingSeconds;
        public int dailyLimitSeconds = 600;

        public static QuotaStatus fromJson(JSONObject obj) {
            QuotaStatus q = new QuotaStatus();
            if (obj == null) return q;
            q.isUnlimited = obj.optBoolean("isUnlimited", false);
            q.usedSeconds = obj.optInt("usedSeconds", 0);
            q.dailyLimitSeconds = obj.optInt("dailyLimitSeconds", 600);
            if (!q.isUnlimited && !obj.isNull("remainingSeconds")) {
                q.remainingSeconds = obj.optInt("remainingSeconds", Math.max(0, q.dailyLimitSeconds - q.usedSeconds));
            } else {
                q.remainingSeconds = null;
            }
            return q;
        }
    }

    public static class StartSessionResponse {
        public String sessionId;
        public Problem problem;
        public String ephemeralToken;
        public String liveModel;
        public String wsUrl;
        public String systemInstruction;
        public JSONArray toolDeclarations;
        public String uploadUrl;
        public String uploadToken;
        public String audioPath;
        public QuotaStatus quota;

        public static StartSessionResponse fromJson(JSONObject obj) {
            StartSessionResponse r = new StartSessionResponse();
            r.sessionId = obj.optString("sessionId", "");
            JSONObject probObj = obj.optJSONObject("problem");
            if (probObj != null) {
                r.problem = Problem.fromJson(probObj);
            }
            r.ephemeralToken = obj.optString("ephemeralToken", "");
            r.liveModel = obj.optString("liveModel", "gemini-3.8-live");
            r.wsUrl = obj.optString("wsUrl", "");
            r.systemInstruction = obj.optString("systemInstruction", "");
            r.toolDeclarations = obj.optJSONArray("toolDeclarations");
            if (r.toolDeclarations == null) {
                r.toolDeclarations = new JSONArray();
            }
            r.uploadUrl = obj.optString("uploadUrl", "");
            r.uploadToken = obj.optString("uploadToken", "");
            r.audioPath = obj.optString("audioPath", "");
            JSONObject quotaObj = obj.optJSONObject("quota");
            if (quotaObj != null) {
                r.quota = QuotaStatus.fromJson(quotaObj);
            }
            return r;
        }
    }

    public static class TranscriptTurn {
        public String role;
        public String text;
        public long timestampMs;

        public TranscriptTurn(String role, String text, long timestampMs) {
            this.role = role;
            this.text = text;
            this.timestampMs = timestampMs;
        }

        public JSONObject toJson() throws JSONException {
            JSONObject obj = new JSONObject();
            obj.put("role", role);
            obj.put("text", text);
            obj.put("timestampMs", timestampMs);
            return obj;
        }
    }

    public static class ClientTelemetry {
        public long connectLatencyMs;
        public int bargeInCount;
        public int toolCallCount;
        public int hintsTriggered;
        public int audioChunksSent;
        public int audioChunksReceived;
        public boolean pocketModeService = true;

        public JSONObject toJson() throws JSONException {
            JSONObject obj = new JSONObject();
            obj.put("connectLatencyMs", connectLatencyMs);
            obj.put("bargeInCount", bargeInCount);
            obj.put("toolCallCount", toolCallCount);
            obj.put("hintsTriggered", hintsTriggered);
            obj.put("audioChunksSent", audioChunksSent);
            obj.put("audioChunksReceived", audioChunksReceived);
            obj.put("pocketModeService", pocketModeService);
            return obj;
        }
    }

    public static class AutopsyScorecard {
        public double overallScore;
        public double correctnessScore;
        public double complexityScore;
        public double edgeCasesScore;
        public double communicationScore;
        public boolean isOptimal;
        public String userComplexity;
        public String optimalComplexity;
        public List<String> missedEdgeCases = new ArrayList<>();
        public List<String> logicIssues = new ArrayList<>();
        public int hintsUsed;
        public String communicationFeedback;
        public String summary;

        public static AutopsyScorecard fromJson(JSONObject obj) {
            AutopsyScorecard s = new AutopsyScorecard();
            if (obj == null) return s;
            s.overallScore = optDoubleAny(obj, 0.0, "overallScore", "overall_score");
            s.correctnessScore = optDoubleAny(obj, s.overallScore, "correctnessScore", "correctness_score");
            s.complexityScore = optDoubleAny(obj, s.overallScore, "complexityScore", "complexity_score");
            s.edgeCasesScore = optDoubleAny(obj, s.overallScore, "edgeCasesScore", "edge_cases_score");
            s.communicationScore = optDoubleAny(obj, s.overallScore, "communicationScore", "communication_score");
            s.isOptimal = obj.has("isOptimal") ? obj.optBoolean("isOptimal", false) : obj.optBoolean("is_optimal", false);
            s.userComplexity = obj.optString("userComplexity", obj.optString("user_complexity", "Not stated"));
            s.optimalComplexity = obj.optString("optimalComplexity", obj.optString("optimal_complexity", ""));
            s.missedEdgeCases = toStringList(obj.optJSONArray("missedEdgeCases"));
            s.logicIssues = toStringList(obj.optJSONArray("logicIssues"));
            s.hintsUsed = obj.optInt("hintsUsed", 0);
            s.communicationFeedback = obj.optString("communicationFeedback", "");
            s.summary = obj.optString("summary", "");
            return s;
        }

        private static double optDoubleAny(JSONObject obj, double fallback, String primaryKey, String secondaryKey) {
            if (obj.has(primaryKey) && !obj.isNull(primaryKey)) {
                double val = obj.optDouble(primaryKey, Double.NaN);
                if (!Double.isNaN(val)) return val;
            }
            if (obj.has(secondaryKey) && !obj.isNull(secondaryKey)) {
                double val = obj.optDouble(secondaryKey, Double.NaN);
                if (!Double.isNaN(val)) return val;
            }
            return fallback;
        }

        public JSONObject toJson() throws JSONException {
            JSONObject obj = new JSONObject();
            obj.put("overallScore", overallScore);
            obj.put("correctnessScore", correctnessScore);
            obj.put("complexityScore", complexityScore);
            obj.put("edgeCasesScore", edgeCasesScore);
            obj.put("communicationScore", communicationScore);
            obj.put("isOptimal", isOptimal);
            obj.put("userComplexity", userComplexity);
            obj.put("optimalComplexity", optimalComplexity);
            obj.put("missedEdgeCases", new JSONArray(missedEdgeCases));
            obj.put("logicIssues", new JSONArray(logicIssues));
            obj.put("hintsUsed", hintsUsed);
            obj.put("communicationFeedback", communicationFeedback);
            obj.put("summary", summary);
            return obj;
        }
    }

    public static class PocketSessionSnapshot {
        public final Problem activeProblem;
        public final LiveSessionState state;
        public final int elapsedSec;
        public final float amplitude;
        public final boolean muted;
        public final String error;
        public final AutopsyScorecard scorecard;
        public final String liveCaption;

        public PocketSessionSnapshot(
                Problem activeProblem,
                LiveSessionState state,
                int elapsedSec,
                float amplitude,
                boolean muted,
                String error,
                AutopsyScorecard scorecard
        ) {
            this(activeProblem, state, elapsedSec, amplitude, muted, error, scorecard, "");
        }

        public PocketSessionSnapshot(
                Problem activeProblem,
                LiveSessionState state,
                int elapsedSec,
                float amplitude,
                boolean muted,
                String error,
                AutopsyScorecard scorecard,
                String liveCaption
        ) {
            this.activeProblem = activeProblem;
            this.state = state;
            this.elapsedSec = elapsedSec;
            this.amplitude = amplitude;
            this.muted = muted;
            this.error = error;
            this.scorecard = scorecard;
            this.liveCaption = liveCaption != null ? liveCaption : "";
        }

        public static PocketSessionSnapshot idle() {
            return new PocketSessionSnapshot(null, LiveSessionState.IDLE, 0, 0f, false, null, null, "");
        }
    }

    public static List<String> toStringList(JSONArray arr) {
        List<String> list = new ArrayList<>();
        if (arr == null) return list;
        for (int i = 0; i < arr.length(); i++) {
            String v = arr.optString(i, "");
            if (!v.isEmpty()) {
                list.add(v);
            }
        }
        return list;
    }
}
