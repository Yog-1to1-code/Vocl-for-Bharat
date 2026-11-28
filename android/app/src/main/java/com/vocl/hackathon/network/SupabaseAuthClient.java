package com.vocl.hackathon.network;

import android.net.Uri;

import com.vocl.hackathon.BuildConfig;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.concurrent.TimeUnit;

import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

/**
 * Pure Java Supabase GoTrue Auth client using OkHttp (zero Kotlin / zero heavy SDKs).
 * Supports Email+Password Sign Up / Sign In, Google OAuth deep-link URL construction,
 * user profile hydration (GET /auth/v1/user), and Sign Out.
 */
public final class SupabaseAuthClient {

    public static final String OAUTH_REDIRECT_URI = "voclhack://auth-callback";
    private static final MediaType JSON_MEDIA = MediaType.parse("application/json; charset=utf-8");

    private static final OkHttpClient HTTP = new OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .build();

    public static final class AuthResult {
        public final String accessToken;
        public final String refreshToken;
        public final String userId;
        public final String email;
        public final String displayName;
        public final boolean emailConfirmationRequired;

        public AuthResult(
                String accessToken,
                String refreshToken,
                String userId,
                String email,
                String displayName,
                boolean emailConfirmationRequired
        ) {
            this.accessToken = accessToken;
            this.refreshToken = refreshToken;
            this.userId = userId;
            this.email = email;
            this.displayName = displayName;
            this.emailConfirmationRequired = emailConfirmationRequired;
        }
    }

    private SupabaseAuthClient() {}

    public static boolean isConfigured() {
        return !supabaseUrl().isEmpty() && !anonKey().isEmpty();
    }

    public static String supabaseUrl() {
        String raw = BuildConfig.SUPABASE_URL != null ? BuildConfig.SUPABASE_URL.trim() : "";
        while (raw.endsWith("/")) {
            raw = raw.substring(0, raw.length() - 1);
        }
        return raw;
    }

    private static String anonKey() {
        return BuildConfig.SUPABASE_ANON_KEY != null ? BuildConfig.SUPABASE_ANON_KEY.trim() : "";
    }

    public static String buildGoogleOAuthUrl() {
        return supabaseUrl()
                + "/auth/v1/authorize?provider=google&redirect_to="
                + Uri.encode(OAUTH_REDIRECT_URI);
    }

    public static AuthResult signUp(String email, String password) throws IOException, JSONException {
        ensureConfigured();
        JSONObject payload = new JSONObject();
        payload.put("email", email.trim());
        payload.put("password", password);

        Request req = new Request.Builder()
                .url(supabaseUrl() + "/auth/v1/signup")
                .addHeader("apikey", anonKey())
                .addHeader("Content-Type", "application/json")
                .post(RequestBody.create(payload.toString(), JSON_MEDIA))
                .build();

        try (Response resp = HTTP.newCall(req).execute()) {
            String body = resp.body() != null ? resp.body().string() : "";
            if (!resp.isSuccessful()) {
                throw new IOException(extractAuthError(body, "Sign up failed (" + resp.code() + ")"));
            }
            JSONObject obj = new JSONObject(body);
            String accessToken = obj.optString("access_token", "");
            String refreshToken = obj.optString("refresh_token", "");
            JSONObject user = obj.optJSONObject("user");
            if (user == null && obj.has("id")) {
                user = obj;
            }
            String userId = user != null ? user.optString("id", "") : "";
            String userEmail = user != null ? user.optString("email", email.trim()) : email.trim();
            String displayName = extractDisplayName(user, userEmail);
            boolean needsConfirm = accessToken.isEmpty();
            return new AuthResult(accessToken, refreshToken, userId, userEmail, displayName, needsConfirm);
        }
    }

