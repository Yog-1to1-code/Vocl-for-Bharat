package com.vocl.hackathon.data;

import android.content.Context;
import android.content.SharedPreferences;

import com.vocl.hackathon.network.SupabaseAuthClient;

public final class AuthSessionStore {

    private static final String PREFS = "vocl_hackathon_auth";
    private static final String KEY_ACCESS_TOKEN = "access_token";
    private static final String KEY_REFRESH_TOKEN = "refresh_token";
    private static final String KEY_USER_ID = "user_id";
    private static final String KEY_EMAIL = "email";
    private static final String KEY_DISPLAY_NAME = "display_name";

    private AuthSessionStore() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static void saveSession(Context ctx, SupabaseAuthClient.AuthResult result) {
        prefs(ctx).edit()
                .putString(KEY_ACCESS_TOKEN, result.accessToken != null ? result.accessToken : "")
                .putString(KEY_REFRESH_TOKEN, result.refreshToken != null ? result.refreshToken : "")
                .putString(KEY_USER_ID, result.userId != null ? result.userId : "")
                .putString(KEY_EMAIL, result.email != null ? result.email : "")
                .putString(KEY_DISPLAY_NAME, result.displayName != null ? result.displayName : "Vocl Candidate")
                .apply();
    }

    public static boolean hasActiveSession(Context ctx) {
        String token = prefs(ctx).getString(KEY_ACCESS_TOKEN, "");
        return token != null && !token.isEmpty();
    }

    public static String getAccessToken(Context ctx) {
        return prefs(ctx).getString(KEY_ACCESS_TOKEN, "");
    }

    public static String getEmail(Context ctx) {
        return prefs(ctx).getString(KEY_EMAIL, "");
    }

    public static String getDisplayName(Context ctx) {
        String name = prefs(ctx).getString(KEY_DISPLAY_NAME, "");
        return (name != null && !name.isEmpty()) ? name : "Vocl Candidate";
    }

    public static String getInitials(Context ctx) {
        String name = getDisplayName(ctx).trim();
        if (name.isEmpty()) return "VC";
        String[] parts = name.split("\\s+");
        if (parts.length >= 2) {
            return ("" + Character.toUpperCase(parts[0].charAt(0))
                    + Character.toUpperCase(parts[1].charAt(0)));
        }
        return name.substring(0, Math.min(2, name.length())).toUpperCase();
    }

    public static void clear(Context ctx) {
        prefs(ctx).edit().clear().apply();
    }
}
