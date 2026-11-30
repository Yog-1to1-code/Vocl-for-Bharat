package com.vocl.hackathon;

import android.content.Intent;
import android.content.res.ColorStateList;
import android.os.Bundle;
import android.widget.ProgressBar;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;

import com.vocl.hackathon.model.Models;

import org.json.JSONObject;

import java.util.List;
import java.util.Locale;

public class AutopsyScorecardActivity extends AppCompatActivity {

    public static final String EXTRA_PROBLEM_JSON = "extra_problem_json";
    public static final String EXTRA_SCORECARD_JSON = "extra_scorecard_json";
    public static final String EXTRA_DURATION_SEC = "extra_duration_sec";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_autopsy_scorecard);

        findViewById(R.id.btnAutopsyBack).setOnClickListener(v -> finish());

        String probJson = getIntent().getStringExtra(EXTRA_PROBLEM_JSON);
        String cardJson = getIntent().getStringExtra(EXTRA_SCORECARD_JSON);
        int durationSec = getIntent().getIntExtra(EXTRA_DURATION_SEC, 0);

        if (probJson == null || cardJson == null) {
            finish();
            return;
        }

        try {
            Models.Problem problem = Models.Problem.fromJson(new JSONObject(probJson));
            Models.AutopsyScorecard scorecard = Models.AutopsyScorecard.fromJson(new JSONObject(cardJson));

            int mins = durationSec / 60;
            int secs = durationSec % 60;

            ((TextView) findViewById(R.id.tvScorecardProblemTitle)).setText(problem.title);
            ((TextView) findViewById(R.id.tvScorecardMeta)).setText(String.format(
                    Locale.US,
                    "%s · %s · %dm %ds · %d hints",
                    problem.category,
                    problem.difficulty,
                    mins,
                    secs,
                    scorecard.hintsUsed
            ));

            String scoreLabel = (scorecard.overallScore % 1.0 == 0.0)
                    ? String.format(Locale.US, "%d/10", (int) scorecard.overallScore)
                    : String.format(Locale.US, "%.1f/10", scorecard.overallScore);

            TextView tvScore = findViewById(R.id.tvOverallScore);
            tvScore.setText(scoreLabel);
            tvScore.setTextColor(scoreColor(scorecard.overallScore));

            TextView tvBadge = findViewById(R.id.tvScorecardBadge);
            if (scorecard.isOptimal) {
                tvBadge.setText("OPTIMAL · AUTOPSY VERDICT");
            }

            bindRubricCell(findViewById(R.id.barAutopsyCorrectness), findViewById(R.id.tvRubricCorrectness), scorecard.correctnessScore);
            bindRubricCell(findViewById(R.id.barAutopsyComplexity), findViewById(R.id.tvRubricComplexity), scorecard.complexityScore);
            bindRubricCell(findViewById(R.id.barAutopsyEdgeCases), findViewById(R.id.tvRubricEdgeCases), scorecard.edgeCasesScore);
            bindRubricCell(findViewById(R.id.barAutopsyCommunication), findViewById(R.id.tvRubricCommunication), scorecard.communicationScore);

            ((TextView) findViewById(R.id.tvScorecardSummary)).setText(scorecard.summary);
            ((TextView) findViewById(R.id.tvUserComplexity)).setText(scorecard.userComplexity);
            ((TextView) findViewById(R.id.tvOptimalComplexity)).setText(
                    scorecard.optimalComplexity.isEmpty() ? problem.optimalComplexity : scorecard.optimalComplexity
            );

            ((TextView) findViewById(R.id.tvMissedEdgeCases)).setText(
                    formatBullets(scorecard.missedEdgeCases, "All key edge cases covered cleanly.")
            );
            ((TextView) findViewById(R.id.tvLogicIssues)).setText(
                    formatBullets(scorecard.logicIssues, "No major logical flaws detected.")
            );
            ((TextView) findViewById(R.id.tvCommunicationFeedback)).setText(scorecard.communicationFeedback);

            findViewById(R.id.btnTryAnotherDrill).setOnClickListener(v -> {
                Intent home = new Intent(this, MainActivity.class);
                home.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                startActivity(home);
                finish();
            });
        } catch (Exception e) {
            finish();
        }
    }

    private void bindRubricCell(ProgressBar bar, TextView view, double val) {
        int color = scoreColor(val);
        if (bar != null) {
            int pct = Math.max(0, Math.min(100, (int) Math.round(val * 10.0)));
            bar.setProgress(pct);
            bar.setProgressTintList(ColorStateList.valueOf(color));
        }
        if (view != null) {
            view.setText(String.format(Locale.US, "%.1f/10", val));
            view.setTextColor(color);
        }
    }

    private int scoreColor(double score) {
        if (score >= 7.5) {
            return android.graphics.Color.parseColor("#30D158");
        } else if (score >= 6.0) {
            return android.graphics.Color.parseColor("#FFD600");
        } else if (score >= 4.0) {
            return android.graphics.Color.parseColor("#FF9230");
        } else {
            return android.graphics.Color.parseColor("#FF4245");
        }
    }

    private static String formatBullets(List<String> items, String emptyFallback) {
        if (items == null || items.isEmpty()) return emptyFallback;
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < items.size(); i++) {
            if (i > 0) sb.append("\n");
            sb.append("• ").append(items.get(i));
        }
        return sb.toString();
    }
}
