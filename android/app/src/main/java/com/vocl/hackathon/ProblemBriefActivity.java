package com.vocl.hackathon;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;

import com.vocl.hackathon.model.Models;
import com.vocl.hackathon.service.PocketModeForegroundService;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

public class ProblemBriefActivity extends AppCompatActivity {

    public static final String EXTRA_PROBLEM_JSON = "extra_problem_json";

    private Models.Problem problem;
    private boolean hintsExpanded = false;

    private final ActivityResultLauncher<String[]> permissionLauncher =
            registerForActivityResult(new ActivityResultContracts.RequestMultiplePermissions(), result -> {
                Boolean micGranted = result.get(Manifest.permission.RECORD_AUDIO);
                if (Boolean.TRUE.equals(micGranted)) {
                    launchLiveCall();
                } else {
                    Toast.makeText(this, "Microphone permission is required for voice drills.", Toast.LENGTH_LONG).show();
                }
            });

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_problem_brief);

        String jsonStr = getIntent().getStringExtra(EXTRA_PROBLEM_JSON);
        if (jsonStr == null) {
            finish();
            return;
        }

        try {
            problem = Models.Problem.fromJson(new JSONObject(jsonStr));
        } catch (Exception e) {
            finish();
            return;
        }

        findViewById(R.id.btnBriefBack).setOnClickListener(v -> finish());
        ((TextView) findViewById(R.id.tvBriefTopTitle)).setText(problem.title);
        ((TextView) findViewById(R.id.tvBriefDurationBadge)).setText(problem.estimatedMinutes + " min");
        ((TextView) findViewById(R.id.tvBriefHeadline)).setText(problem.title);
        ((TextView) findViewById(R.id.tvBriefStatement)).setText(problem.prompt);

        TextView diffBadge = findViewById(R.id.tvBriefDiffBadge);
        diffBadge.setText(problem.difficulty.toUpperCase(Locale.US));
        if ("Easy".equalsIgnoreCase(problem.difficulty)) {
            diffBadge.setBackgroundResource(R.drawable.bg_pill_green);
            diffBadge.setTextColor(ContextCompat.getColor(this, R.color.vocl_green));
        } else if ("Hard".equalsIgnoreCase(problem.difficulty)) {
            diffBadge.setBackgroundResource(R.drawable.bg_pill_red);
            diffBadge.setTextColor(ContextCompat.getColor(this, R.color.vocl_red));
        } else {
            diffBadge.setBackgroundResource(R.drawable.bg_pill_amber);
            diffBadge.setTextColor(ContextCompat.getColor(this, R.color.vocl_amber));
        }

        String inputMetric = formatInputMetric(problem);
        String[] targetAndSpace = formatTargetAndSpace(problem);

        ((TextView) findViewById(R.id.tvMetricInput)).setText(inputMetric);
        ((TextView) findViewById(R.id.tvMetricTarget)).setText(targetAndSpace[0]);
        ((TextView) findViewById(R.id.tvMetricSpace)).setText(targetAndSpace[1]);

        String catLabel = "● " + problem.category.toUpperCase(Locale.US);
        if (problem.leetcodeNumber != null && problem.leetcodeNumber > 0) {
            catLabel = catLabel + " · LC #" + problem.leetcodeNumber;
        }
        ((TextView) findViewById(R.id.tvBriefCategoryTag)).setText(catLabel);

        StringBuilder constraintsSb = new StringBuilder();
        for (int i = 0; i < problem.constraints.size(); i++) {
            if (i > 0) constraintsSb.append("\n");
            constraintsSb.append("• ").append(problem.constraints.get(i));
        }
        ((TextView) findViewById(R.id.tvBriefConstraintsList)).setText(constraintsSb.toString());
        ((TextView) findViewById(R.id.tvBriefFullTarget))
                .setText("Optimal Reference: " + problem.optimalComplexity);

        LinearLayout layoutHintsBody = findViewById(R.id.layoutHintsBody);
        ImageView ivChevron = findViewById(R.id.ivHintsChevron);
        findViewById(R.id.cardHintsAccordion).setOnClickListener(v -> {
            hintsExpanded = !hintsExpanded;
            layoutHintsBody.setVisibility(hintsExpanded ? View.VISIBLE : View.GONE);
            ivChevron.setRotation(hintsExpanded ? 180f : 0f);
        });

        findViewById(R.id.btnStartAudioSession).setOnClickListener(v -> ensurePermissionsAndStart());
    }

    private void ensurePermissionsAndStart() {
        List<String> needed = new ArrayList<>();
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.RECORD_AUDIO);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS);
        }

        if (needed.isEmpty()) {
            launchLiveCall();
        } else {
            permissionLauncher.launch(needed.toArray(new String[0]));
        }
    }

    private void launchLiveCall() {
        PocketModeForegroundService.startDrill(this, problem);
        startActivity(new Intent(this, LiveInterviewActivity.class));
        finish();
    }

    private static String formatInputMetric(Models.Problem problem) {
        if (problem.constraints == null || problem.constraints.isEmpty()) return "Standard";
        String first = problem.constraints.get(0);
        if ("DSA".equalsIgnoreCase(problem.category)) {
            java.util.regex.Matcher m = java.util.regex.Pattern
                    .compile("<=\\s*([0-9]+\\s*\\*?\\s*10\\^[0-9]+|[0-9,]+[KMB]?)", java.util.regex.Pattern.CASE_INSENSITIVE)
                    .matcher(first);
            if (m.find()) {
                return "N <= " + m.group(1).replaceAll("\\s+", "");
            }
        }
        java.util.regex.Matcher scale = java.util.regex.Pattern
                .compile("([0-9,.]+\\s*[KMB]?\\s*(?:TPS|RPS|users|riders|writes|rows|connections|ms|sec))", java.util.regex.Pattern.CASE_INSENSITIVE)
                .matcher(first);
        if (scale.find()) {
            return scale.group(1).replaceAll("\\s+", " ").trim();
        }
        return truncate(first.split(",")[0].trim(), 22);
    }

    private static String[] formatTargetAndSpace(Models.Problem problem) {
        String raw = problem.optimalComplexity != null ? problem.optimalComplexity : "";
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("O\\([^;]+?\\)(?=\\s*(?:time|space|,|;|$))", java.util.regex.Pattern.CASE_INSENSITIVE)
                .matcher(raw);
        List<String> bigOs = new ArrayList<>();
        while (m.find()) {
            bigOs.add(m.group().trim());
        }
        if (bigOs.size() >= 2) {
            return new String[]{bigOs.get(0), bigOs.get(1)};
        } else if (bigOs.size() == 1) {
            String sp = raw.toLowerCase(Locale.US).contains("o(1)") ? "O(1)" : "O(N)";
            return new String[]{bigOs.get(0), sp};
        }
        String primary = raw.split(";")[0].replaceAll("\\([^)]*\\)", "").trim();
        String[] parts = primary.split("\\+|->");
        if (parts.length >= 2) {
            return new String[]{truncate(parts[0].trim(), 18), truncate(parts[1].trim(), 18)};
        }
        return new String[]{truncate(primary.isEmpty() ? "Optimal" : primary, 18), "Trade-offs"};
    }

    private static String truncate(String s, int maxLen) {
        if (s == null) return "";
        return s.length() <= maxLen ? s : s.substring(0, maxLen);
    }
}
