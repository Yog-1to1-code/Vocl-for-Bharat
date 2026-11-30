package com.vocl.hackathon;

import android.content.Intent;
import android.media.AudioManager;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;

import com.vocl.hackathon.model.Models;
import com.vocl.hackathon.service.PocketModeForegroundService;
import com.vocl.hackathon.ui.VoiceOrbView;

import java.util.Locale;

public class LiveInterviewActivity extends AppCompatActivity
        implements PocketModeForegroundService.SnapshotListener,
        PocketModeForegroundService.AmplitudeListener {

    private TextView tvProblemTitle;
    private TextView tvBriefToggleBadge;
    private TextView tvTimer;
    private TextView tvSubStatus;
    private TextView tvStateCaption;
    private TextView tvLiveCaption;
    private TextView tvLiveError;
    private LinearLayout cardInlineBrief;
    private TextView tvInlinePrompt;
    private TextView tvInlineConstraints;
    private VoiceOrbView voiceOrbView;
    private ImageButton btnPauseResume;
    private ImageButton btnMuteMic;
    private ImageButton btnAskHint;
    private Button btnEndAndGrade;

    private boolean briefExpanded = false;
    private boolean navigatedToScorecard = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_live_interview);
        setVolumeControlStream(AudioManager.STREAM_VOICE_CALL);

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (PocketModeForegroundService.Store.get().state == Models.LiveSessionState.ENDING) {
                    return;
                }
                // Keep PocketModeForegroundService alive in the background and minimize to MainActivity
                finish();
            }
        });

        tvProblemTitle = findViewById(R.id.tvLiveProblemTitle);
        tvBriefToggleBadge = findViewById(R.id.tvBriefToggleBadge);
        tvTimer = findViewById(R.id.tvLiveTimer);
        tvSubStatus = findViewById(R.id.tvLiveSubStatus);
        tvStateCaption = findViewById(R.id.tvLiveStateCaption);
        tvLiveCaption = findViewById(R.id.tvLivePromptQuote);
        tvLiveError = findViewById(R.id.tvLiveError);
        cardInlineBrief = findViewById(R.id.cardInlineBrief);
        tvInlinePrompt = findViewById(R.id.tvInlineBriefPrompt);
        tvInlineConstraints = findViewById(R.id.tvInlineBriefConstraints);
        voiceOrbView = findViewById(R.id.voiceOrbView);
        btnPauseResume = findViewById(R.id.btnPauseResume);
        btnMuteMic = findViewById(R.id.btnMuteMic);
        btnAskHint = findViewById(R.id.btnAskHint);
        btnEndAndGrade = findViewById(R.id.btnEndAndGrade);

        findViewById(R.id.btnMinimizeDrill).setOnClickListener(v -> finish());

        findViewById(R.id.btnToggleBrief).setOnClickListener(v -> {
            briefExpanded = !briefExpanded;
            cardInlineBrief.setVisibility(briefExpanded ? View.VISIBLE : View.GONE);
            tvBriefToggleBadge.setText(briefExpanded ? "BRIEF ▴" : "BRIEF ▾");
        });

        btnPauseResume.setOnClickListener(v ->
                PocketModeForegroundService.sendAction(this, PocketModeForegroundService.ACTION_TOGGLE_PAUSE));

        btnMuteMic.setOnClickListener(v ->
                PocketModeForegroundService.sendAction(this, PocketModeForegroundService.ACTION_TOGGLE_MUTE));

        btnAskHint.setOnClickListener(v ->
                PocketModeForegroundService.sendAction(this, PocketModeForegroundService.ACTION_ASK_HINT));

        btnEndAndGrade.setOnClickListener(v ->
                PocketModeForegroundService.sendAction(this, PocketModeForegroundService.ACTION_END_AND_GRADE));
    }

    @Override
    protected void onStart() {
        super.onStart();
        PocketModeForegroundService.Store.addListener(this);
        PocketModeForegroundService.Store.addAmplitudeListener(this);
    }

    @Override
    protected void onStop() {
        PocketModeForegroundService.Store.removeAmplitudeListener(this);
        PocketModeForegroundService.Store.removeListener(this);
        super.onStop();
    }

    @Override
    public void onAmplitude(float amplitude) {
        if (voiceOrbView != null) {
            voiceOrbView.setAmplitude(amplitude);
        }
    }

    @Override
    public void onSnapshot(Models.PocketSessionSnapshot snap) {
        if (snap.activeProblem != null) {
            tvProblemTitle.setText(snap.activeProblem.title);
            tvInlinePrompt.setText(snap.activeProblem.prompt);
            tvInlineConstraints.setText(String.join(" · ", snap.activeProblem.constraints));
            ((TextView) findViewById(R.id.tvBriefCategory)).setText(snap.activeProblem.category);
            String target = snap.activeProblem.optimalComplexity != null
                    ? snap.activeProblem.optimalComplexity.split("[;(,]")[0].trim() : "";
            ((TextView) findViewById(R.id.tvBriefTarget)).setText(target.isEmpty() ? "Optimal" : target);
            TextView tvDiff = findViewById(R.id.tvBriefDifficulty);
            tvDiff.setText(snap.activeProblem.difficulty);
            int diffColor = "Easy".equalsIgnoreCase(snap.activeProblem.difficulty) ? R.color.vocl_green
                    : "Hard".equalsIgnoreCase(snap.activeProblem.difficulty) ? R.color.vocl_red
                    : R.color.vocl_amber;
            tvDiff.setTextColor(ContextCompat.getColor(this, diffColor));
        }

        int mins = snap.elapsedSec / 60;
        int secs = snap.elapsedSec % 60;
        tvTimer.setText(String.format(Locale.US, "%02d:%02d", mins, secs));

        int accentColor;
        String orbState;
        String caption;
        String subStatus = "IN CONVERSATION";
        switch (snap.state) {
            case LISTENING:
                accentColor = ContextCompat.getColor(this, snap.muted ? R.color.vocl_text_muted : R.color.vocl_green);
                orbState = snap.muted ? "muted" : "listening";
                caption = snap.muted ? "MUTED" : "LISTENING";
                break;
            case SPEAKING:
                accentColor = ContextCompat.getColor(this, R.color.vocl_blue_soft);
                orbState = "speaking";
                caption = "INTERVIEWER SPEAKING";
                break;
            case ANALYZING:
                accentColor = ContextCompat.getColor(this, R.color.vocl_amber);
                orbState = "analyzing";
                caption = "ANALYZING APPROACH";
                break;
            case PAUSED:
                accentColor = ContextCompat.getColor(this, R.color.vocl_amber);
                orbState = "paused";
                caption = "PAUSED";
                subStatus = "SESSION PAUSED";
                break;
            case ENDING:
                accentColor = ContextCompat.getColor(this, R.color.vocl_amber);
                orbState = "analyzing";
                caption = "GRADING YOUR DRILL...";
                subStatus = "BUILDING AUTOPSY";
                break;
            case ERROR:
                accentColor = ContextCompat.getColor(this, R.color.vocl_red);
                orbState = "error";
                caption = "CONNECTION ISSUE";
                subStatus = "RECONNECTING";
                break;
            default:
                accentColor = ContextCompat.getColor(this, R.color.vocl_blue_soft);
                orbState = "connecting";
                caption = "CONNECTING";
                subStatus = "INITIALIZING AUDIO";
                break;
        }

        voiceOrbView.setOrbState(orbState);
        voiceOrbView.setAmplitude(PocketModeForegroundService.Store.getLiveAmplitude());
        tvStateCaption.setTextColor(accentColor);
        tvStateCaption.setText(caption);
        tvSubStatus.setText(subStatus);

        if (snap.liveCaption != null && !snap.liveCaption.isEmpty()) {
            tvLiveCaption.setText(formatCaption(snap.liveCaption));
        }

        boolean paused = snap.state == Models.LiveSessionState.PAUSED;
        btnPauseResume.setImageResource(paused ? R.drawable.ic_play : R.drawable.ic_pause);
        btnMuteMic.setImageResource(snap.muted ? R.drawable.ic_mic_off : R.drawable.ic_mic_white);

        boolean ending = snap.state == Models.LiveSessionState.ENDING;
        btnPauseResume.setEnabled(!ending && snap.state != Models.LiveSessionState.CONNECTING);
        btnMuteMic.setEnabled(!ending && !paused);
        btnAskHint.setEnabled(!ending && !paused && snap.state != Models.LiveSessionState.CONNECTING);
        btnEndAndGrade.setEnabled(!ending);
        btnEndAndGrade.setText(ending ? "Grading..." : "End & grade");

        if (snap.error != null && !snap.error.isEmpty()) {
            tvLiveError.setVisibility(View.VISIBLE);
            tvLiveError.setText(snap.error);
        } else {
            tvLiveError.setVisibility(View.GONE);
        }

        if (snap.state == Models.LiveSessionState.COMPLETED
                && snap.scorecard != null
                && snap.activeProblem != null
                && !navigatedToScorecard) {
            navigatedToScorecard = true;
            try {
                Intent intent = new Intent(this, AutopsyScorecardActivity.class);
                intent.putExtra(AutopsyScorecardActivity.EXTRA_PROBLEM_JSON, snap.activeProblem.toJson().toString());
                intent.putExtra(AutopsyScorecardActivity.EXTRA_SCORECARD_JSON, snap.scorecard.toJson().toString());
                intent.putExtra(AutopsyScorecardActivity.EXTRA_DURATION_SEC, snap.elapsedSec);
                startActivity(intent);
                PocketModeForegroundService.Store.reset();
                finish();
            } catch (Exception ignored) {}
        }
    }

    private static String formatCaption(String text) {
        if (text == null) return "";
        return text
                .replaceAll("\\$\\$([\\s\\S]*?)\\$\\$", "$1")
                .replaceAll("\\$([^$]+)\\$", "$1")
                .replace("$", "")
                .replaceAll("\\\\leq?", "<=")
                .replaceAll("\\\\geq?", ">=")
                .replaceAll("\\\\times", "x")
                .replaceAll("\\\\log", "log")
                .replaceAll("\\\\cdot", "*")
                .replaceAll("\\\\neq", "!=")
                .replaceAll("\\\\approx", "~")
                .replaceAll("`([^`]*)`", "$1")
                .replace("`", "")
                .replaceAll("\\*\\*([^*]+)\\*\\*", "$1")
                .replaceAll("__([^_]+)__", "$1")
                .replaceAll("\\*([^*]+)\\*", "$1")
                .replaceAll("\\s+", " ")
                .trim();
    }
}
