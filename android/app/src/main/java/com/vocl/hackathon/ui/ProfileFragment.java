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
    private TextView tvProfileStreakBadge;
    private ProgressBar progressDrillsCompleted;
    private TextView tvProfileStatsDetail;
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
        tvProfileStreakBadge = view.findViewById(R.id.tvProfileStreakBadge);
        progressDrillsCompleted = view.findViewById(R.id.progressDrillsCompleted);
        tvProfileStatsDetail = view.findViewById(R.id.tvProfileStatsDetail);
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
        boolean isGuest = AuthSessionStore.isGuest(requireContext());
        tvAvatarInitials.setText(AuthSessionStore.getInitials(requireContext()));
        tvProfileName.setText(AuthSessionStore.getDisplayName(requireContext()));
        tvProfileEmail.setText(isGuest ? "Guest Mode · Sign in to sync" : AuthSessionStore.getEmail(requireContext()));
        tvAuthTypeBadge.setText(isGuest ? "Guest" : "Supabase");
        tvSignOutLabel.setText(isGuest ? "Sign In / Switch Account" : "Sign Out");

        List<LocalHistoryStore.SavedSession> sessions = LocalHistoryStore.loadAll(requireContext());
        int streak = LocalHistoryStore.computeDailyStreak(sessions);
        int uniqueCompleted = LocalHistoryStore.bestScoresByProblem(sessions).size();

        tvProfileStreakBadge.setText(streak + "d streak");
        progressDrillsCompleted.setProgress(Math.min(50, uniqueCompleted));
        String baseStats = sessions.size() + " graded drills · " + uniqueCompleted + "/50 completed";
        tvProfileStatsDetail.setText(baseStats);
        tvProfileBuildMeta.setText("Vocl v" + BuildConfig.VERSION_NAME + " · Pocket Mode");

        executor.execute(() -> {
            Models.QuotaStatus quota = WorkerApiClient.fetchQuota(requireContext().getApplicationContext());
            if (quota == null || !isAdded()) return;
            String quotaLabel;
            if (quota.isUnlimited) {
                quotaLabel = "Unlimited";
            } else {
                int remSec = quota.remainingSeconds != null ? quota.remainingSeconds : 0;
                int remMin = remSec <= 0 ? 0 : (int) Math.ceil(remSec / 60.0);
                quotaLabel = remMin + "m left today";
            }
            requireActivity().runOnUiThread(() -> {
                if (!isAdded()) return;
                tvProfileStatsDetail.setText(baseStats + " · " + quotaLabel);
            });
        });
    }

    private void handleSignOut() {
        String token = AuthSessionStore.getAccessToken(requireContext());
        AuthSessionStore.clear(requireContext());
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
