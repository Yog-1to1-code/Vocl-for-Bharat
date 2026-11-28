package com.vocl.hackathon;

import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;

import com.vocl.hackathon.model.Models;
import com.vocl.hackathon.service.PocketModeForegroundService;
import com.vocl.hackathon.ui.VoiceOrbView;

import java.util.Locale;

public class LiveInterviewActivity extends AppCompatActivity
        implements PocketModeForegroundService.SnapshotListener {

    private TextView tvProblemTitle;
    private TextView tvBriefToggleBadge;
    private TextView tvTimer;
    private TextView tvStateCaption;
    private TextView tvLiveCaption;
    private TextView tvLiveError;
    private LinearLayout cardInlineBrief;
    private TextView tvInlinePrompt;
    private TextView tvInlineConstraints;
    private VoiceOrbView voiceOrbView;
    private ImageButton btnMuteMic;
    private ImageButton btnAskHint;
    private Button btnEndAndGrade;

    private boolean briefExpanded = false;
    private boolean navigatedToScorecard = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_live_interview);

        tvProblemTitle = findViewById(R.id.tvLiveProblemTitle);
        tvBriefToggleBadge = findViewById(R.id.tvBriefToggleBadge);
        tvTimer = findViewById(R.id.tvLiveTimer);
        tvStateCaption = findViewById(R.id.tvLiveStateCaption);
        tvLiveCaption = findViewById(R.id.tvLivePromptQuote);
        tvLiveError = findViewById(R.id.tvLiveError);
        cardInlineBrief = findViewById(R.id.cardInlineBrief);
        tvInlinePrompt = findViewById(R.id.tvInlineBriefPrompt);
        tvInlineConstraints = findViewById(R.id.tvInlineBriefConstraints);
        voiceOrbView = findViewById(R.id.voiceOrbView);
        btnMuteMic = findViewById(R.id.btnMuteMic);
        btnAskHint = findViewById(R.id.btnAskHint);
        btnEndAndGrade = findViewById(R.id.btnEndAndGrade);

        findViewById(R.id.btnToggleBrief).setOnClickListener(v -> {
            briefExpanded = !briefExpanded;
            cardInlineBrief.setVisibility(briefExpanded ? View.VISIBLE : View.GONE);
            tvBriefToggleBadge.setText(briefExpanded ? "BRIEF ▴" : "BRIEF ▾");
        });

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
    }

    @Override
    protected void onStop() {
        PocketModeForegroundService.Store.removeListener(this);
        super.onStop();
    }

    @Override
    public void onSnapshot(Models.PocketSessionSnapshot snap) {
        if (snap.activeProblem != null) {
            tvProblemTitle.setText(snap.activeProblem.title);
            tvInlinePrompt.setText(snap.activeProblem.prompt);
            tvInlineConstraints.setText(String.join(" · ", snap.activeProblem.constraints));
        }

        int mins = snap.elapsedSec / 60;
        int secs = snap.elapsedSec % 60;
        tvTimer.setText(String.format(Locale.US, "%02d:%02d", mins, secs));

        int accentColor;
        String caption;
        switch (snap.state) {
            case LISTENING:
                accentColor = ContextCompat.getColor(this, R.color.vocl_blue);
                caption = snap.muted ? "MUTED" : "LISTENING";
                break;
            case SPEAKING:
                accentColor = ContextCompat.getColor(this, R.color.vocl_green);
                caption = "AI SPEAKING";
                break;
            case ANALYZING:
                accentColor = ContextCompat.getColor(this, R.color.vocl_amber);
                caption = "ANALYZING APPROACH";
                break;
            case ENDING:
                accentColor = ContextCompat.getColor(this, R.color.vocl_amber);
                caption = "GRADING AUTOPSY...";
                break;
            case ERROR:
                accentColor = ContextCompat.getColor(this, R.color.vocl_red);
                caption = "CONNECTION ISSUE";
                break;
            default:
                accentColor = ContextCompat.getColor(this, R.color.vocl_blue_soft);
                caption = "CONNECTING";
                break;
        }

        voiceOrbView.setAccentColor(accentColor);
        voiceOrbView.setAmplitude(snap.amplitude);
        tvStateCaption.setTextColor(accentColor);
        tvStateCaption.setText(caption);

        if (snap.liveCaption != null && !snap.liveCaption.isEmpty()) {
            tvLiveCaption.setText(formatCaption(snap.liveCaption));
        }

        btnMuteMic.setImageResource(snap.muted ? R.drawable.ic_mic_off : R.drawable.ic_mic_white);

        boolean ending = snap.state == Models.LiveSessionState.ENDING;
        btnMuteMic.setEnabled(!ending);
        btnAskHint.setEnabled(!ending && snap.state != Models.LiveSessionState.CONNECTING);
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
