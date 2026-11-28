package com.vocl.hackathon;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.text.method.HideReturnsTransformationMethod;
import android.text.method.PasswordTransformationMethod;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageButton;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;

import com.vocl.hackathon.data.AuthSessionStore;
import com.vocl.hackathon.network.SupabaseAuthClient;

import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class LoginActivity extends AppCompatActivity {

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private Button btnGoogleSignIn;
    private Button btnEmailSignIn;
    private Button btnEmailSignUp;
    private EditText etEmail;
    private EditText etPassword;
    private ImageButton btnTogglePassword;
    private TextView tvAuthError;
    private TextView tvAuthInfo;
    private TextView btnContinueGuest;
    private boolean isPasswordVisible = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // If this launch is an OAuth deep-link callback, handle it even before auto-skip
        if (handleOAuthCallbackIntent(getIntent())) {
            setContentView(R.layout.activity_login);
            bindViews();
            setLoading(true);
            return;
        }

        if (AuthSessionStore.hasActiveSession(this)) {
            openMain();
            return;
        }

        setContentView(R.layout.activity_login);
        bindViews();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleOAuthCallbackIntent(intent);
    }

    private void bindViews() {
        btnGoogleSignIn = findViewById(R.id.btnGoogleSignIn);
        btnEmailSignIn = findViewById(R.id.btnEmailSignIn);
        btnEmailSignUp = findViewById(R.id.btnEmailSignUp);
        etEmail = findViewById(R.id.etEmail);
        etPassword = findViewById(R.id.etPassword);
        btnTogglePassword = findViewById(R.id.btnTogglePassword);
        tvAuthError = findViewById(R.id.tvAuthError);
        tvAuthInfo = findViewById(R.id.tvAuthInfo);
        btnContinueGuest = findViewById(R.id.btnContinueGuest);

        btnTogglePassword.setOnClickListener(v -> togglePasswordVisibility());
        btnGoogleSignIn.setOnClickListener(v -> startGoogleOAuth());
        btnEmailSignIn.setOnClickListener(v -> submitEmailAuth(false));
        btnEmailSignUp.setOnClickListener(v -> submitEmailAuth(true));
        btnContinueGuest.setOnClickListener(v -> {
            AuthSessionStore.saveGuestSession(this);
            openMain();
        });
    }

    private void togglePasswordVisibility() {
        isPasswordVisible = !isPasswordVisible;
        etPassword.setTransformationMethod(isPasswordVisible
                ? HideReturnsTransformationMethod.getInstance()
                : PasswordTransformationMethod.getInstance());
        btnTogglePassword.setImageResource(isPasswordVisible
                ? R.drawable.ic_eye_off
                : R.drawable.ic_eye);
        if (etPassword.getText() != null) {
            etPassword.setSelection(etPassword.getText().length());
        }
    }

    private void startGoogleOAuth() {
        clearMessages();
        if (!SupabaseAuthClient.isConfigured()) {
            showError("Supabase Auth is not configured in local.properties (SUPABASE_URL / SUPABASE_ANON_KEY). You can Continue as Guest.");
            return;
        }
        try {
            String url = SupabaseAuthClient.buildGoogleOAuthUrl();
            Intent browserIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            browserIntent.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(browserIntent);
        } catch (Exception e) {
            showError("Unable to open browser for Google Sign-In: " + e.getMessage());
        }
    }

    private boolean handleOAuthCallbackIntent(Intent intent) {
        if (intent == null || intent.getData() == null) return false;
        Uri uri = intent.getData();
        if (!"voclhack".equalsIgnoreCase(uri.getScheme())
                || !"auth-callback".equalsIgnoreCase(uri.getHost())) {
            return false;
        }

        Map<String, String> params = new HashMap<>();
        // Supabase implicit flow returns tokens in the URL fragment (#access_token=...&refresh_token=...)
        String fragment = uri.getEncodedFragment();
        if (fragment != null && !fragment.isEmpty()) {
            parseQueryString(fragment, params);
        }
        // Also parse query parameters if present
        String query = uri.getEncodedQuery();
        if (query != null && !query.isEmpty()) {
            parseQueryString(query, params);
        }

        String error = params.get("error_description");
        if (error == null || error.isEmpty()) {
            error = params.get("error");
        }
        if (error != null && !error.isEmpty()) {
            String finalError = error;
            runOnUiThread(() -> {
                setLoading(false);
                showError("Google Sign-In failed: " + finalError);
            });
            return true;
        }

        String accessToken = params.get("access_token");
        String refreshToken = params.get("refresh_token");
        if (accessToken == null || accessToken.isEmpty()) {
            runOnUiThread(() -> {
                setLoading(false);
                showError("Google Sign-In callback did not contain an access token.");
            });
            return true;
        }

        executor.execute(() -> {
            try {
                SupabaseAuthClient.AuthResult result = SupabaseAuthClient.fetchUser(accessToken, refreshToken);
                AuthSessionStore.saveSession(this, result);
                runOnUiThread(this::openMain);
            } catch (Exception e) {
                runOnUiThread(() -> {
                    setLoading(false);
                    showError(e.getMessage() != null ? e.getMessage() : "Unable to load Google profile.");
                });
            }
        });
        return true;
    }

    private void submitEmailAuth(boolean isSignUp) {
        clearMessages();
        String email = etEmail.getText() != null ? etEmail.getText().toString().trim() : "";
        String password = etPassword.getText() != null ? etPassword.getText().toString() : "";

        if (email.isEmpty() || !email.contains("@")) {
            showError("Please enter a valid email address.");
            return;
        }
        if (password.length() < 6) {
            showError("Password must be at least 6 characters.");
            return;
        }
        if (!SupabaseAuthClient.isConfigured()) {
            showError("Supabase Auth is not configured. Use Continue as Guest.");
            return;
        }

        setLoading(true);
        executor.execute(() -> {
            try {
                SupabaseAuthClient.AuthResult result = isSignUp
                        ? SupabaseAuthClient.signUp(email, password)
                        : SupabaseAuthClient.signInWithPassword(email, password);

                if (result.emailConfirmationRequired) {
                    runOnUiThread(() -> {
                        setLoading(false);
                        showInfo("Account created! Check your email to confirm, then tap Sign In.");
                    });
                } else {
                    AuthSessionStore.saveSession(this, result);
                    runOnUiThread(this::openMain);
                }
            } catch (Exception e) {
                runOnUiThread(() -> {
                    setLoading(false);
                    showError(e.getMessage() != null ? e.getMessage() : "Authentication failed.");
                });
            }
        });
    }

    private void openMain() {
        Intent intent = new Intent(this, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        startActivity(intent);
        finish();
    }

    private void setLoading(boolean loading) {
        if (btnGoogleSignIn != null) btnGoogleSignIn.setEnabled(!loading);
        if (btnEmailSignIn != null) btnEmailSignIn.setEnabled(!loading);
        if (btnEmailSignUp != null) btnEmailSignUp.setEnabled(!loading);
        if (btnContinueGuest != null) btnContinueGuest.setEnabled(!loading);
        if (btnEmailSignIn != null) {
            btnEmailSignIn.setText(loading ? "Signing in..." : "Sign In");
        }
    }

    private void clearMessages() {
        if (tvAuthError != null) tvAuthError.setVisibility(View.GONE);
        if (tvAuthInfo != null) tvAuthInfo.setVisibility(View.GONE);
    }

    private void showError(String msg) {
        if (tvAuthError == null) return;
        tvAuthError.setText(msg);
        tvAuthError.setVisibility(View.VISIBLE);
        if (tvAuthInfo != null) tvAuthInfo.setVisibility(View.GONE);
    }

    private void showInfo(String msg) {
        if (tvAuthInfo == null) return;
        tvAuthInfo.setText(msg);
        tvAuthInfo.setVisibility(View.VISIBLE);
        if (tvAuthError != null) tvAuthError.setVisibility(View.GONE);
    }

    private static void parseQueryString(String encoded, Map<String, String> out) {
        String[] pairs = encoded.split("&");
        for (String pair : pairs) {
            int idx = pair.indexOf('=');
            if (idx > 0) {
                String k = Uri.decode(pair.substring(0, idx));
                String v = Uri.decode(pair.substring(idx + 1));
                out.put(k, v);
            }
        }
    }

    @Override
    protected void onDestroy() {
        executor.shutdownNow();
        super.onDestroy();
    }
}