    public static AuthResult signInWithPassword(String email, String password) throws IOException, JSONException {
        ensureConfigured();
        JSONObject payload = new JSONObject();
        payload.put("email", email.trim());
        payload.put("password", password);

        Request req = new Request.Builder()
                .url(supabaseUrl() + "/auth/v1/token?grant_type=password")
                .addHeader("apikey", anonKey())
                .addHeader("Content-Type", "application/json")
                .post(RequestBody.create(payload.toString(), JSON_MEDIA))
                .build();

        try (Response resp = HTTP.newCall(req).execute()) {
            String body = resp.body() != null ? resp.body().string() : "";
            if (!resp.isSuccessful()) {
                throw new IOException(extractAuthError(body, "Sign in failed (" + resp.code() + ")"));
            }
            JSONObject obj = new JSONObject(body);
            String accessToken = obj.optString("access_token", "");
            String refreshToken = obj.optString("refresh_token", "");
            if (accessToken.isEmpty()) {
                throw new IOException("Supabase did not return an access token.");
            }
            JSONObject user = obj.optJSONObject("user");
            String userId = user != null ? user.optString("id", "") : "";
            String userEmail = user != null ? user.optString("email", email.trim()) : email.trim();
            String displayName = extractDisplayName(user, userEmail);
            return new AuthResult(accessToken, refreshToken, userId, userEmail, displayName, false);
        }
    }

    public static AuthResult fetchUser(String accessToken, String refreshToken) throws IOException, JSONException {
        ensureConfigured();
        Request req = new Request.Builder()
                .url(supabaseUrl() + "/auth/v1/user")
                .addHeader("apikey", anonKey())
                .addHeader("Authorization", "Bearer " + accessToken)
                .get()
                .build();

        try (Response resp = HTTP.newCall(req).execute()) {
            String body = resp.body() != null ? resp.body().string() : "";
            if (!resp.isSuccessful()) {
                throw new IOException(extractAuthError(body, "Failed to load user profile (" + resp.code() + ")"));
            }
            JSONObject user = new JSONObject(body);
            String userId = user.optString("id", "");
            String email = user.optString("email", "");
            String displayName = extractDisplayName(user, email);
            return new AuthResult(accessToken, refreshToken != null ? refreshToken : "", userId, email, displayName, false);
        }
    }

    public static void signOutBestEffort(String accessToken) {
        if (!isConfigured() || accessToken == null || accessToken.isEmpty()) return;
        try {
            Request req = new Request.Builder()
                    .url(supabaseUrl() + "/auth/v1/logout")
                    .addHeader("apikey", anonKey())
                    .addHeader("Authorization", "Bearer " + accessToken)
                    .post(RequestBody.create("", JSON_MEDIA))
                    .build();
            try (Response ignored = HTTP.newCall(req).execute()) {
                // Best effort
            }
        } catch (Exception ignored) {}
    }

    private static void ensureConfigured() throws IOException {
        if (!isConfigured()) {
            throw new IOException("Supabase Auth is not configured in BuildConfig (SUPABASE_URL / SUPABASE_ANON_KEY).");
        }
    }

    private static String extractDisplayName(JSONObject user, String email) {
        if (user != null) {
            JSONObject meta = user.optJSONObject("user_metadata");
            if (meta != null) {
                String full = meta.optString("full_name", "").trim();
                if (!full.isEmpty()) return full;
                String name = meta.optString("name", "").trim();
                if (!name.isEmpty()) return name;
            }
        }
        if (email != null && email.contains("@")) {
            String local = email.substring(0, email.indexOf('@'));
            if (!local.isEmpty()) {
                return Character.toUpperCase(local.charAt(0)) + local.substring(1);
            }
        }
        return "Vocl Candidate";
    }

    private static String extractAuthError(String body, String fallback) {
        try {
            JSONObject obj = new JSONObject(body);
            String msg = obj.optString("error_description", "");
            if (!msg.isEmpty()) return msg;
            msg = obj.optString("msg", "");
            if (!msg.isEmpty()) return msg;
            msg = obj.optString("message", "");
            if (!msg.isEmpty()) return msg;
            msg = obj.optString("error", "");
            if (!msg.isEmpty()) return msg;
        } catch (Exception ignored) {}
        return fallback;
    }
}
