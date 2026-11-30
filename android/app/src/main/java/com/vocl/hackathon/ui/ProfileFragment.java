package com.vocl.hackathon.ui;

import android.content.Intent;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ProgressBar;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.Fragment;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;

import com.vocl.hackathon.BuildConfig;
import com.vocl.hackathon.LoginActivity;
import com.vocl.hackathon.R;
import com.vocl.hackathon.data.AuthSessionStore;
import com.vocl.hackathon.data.LocalHistoryStore;
import com.vocl.hackathon.model.Models;
import com.vocl.hackathon.network.SupabaseAuthClient;
import com.vocl.hackathon.network.WorkerApiClient;

import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class ProfileFragment extends Fragment {

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private SwipeRefreshLayout swipeRefresh;
    private TextView tvAvatarInitials;
    private TextView tvProfileName;
    private TextView tvProfileEmail;
    private TextView tvQuotaRemaining;
    private ProgressBar progressQuota;
    private TextView tvQuotaDetail;
    private TextView tvAuthTypeBadge;
    private TextView tvSignOutLabel;
    private TextView tvProfileBuildMeta;

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_profile, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);

        swipeRefresh = view.findViewById(R.id.swipeRefreshProfile);
        tvAvatarInitials = view.findViewById(R.id.tvAvatarInitials);
        tvProfileName = view.findViewById(R.id.tvProfileName);
        tvProfileEmail = view.findViewById(R.id.tvProfileEmail);
        tvQuotaRemaining = view.findViewById(R.id.tvQuotaRemaining);
        progressQuota = view.findViewById(R.id.progressQuota);
        tvQuotaDetail = view.findViewById(R.id.tvQuotaDetail);
        tvAuthTypeBadge = view.findViewById(R.id.tvAuthTypeBadge);
        tvSignOutLabel = view.findViewById(R.id.tvSignOutLabel);
        tvProfileBuildMeta = view.findViewById(R.id.tvProfileBuildMeta);

        view.findViewById(R.id.btnSignOut).setOnClickListener(v -> handleSignOut());

        swipeRefresh.setColorSchemeColors(ContextCompat.getColor(requireContext(), R.color.vocl_green));
        swipeRefresh.setProgressBackgroundColorSchemeColor(ContextCompat.getColor(requireContext(), R.color.vocl_surface));
        swipeRefresh.setOnRefreshListener(() -> {
            render();
            swipeRefresh.setRefreshing(false);
        });

        render();
    }

    @Override
    public void onResume() {
        super.onResume();
        render();
    }

    private void render() {
        if (!isAdded()) return;
        tvAvatarInitials.setText(AuthSessionStore.getInitials(requireContext()));
        tvProfileName.setText(AuthSessionStore.getDisplayName(requireContext()));
        tvProfileEmail.setText(AuthSessionStore.getEmail(requireContext()));
        tvAuthTypeBadge.setText("Supabase");
        tvSignOutLabel.setText("Sign Out");

        tvProfileBuildMeta.setText("Vocl v" + BuildConfig.VERSION_NAME + " · Pocket Mode");

        List<LocalHistoryStore.SavedSession> sessions = LocalHistoryStore.loadAll(requireContext());
        int uniqueCompleted = LocalHistoryStore.bestScoresByProblem(sessions).size();
        final String[] drillsNoteRef = new String[]{
                sessions.size() + " graded drills · " + uniqueCompleted + " unique"
        };

        final boolean isJudgeAccount = "judges@vocl.live".equalsIgnoreCase(
                AuthSessionStore.getEmail(requireContext()).trim()
        );
        progressQuota.setMax(100);
        executor.execute(() -> {
            List<LocalHistoryStore.SavedSession> cloud =
                    WorkerApiClient.fetchUserSessions(requireContext().getApplicationContext());
            if (!cloud.isEmpty() && isAdded()) {
                List<LocalHistoryStore.SavedSession> merged =
                        LocalHistoryStore.mergeCloudSessions(requireContext().getApplicationContext(), cloud);
                int mergedUnique = LocalHistoryStore.bestScoresByProblem(merged).size();
                drillsNoteRef[0] = merged.size() + " graded drills · " + mergedUnique + " unique";
            }
            Models.QuotaStatus quota = WorkerApiClient.fetchQuota(requireContext().getApplicationContext());
            if (quota == null || !isAdded()) return;
            final String remaining;
            final String detail;
            final int percent;
            if (quota.isUnlimited) {
                remaining = isJudgeAccount ? "Unlimited for judges" : "Unlimited";
                detail = (isJudgeAccount
                        ? "Unlimited daily access for judges · "
                        : "Unlimited daily access · ") + drillsNoteRef[0];
                percent = 100;
            } else {
                int limit = Math.max(1, quota.dailyLimitSeconds);
                int remSec = quota.remainingSeconds != null ? quota.remainingSeconds : 0;
                int remMin = remSec <= 0 ? 0 : (int) Math.ceil(remSec / 60.0);
                remaining = remMin + " min remaining today";
                detail = remMin + "m left of " + (limit / 60) + "m · " + drillsNoteRef[0];
                percent = Math.max(0, Math.min(100, Math.round(remSec * 100f / limit)));
            }
            requireActivity().runOnUiThread(() -> {
                if (!isAdded()) return;
                tvQuotaRemaining.setText(remaining);
                tvQuotaDetail.setText(detail);
                progressQuota.setProgress(percent);
            });
        });
    }

    private void handleSignOut() {
        String token = AuthSessionStore.getAccessToken(requireContext());
        AuthSessionStore.clear(requireContext());
        LocalHistoryStore.clear(requireContext());
        if (token != null && !token.isEmpty()) {
            executor.execute(() -> SupabaseAuthClient.signOutBestEffort(token));
        }
        Intent intent = new Intent(requireContext(), LoginActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        startActivity(intent);
        requireActivity().finish();
    }

    @Override
    public void onDestroy() {
        executor.shutdownNow();
        super.onDestroy();
    }
}
