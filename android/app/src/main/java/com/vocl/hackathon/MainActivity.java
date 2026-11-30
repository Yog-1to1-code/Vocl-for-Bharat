package com.vocl.hackathon;

import android.content.Intent;
import android.graphics.Typeface;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.widget.ImageView;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.Fragment;
import androidx.viewpager2.adapter.FragmentStateAdapter;
import androidx.viewpager2.widget.ViewPager2;

import com.vocl.hackathon.data.AuthSessionStore;
import com.vocl.hackathon.data.LocalHistoryStore;
import com.vocl.hackathon.model.Models;
import com.vocl.hackathon.network.WorkerApiClient;
import com.vocl.hackathon.service.PocketModeForegroundService;
import com.vocl.hackathon.ui.DrillsFragment;
import com.vocl.hackathon.ui.GradesFragment;
import com.vocl.hackathon.ui.ProfileFragment;

import java.util.Locale;

public class MainActivity extends AppCompatActivity
        implements PocketModeForegroundService.SnapshotListener {

    private ViewPager2 viewPager;
    private View cardResumeLiveDrill;
    private View dotFloatingGlow;
    private ImageView dotFloatingLive;
    private TextView tvFloatingProblemTitle;
    private TextView tvFloatingTimer;

    private final Handler pulseHandler = new Handler(Looper.getMainLooper());
    private boolean dotPulseDim = false;
    private boolean isFloatingDrillActive = false;

    private final Runnable pulseRunnable = new Runnable() {
        @Override
        public void run() {
            if (!isFloatingDrillActive || dotFloatingLive == null || dotFloatingGlow == null) return;
            dotPulseDim = !dotPulseDim;
            dotFloatingLive.animate()
                    .alpha(dotPulseDim ? 0.45f : 1.0f)
                    .setDuration(500L)
                    .start();
            dotFloatingGlow.animate()
                    .alpha(dotPulseDim ? 0.25f : 1.0f)
                    .setDuration(500L)
                    .start();
            pulseHandler.postDelayed(this, 1000L);
        }
    };

    private ImageView ivTabDrills, ivTabGrades, ivTabProfile;
    private ImageView dotTabDrills, dotTabGrades, dotTabProfile;
    private TextView tvTabDrills, tvTabGrades, tvTabProfile;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (!AuthSessionStore.hasActiveSession(this)) {
            Intent loginIntent = new Intent(this, LoginActivity.class);
            loginIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
            startActivity(loginIntent);
            finish();
            return;
        }

        setContentView(R.layout.activity_main);

        viewPager = findViewById(R.id.viewPager);
        cardResumeLiveDrill = findViewById(R.id.cardResumeLiveDrill);
        dotFloatingGlow = findViewById(R.id.dotFloatingGlow);
        dotFloatingLive = findViewById(R.id.dotFloatingLive);
        tvFloatingProblemTitle = findViewById(R.id.tvFloatingProblemTitle);
        tvFloatingTimer = findViewById(R.id.tvFloatingTimer);

        ivTabDrills = findViewById(R.id.ivTabDrills);
        ivTabGrades = findViewById(R.id.ivTabGrades);
        ivTabProfile = findViewById(R.id.ivTabProfile);
        dotTabDrills = findViewById(R.id.dotTabDrills);
        dotTabGrades = findViewById(R.id.dotTabGrades);
        dotTabProfile = findViewById(R.id.dotTabProfile);
        tvTabDrills = findViewById(R.id.tvTabDrills);
        tvTabGrades = findViewById(R.id.tvTabGrades);
        tvTabProfile = findViewById(R.id.tvTabProfile);

        viewPager.setAdapter(new FragmentStateAdapter(this) {
            @NonNull
            @Override
            public Fragment createFragment(int position) {
                if (position == 1) return new GradesFragment();
                if (position == 2) return new ProfileFragment();
                return new DrillsFragment();
            }

            @Override
            public int getItemCount() {
                return 3;
            }
        });
        viewPager.setOffscreenPageLimit(2);
        viewPager.registerOnPageChangeCallback(new ViewPager2.OnPageChangeCallback() {
            @Override
            public void onPageSelected(int position) {
                updateTabHighlight(position);
            }
        });

        findViewById(R.id.tabDrills).setOnClickListener(v -> viewPager.setCurrentItem(0, true));
        findViewById(R.id.tabGrades).setOnClickListener(v -> viewPager.setCurrentItem(1, true));
        findViewById(R.id.tabProfile).setOnClickListener(v -> viewPager.setCurrentItem(2, true));

        cardResumeLiveDrill.setOnClickListener(v -> {
            Intent resumeIntent = new Intent(this, LiveInterviewActivity.class);
            resumeIntent.addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            startActivity(resumeIntent);
        });

        updateTabHighlight(0);

        java.util.concurrent.Executors.newSingleThreadExecutor().execute(() -> {
            java.util.List<LocalHistoryStore.SavedSession> cloud =
                    WorkerApiClient.fetchUserSessions(getApplicationContext());
            if (!cloud.isEmpty()) {
                LocalHistoryStore.mergeCloudSessions(getApplicationContext(), cloud);
            }
        });
    }

    @Override
    protected void onStart() {
        super.onStart();
        PocketModeForegroundService.Store.addListener(this);
    }

    @Override
    protected void onStop() {
        pulseHandler.removeCallbacks(pulseRunnable);
        PocketModeForegroundService.Store.removeListener(this);
        super.onStop();
    }

    @Override
    public void onSnapshot(Models.PocketSessionSnapshot snap) {
        if (cardResumeLiveDrill == null) return;
        boolean active = snap.activeProblem != null
                && (snap.state == Models.LiveSessionState.CONNECTING
                || snap.state == Models.LiveSessionState.LISTENING
                || snap.state == Models.LiveSessionState.SPEAKING
                || snap.state == Models.LiveSessionState.ANALYZING
                || snap.state == Models.LiveSessionState.PAUSED);

        if (active) {
            cardResumeLiveDrill.setVisibility(View.VISIBLE);
            tvFloatingProblemTitle.setText(snap.activeProblem.title);
            int mins = snap.elapsedSec / 60;
            int secs = snap.elapsedSec % 60;
            tvFloatingTimer.setText(String.format(Locale.US, "%02d:%02d", mins, secs));
            if (!isFloatingDrillActive) {
                isFloatingDrillActive = true;
                pulseHandler.removeCallbacks(pulseRunnable);
                pulseHandler.post(pulseRunnable);
            }
        } else {
            isFloatingDrillActive = false;
            pulseHandler.removeCallbacks(pulseRunnable);
            cardResumeLiveDrill.setVisibility(View.GONE);
        }
    }

    public void switchToTab(int index) {
        if (viewPager != null && index >= 0 && index < 3) {
            viewPager.setCurrentItem(index, true);
        }
    }

    private void updateTabHighlight(int activeIndex) {
        int white = ContextCompat.getColor(this, R.color.vocl_text_primary);
        int muted = ContextCompat.getColor(this, R.color.vocl_text_muted);

        setTabState(ivTabDrills, dotTabDrills, tvTabDrills, activeIndex == 0, white, muted);
        setTabState(ivTabGrades, dotTabGrades, tvTabGrades, activeIndex == 1, white, muted);
        setTabState(ivTabProfile, dotTabProfile, tvTabProfile, activeIndex == 2, white, muted);
    }

    private static void setTabState(
            ImageView icon,
            ImageView dot,
            TextView label,
            boolean active,
            int activeColor,
            int inactiveColor
    ) {
        icon.setColorFilter(active ? activeColor : inactiveColor);
        dot.setVisibility(active ? View.VISIBLE : View.INVISIBLE);
        label.setTextColor(active ? activeColor : inactiveColor);
        label.setTypeface(null, active ? Typeface.BOLD : Typeface.NORMAL);
    }
}
