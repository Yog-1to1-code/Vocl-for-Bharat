package com.vocl.hackathon.ui;

import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.Fragment;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;

import com.vocl.hackathon.AutopsyScorecardActivity;
import com.vocl.hackathon.R;
import com.vocl.hackathon.data.LocalHistoryStore;
import com.vocl.hackathon.model.Models;
import com.vocl.hackathon.network.WorkerApiClient;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class GradesFragment extends Fragment {

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private SwipeRefreshLayout swipeRefresh;
    private TextView tvGradesStreak;
    private View cardGradesEmpty;
    private View layoutGradesContent;
    private TextView tvAvgScore;
    private TextView tvTrendDelta;
    private MiniBarChartView miniBarChart;
    private TextView tvAutopsyDate;
    private TextView tvAutopsyScore;
    private TextView tvAutopsyProblemTitle;
    private TextView tvAutopsyMeta;
    private TextView tvYourComplexity;
    private TextView tvOptimalComplexity;
    private View layoutMissedEdges;
    private LinearLayout containerEdgeChips;
    private ProgressBar barCorrectness, barComplexity, barEdgeCases, barCommunication;
    private TextView tvValCorrectness, tvValComplexity, tvValEdgeCases, tvValCommunication;
    private ProgressBar barAvgCorrectness, barAvgComplexity, barAvgEdgeCases, barAvgCommunication;
    private TextView tvAvgValCorrectness, tvAvgValComplexity, tvAvgValEdgeCases, tvAvgValCommunication;
    private TextView tvAllTimeCount;
    private TextView tvNextTimeFeedback;
    private SessionHistoryAdapter historyAdapter;

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_grades, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);

        swipeRefresh = view.findViewById(R.id.swipeRefreshGrades);
        tvGradesStreak = view.findViewById(R.id.tvGradesStreak);
        cardGradesEmpty = view.findViewById(R.id.cardGradesEmpty);
        layoutGradesContent = view.findViewById(R.id.layoutGradesContent);
        tvAvgScore = view.findViewById(R.id.tvAvgScore);
        tvTrendDelta = view.findViewById(R.id.tvTrendDelta);
        miniBarChart = view.findViewById(R.id.miniBarChart);
        tvAutopsyDate = view.findViewById(R.id.tvAutopsyDate);
        tvAutopsyScore = view.findViewById(R.id.tvAutopsyScore);
        tvAutopsyProblemTitle = view.findViewById(R.id.tvAutopsyProblemTitle);
        tvAutopsyMeta = view.findViewById(R.id.tvAutopsyMeta);
        tvYourComplexity = view.findViewById(R.id.tvYourComplexity);
        tvOptimalComplexity = view.findViewById(R.id.tvOptimalComplexity);
        layoutMissedEdges = view.findViewById(R.id.layoutMissedEdges);
        containerEdgeChips = view.findViewById(R.id.containerEdgeChips);
        barCorrectness = view.findViewById(R.id.barCorrectness);
        barComplexity = view.findViewById(R.id.barComplexity);
        barEdgeCases = view.findViewById(R.id.barEdgeCases);
        barCommunication = view.findViewById(R.id.barCommunication);
        tvValCorrectness = view.findViewById(R.id.tvValCorrectness);
        tvValComplexity = view.findViewById(R.id.tvValComplexity);
        tvValEdgeCases = view.findViewById(R.id.tvValEdgeCases);
        tvValCommunication = view.findViewById(R.id.tvValCommunication);
        barAvgCorrectness = view.findViewById(R.id.barAvgCorrectness);
        barAvgComplexity = view.findViewById(R.id.barAvgComplexity);
        barAvgEdgeCases = view.findViewById(R.id.barAvgEdgeCases);
        barAvgCommunication = view.findViewById(R.id.barAvgCommunication);
        tvAvgValCorrectness = view.findViewById(R.id.tvAvgValCorrectness);
        tvAvgValComplexity = view.findViewById(R.id.tvAvgValComplexity);
        tvAvgValEdgeCases = view.findViewById(R.id.tvAvgValEdgeCases);
        tvAvgValCommunication = view.findViewById(R.id.tvAvgValCommunication);
        tvAllTimeCount = view.findViewById(R.id.tvAllTimeCount);
        tvNextTimeFeedback = view.findViewById(R.id.tvNextTimeFeedback);

        RecyclerView rvHistory = view.findViewById(R.id.rvSessionHistory);
        historyAdapter = new SessionHistoryAdapter(this::openScorecard);
        rvHistory.setLayoutManager(new LinearLayoutManager(requireContext()));
        rvHistory.setAdapter(historyAdapter);

        swipeRefresh.setColorSchemeColors(ContextCompat.getColor(requireContext(), R.color.vocl_green));
        swipeRefresh.setProgressBackgroundColorSchemeColor(ContextCompat.getColor(requireContext(), R.color.vocl_surface));
        swipeRefresh.setOnRefreshListener(() -> {
            syncCloudSessions();
            swipeRefresh.setRefreshing(false);
        });

        render();
        syncCloudSessions();
    }

    @Override
    public void onResume() {
        super.onResume();
        render();
    }

    private void syncCloudSessions() {
        if (!isAdded()) return;
        executor.execute(() -> {
            List<LocalHistoryStore.SavedSession> cloud =
                    WorkerApiClient.fetchUserSessions(requireContext().getApplicationContext());
            if (!cloud.isEmpty() && isAdded()) {
                LocalHistoryStore.mergeCloudSessions(requireContext().getApplicationContext(), cloud);
                requireActivity().runOnUiThread(this::render);
            }
        });
    }

    @Override
    public void onDestroy() {
        executor.shutdownNow();
        super.onDestroy();
    }

    private void render() {
        if (!isAdded()) return;
        List<LocalHistoryStore.SavedSession> sessions = LocalHistoryStore.loadAll(requireContext());
        int streak = LocalHistoryStore.computeDailyStreak(sessions);
        tvGradesStreak.setText(streak + "d streak");

        if (sessions.isEmpty()) {
            cardGradesEmpty.setVisibility(View.VISIBLE);
            layoutGradesContent.setVisibility(View.GONE);
            return;
        }

        cardGradesEmpty.setVisibility(View.GONE);
        layoutGradesContent.setVisibility(View.VISIBLE);

        // Compute last 5 average & bar chart (scaled to 0..100)
        int window = Math.min(5, sessions.size());
        double sum = 0;
        List<Integer> chartScores = new ArrayList<>();
        for (int i = window - 1; i >= 0; i--) {
            double sc = sessions.get(i).scorecard.overallScore;
            sum += sc;
            chartScores.add((int) Math.round(sc * 10.0));
        }
        double avg = sum / window;
        tvAvgScore.setText(String.format(Locale.US, "%.1f", avg));
        tvAvgScore.setTextColor(Models.scoreColor(avg));
        miniBarChart.setScores(chartScores);

        if (window >= 2) {
            double latestScore = sessions.get(0).scorecard.overallScore;
            double prevScore = sessions.get(1).scorecard.overallScore;
            double delta = latestScore - prevScore;
            if (delta > 0.05) {
                tvTrendDelta.setText(String.format(Locale.US, "↑ %.1f", delta));
                tvTrendDelta.setTextColor(ContextCompat.getColor(requireContext(), R.color.vocl_green));
            } else if (delta < -0.05) {
                tvTrendDelta.setText(String.format(Locale.US, "↓ %.1f", Math.abs(delta)));
                tvTrendDelta.setTextColor(ContextCompat.getColor(requireContext(), R.color.vocl_amber));
            } else {
                tvTrendDelta.setText("Steady");
                tvTrendDelta.setTextColor(ContextCompat.getColor(requireContext(), R.color.vocl_text_muted));
            }
        } else {
            tvTrendDelta.setText("1st drill");
            tvTrendDelta.setTextColor(ContextCompat.getColor(requireContext(), R.color.vocl_text_muted));
        }

        // Latest autopsy
        LocalHistoryStore.SavedSession latest = sessions.get(0);
        tvAutopsyDate.setText(formatRelativeDate(latest.completedAtMs));
        tvAutopsyScore.setText(formatScore(latest.scorecard.overallScore));
        tvAutopsyScore.setTextColor(Models.scoreColor(latest.scorecard.overallScore));
        tvAutopsyProblemTitle.setText(latest.problem.title);
        int mins = Math.max(1, (int) Math.round(latest.durationSec / 60.0));
        tvAutopsyMeta.setText(mins + " min · " + latest.problem.category);

        tvYourComplexity.setText(latest.scorecard.userComplexity);
        tvYourComplexity.setTextColor(latest.scorecard.isOptimal
                ? Color.parseColor("#30D158")
                : (latest.scorecard.overallScore < 4.0
                    ? Color.parseColor("#FF4245")
                    : Color.parseColor("#FF9230")));
        tvOptimalComplexity.setText(
                latest.scorecard.optimalComplexity.isEmpty()
                        ? latest.problem.optimalComplexity
                        : latest.scorecard.optimalComplexity
        );
        tvOptimalComplexity.setTextColor(Color.parseColor("#30D158"));

        containerEdgeChips.removeAllViews();
        if (latest.scorecard.missedEdgeCases != null && !latest.scorecard.missedEdgeCases.isEmpty()) {
            layoutMissedEdges.setVisibility(View.VISIBLE);
            for (String edge : latest.scorecard.missedEdgeCases) {
                TextView chip = new TextView(requireContext());
                chip.setText("• " + edge);
                chip.setTextColor(ContextCompat.getColor(requireContext(), R.color.vocl_text_secondary));
                chip.setTextSize(13f);
                chip.setPadding(0, 4, 0, 4);
                containerEdgeChips.addView(chip);
            }
        } else {
            layoutMissedEdges.setVisibility(View.GONE);
        }

        String feedback = latest.scorecard.communicationFeedback;
        if (feedback == null || feedback.isEmpty()) {
            feedback = latest.scorecard.summary;
        }
        tvNextTimeFeedback.setText(feedback);

        // Latest breakdown: bind exact 4-axis rubric scores from latest.scorecard (matches Autopsy 1:1)
        bindMetricBar(barCorrectness, tvValCorrectness, latest.scorecard.correctnessScore);
        bindMetricBar(barComplexity, tvValComplexity, latest.scorecard.complexityScore);
        bindMetricBar(barEdgeCases, tvValEdgeCases, latest.scorecard.edgeCasesScore);
        bindMetricBar(barCommunication, tvValCommunication, latest.scorecard.communicationScore);

        // All-time average card across all sessions
        double sumCorrectness = 0, sumComplexity = 0, sumEdgeCases = 0, sumCommunication = 0;
        int validCount = 0;
        for (LocalHistoryStore.SavedSession s : sessions) {
            if (s.scorecard == null) continue;
            sumCorrectness += s.scorecard.correctnessScore;
            sumComplexity += s.scorecard.complexityScore;
            sumEdgeCases += s.scorecard.edgeCasesScore;
            sumCommunication += s.scorecard.communicationScore;
            validCount++;
        }
        if (tvAllTimeCount != null) {
            tvAllTimeCount.setText(validCount + (validCount == 1 ? " session" : " sessions"));
        }
        double denom = Math.max(1, validCount);
        bindMetricBar(barAvgCorrectness, tvAvgValCorrectness, sumCorrectness / denom);
        bindMetricBar(barAvgComplexity, tvAvgValComplexity, sumComplexity / denom);
        bindMetricBar(barAvgEdgeCases, tvAvgValEdgeCases, sumEdgeCases / denom);
        bindMetricBar(barAvgCommunication, tvAvgValCommunication, sumCommunication / denom);

        historyAdapter.submitList(sessions);
    }

    private void bindMetricBar(ProgressBar bar, TextView label, double score) {
        if (bar == null || label == null) return;
        int pct = Math.max(0, Math.min(100, (int) Math.round(score * 10.0)));
        int color = Models.scoreColor(score);
        bar.setProgress(pct);
        bar.setProgressTintList(ColorStateList.valueOf(color));
        label.setText(String.format(Locale.US, "%.1f/10", score));
        label.setTextColor(color);
    }

    private void openScorecard(LocalHistoryStore.SavedSession record) {
        try {
            Intent intent = new Intent(requireContext(), AutopsyScorecardActivity.class);
            intent.putExtra(AutopsyScorecardActivity.EXTRA_PROBLEM_JSON, record.problem.toJson().toString());
            intent.putExtra(AutopsyScorecardActivity.EXTRA_SCORECARD_JSON, record.scorecard.toJson().toString());
            intent.putExtra(AutopsyScorecardActivity.EXTRA_DURATION_SEC, record.durationSec);
            startActivity(intent);
        } catch (Exception ignored) {}
    }

    private static String formatScore(double score) {
        return (score % 1.0 == 0.0)
                ? String.format(Locale.US, "%d/10", (int) score)
                : String.format(Locale.US, "%.1f/10", score);
    }

    private static String formatRelativeDate(long ms) {
        return new SimpleDateFormat("MMM d", Locale.US).format(new Date(ms));
    }
}
