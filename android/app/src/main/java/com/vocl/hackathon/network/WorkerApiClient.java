package com.vocl.hackathon.network;

import android.content.Context;

import com.vocl.hackathon.BuildConfig;
import com.vocl.hackathon.data.AuthSessionStore;
import com.vocl.hackathon.data.LocalHistoryStore;
import com.vocl.hackathon.model.Models;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

/**
 * HTTP client for the isolated Cloudflare Worker control plane (BuildConfig.API_BASE_URL)
 * plus direct client -> Supabase Storage signed upload PUT (zero Worker audio proxy).
 */
public final class WorkerApiClient {

    private static final MediaType JSON_MEDIA = MediaType.parse("application/json; charset=utf-8");

    public static final OkHttpClient HTTP_CLIENT = new OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .pingInterval(20, TimeUnit.SECONDS)
            .build();

    private static final OkHttpClient GRADING_CLIENT = new OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(35, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .build();

    public static final class FetchProblemsResult {
        public final List<Models.Problem> problems;
        public final boolean fromFallback;
        public final String errorReason;

        public FetchProblemsResult(List<Models.Problem> problems, boolean fromFallback, String errorReason) {
            this.problems = problems;
            this.fromFallback = fromFallback;
            this.errorReason = errorReason;
        }
    }

    private WorkerApiClient() {}

    public static String baseUrl() {
        String raw = BuildConfig.API_BASE_URL != null ? BuildConfig.API_BASE_URL.trim() : "";
        while (raw.endsWith("/")) {
            raw = raw.substring(0, raw.length() - 1);
        }
        return raw;
    }

    public static FetchProblemsResult fetchProblemsWithDiagnostics(Context context) {
        String errorReason = null;
        try {
            Request req = new Request.Builder()
                    .url(baseUrl() + "/api/problems")
                    .get()
                    .build();
            try (Response resp = HTTP_CLIENT.newCall(req).execute()) {
                if (resp.isSuccessful() && resp.body() != null) {
                    String body = resp.body().string();
                    if (!body.trim().isEmpty()) {
                        List<Models.Problem> parsed = parseProblems(body);
                        if (!parsed.isEmpty()) {
                            return new FetchProblemsResult(parsed, false, null);
                        }
                    }
                    errorReason = "Empty response from /api/problems";
                } else {
                    errorReason = "HTTP " + resp.code() + " from " + baseUrl();
                }
            }
        } catch (Exception e) {
            String msg = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
            errorReason = "Offline fallback (" + msg + ")";
        }

        List<Models.Problem> fallback = loadBundledProblems(context);
        return new FetchProblemsResult(fallback, true, errorReason);
    }

    public static List<Models.Problem> loadBundledProblems(Context context) {
        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(context.getAssets().open("problems.json"), StandardCharsets.UTF_8))) {
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) {
                sb.append(line);
            }
            return parseProblems(sb.toString());
        } catch (Exception e) {
            return new ArrayList<>();
        }
    }

    private static List<Models.Problem> parseProblems(String jsonText) throws JSONException {
        JSONArray arr = new JSONArray(jsonText);
        List<Models.Problem> list = new ArrayList<>(arr.length());
        for (int i = 0; i < arr.length(); i++) {
            JSONObject obj = arr.optJSONObject(i);
            if (obj != null) {
                list.add(Models.Problem.fromJson(obj));
            }
        }
        return list;
    }

    private static void attachAuthHeaders(Context context, Request.Builder builder) {
        String judgeCode = BuildConfig.JUDGE_CODE != null ? BuildConfig.JUDGE_CODE.trim() : "";
        if (!judgeCode.isEmpty()) {
            builder.addHeader("X-Judge-Code", judgeCode);
        }
        if (context != null) {
            String token = AuthSessionStore.getAccessToken(context);
            if (token != null && !token.trim().isEmpty()) {
                builder.addHeader("Authorization", "Bearer " + token.trim());
            }
        }
    }

    public static Models.QuotaStatus fetchQuota(Context context) {
        try {
            Request.Builder builder = new Request.Builder()
                    .url(baseUrl() + "/api/quota")
                    .get();
            attachAuthHeaders(context, builder);
            try (Response resp = HTTP_CLIENT.newCall(builder.build()).execute()) {
                if (resp.isSuccessful() && resp.body() != null) {
                    return Models.QuotaStatus.fromJson(new JSONObject(resp.body().string()));
                }
            }
        } catch (Exception ignored) {}
        return null;
    }

    public static List<LocalHistoryStore.SavedSession> fetchUserSessions(Context context) {
        List<LocalHistoryStore.SavedSession> result = new ArrayList<>();
        try {
            Request.Builder builder = new Request.Builder()
                    .url(baseUrl() + "/api/sessions")
                    .get();
            attachAuthHeaders(context, builder);
            try (Response resp = HTTP_CLIENT.newCall(builder.build()).execute()) {
                if (!resp.isSuccessful() || resp.body() == null) {
                    return result;
                }
                String body = resp.body().string();
                JSONObject root = new JSONObject(body);
                JSONArray arr = root.optJSONArray("sessions");
                if (arr == null) return result;
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject item = arr.optJSONObject(i);
                    if (item == null) continue;
                    JSONObject pObj = item.optJSONObject("problem");
                    JSONObject scObj = item.optJSONObject("scorecard");
                    if (pObj == null || scObj == null) continue;
                    LocalHistoryStore.SavedSession s = new LocalHistoryStore.SavedSession();
                    s.id = item.optString("id", "");
                    s.problem = Models.Problem.fromJson(pObj);
                    s.scorecard = Models.AutopsyScorecard.fromJson(scObj);
                    s.durationSec = item.optInt("durationSec", 0);
                    String completedAt = item.optString("completedAt", "");
                    s.completedAtMs = parseIsoTimestampMs(completedAt);
                    if (!s.id.isEmpty()) {
                        result.add(s);
                    }
                }
            }
        } catch (Exception ignored) {}
        return result;
    }

    private static long parseIsoTimestampMs(String iso) {
        if (iso == null || iso.trim().isEmpty()) {
            return System.currentTimeMillis();
        }
        try {
            return java.time.Instant.parse(iso.trim()).toEpochMilli();
        } catch (Exception e) {
            return System.currentTimeMillis();
        }
    }

    public static Models.StartSessionResponse startSession(Context context, String problemId) throws IOException, JSONException {
        JSONObject payload = new JSONObject();
        payload.put("problemId", problemId);
        payload.put("platform", "android");
        String judgeCode = BuildConfig.JUDGE_CODE != null ? BuildConfig.JUDGE_CODE.trim() : "";
        if (!judgeCode.isEmpty()) {
            payload.put("judgeCode", judgeCode);
        }

        Request.Builder builder = new Request.Builder()
                .url(baseUrl() + "/api/session/start")
                .post(RequestBody.create(payload.toString(), JSON_MEDIA));
        attachAuthHeaders(context, builder);

        try (Response resp = HTTP_CLIENT.newCall(builder.build()).execute()) {
            String body = resp.body() != null ? resp.body().string() : "";
            if (!resp.isSuccessful()) {
                throw new IOException(extractError(body, "Start session failed (" + resp.code() + ")"));
            }
            return Models.StartSessionResponse.fromJson(new JSONObject(body));
        }
    }

    public static JSONObject relayToolCall(
            String sessionId,
            String problemId,
            String toolName,
            JSONObject args
    ) throws IOException, JSONException {
        JSONObject payload = new JSONObject();
        payload.put("sessionId", sessionId);
        payload.put("problemId", problemId);
        payload.put("toolName", toolName);
        payload.put("args", args != null ? args : new JSONObject());

        Request req = new Request.Builder()
                .url(baseUrl() + "/api/tool")
                .post(RequestBody.create(payload.toString(), JSON_MEDIA))
                .build();

        try (Response resp = HTTP_CLIENT.newCall(req).execute()) {
            String body = resp.body() != null ? resp.body().string() : "";
            if (!resp.isSuccessful()) {
                throw new IOException(extractError(body, "Tool evaluation failed (" + resp.code() + ")"));
            }
            return new JSONObject(body);
        }
    }

    public static Models.AutopsyScorecard endSession(
            Context context,
            String sessionId,
            String problemId,
            int durationSec,
            List<Models.TranscriptTurn> transcript,
            boolean audioUploaded,
            Models.ClientTelemetry telemetry
    ) throws IOException, JSONException {
        JSONArray transcriptArr = new JSONArray();
        if (transcript != null) {
            for (Models.TranscriptTurn turn : transcript) {
                transcriptArr.put(turn.toJson());
            }
        }

        JSONObject payload = new JSONObject();
        payload.put("sessionId", sessionId);
        payload.put("problemId", problemId);
        payload.put("durationSec", durationSec);
        payload.put("transcript", transcriptArr);
        payload.put("audioUploaded", audioUploaded);
        payload.put("clientTelemetry", telemetry != null ? telemetry.toJson() : new JSONObject());

        Request.Builder builder = new Request.Builder()
                .url(baseUrl() + "/api/session/end")
                .post(RequestBody.create(payload.toString(), JSON_MEDIA));
        attachAuthHeaders(context, builder);

        try (Response resp = GRADING_CLIENT.newCall(builder.build()).execute()) {
            String body = resp.body() != null ? resp.body().string() : "";
            if (!resp.isSuccessful()) {
                throw new IOException(extractError(body, "Session grading failed (" + resp.code() + ")"));
            }
            return Models.AutopsyScorecard.fromJson(new JSONObject(body));
        }
    }

    public static boolean uploadRecordingDirectly(
            File file,
            String uploadUrl,
            String uploadToken,
            String mimeType
    ) {
        if (file == null || !file.exists() || file.length() == 0L || uploadUrl == null || uploadUrl.isEmpty()) {
            return false;
        }

        try {
            MediaType mediaType = MediaType.parse(mimeType != null ? mimeType : "audio/ogg");
            Request.Builder builder = new Request.Builder()
                    .url(uploadUrl)
                    .put(RequestBody.create(file, mediaType))
                    .addHeader("x-upsert", "true");

            if (uploadToken != null && !uploadToken.isEmpty()) {
                builder.addHeader("x-signature", uploadToken);
            }

            try (Response resp = GRADING_CLIENT.newCall(builder.build()).execute()) {
                return resp.isSuccessful();
            }
        } catch (Exception ignored) {
            return false;
        } finally {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
        }
    }

    private static String extractError(String body, String fallback) {
        try {
            JSONObject obj = new JSONObject(body);
            String message = obj.optString("message", "");
            if (!message.isEmpty()) return message;
            String msg = obj.optString("error", "");
            if (!msg.isEmpty()) return msg;
        } catch (Exception ignored) {}
        return fallback;
    }
}
