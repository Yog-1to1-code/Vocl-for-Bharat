package com.vocl.hackathon;

import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.View;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import com.vocl.hackathon.model.Models;
import com.vocl.hackathon.network.WorkerApiClient;
import com.vocl.hackathon.service.PocketModeForegroundService;
import com.vocl.hackathon.ui.DrillAdapter;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends AppCompatActivity {

    private static final String[] CATEGORIES = {
            "All", "DSA", "System Design", "DevOps", "CS Fundamentals"
    };
    private static final String[] DIFFICULTIES = {
            "All", "Easy", "Medium", "Hard"
    };

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final List<Models.Problem> allProblems = new ArrayList<>();

    private DrillAdapter adapter;
    private TextView tvDrillCountBadge;
    private TextView tvEmptyDrills;
    private LinearLayout layoutCategoryChips;
    private LinearLayout layoutDifficultyChips;

    private String query = "";
    private String selectedCategory = "All";
    private String selectedDifficulty = "All";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        tvDrillCountBadge = findViewById(R.id.tvDrillCountBadge);
        tvEmptyDrills = findViewById(R.id.tvEmptyDrills);
        layoutCategoryChips = findViewById(R.id.layoutCategoryChips);
        layoutDifficultyChips = findViewById(R.id.layoutDifficultyChips);
        EditText etSearch = findViewById(R.id.etSearchDrills);
        RecyclerView rvDrills = findViewById(R.id.rvDrills);

        adapter = new DrillAdapter(problem -> {
            try {
                Intent intent = new Intent(this, ProblemBriefActivity.class);
                intent.putExtra(ProblemBriefActivity.EXTRA_PROBLEM_JSON, problem.toJson().toString());
                startActivity(intent);
            } catch (Exception ignored) {}
        });

        rvDrills.setLayoutManager(new LinearLayoutManager(this));
        rvDrills.setAdapter(adapter);

        etSearch.addTextChangedListener(new TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence s, int start, int count, int after) {}

            @Override
            public void onTextChanged(CharSequence s, int start, int before, int count) {
                query = s != null ? s.toString() : "";
                applyFilters();
            }

            @Override
            public void afterTextChanged(Editable s) {}
        });

        renderFilterChips();
        loadProblems();
    }

    @Override
    protected void onResume() {
        super.onResume();
        Models.PocketSessionSnapshot snap = PocketModeForegroundService.Store.get();
        if (snap.state == Models.LiveSessionState.LISTENING
                || snap.state == Models.LiveSessionState.SPEAKING
                || snap.state == Models.LiveSessionState.ANALYZING
                || snap.state == Models.LiveSessionState.CONNECTING) {
            startActivity(new Intent(this, LiveInterviewActivity.class));
        }
    }

    private void loadProblems() {
        executor.execute(() -> {
            List<Models.Problem> fetched = WorkerApiClient.fetchProblems(getApplicationContext());
            runOnUiThread(() -> {
                allProblems.clear();
                allProblems.addAll(fetched);
                tvDrillCountBadge.setText(allProblems.size() + " DRILLS");
                applyFilters();
            });
        });
    }

    private void renderFilterChips() {
        layoutCategoryChips.removeAllViews();
        for (String cat : CATEGORIES) {
            boolean active = cat.equals(selectedCategory);
            TextView chip = createChip(cat, active, false);
            chip.setOnClickListener(v -> {
                selectedCategory = cat;
                renderFilterChips();
                applyFilters();
            });
            layoutCategoryChips.addView(chip);
        }

        layoutDifficultyChips.removeAllViews();
        for (String diff : DIFFICULTIES) {
            boolean active = diff.equals(selectedDifficulty);
            String label = "All".equals(diff) ? "ANY DIFFICULTY" : diff.toUpperCase(Locale.US);
            TextView chip = createChip(label, active, true);
            chip.setOnClickListener(v -> {
                selectedDifficulty = diff;
                renderFilterChips();
                applyFilters();
            });
            layoutDifficultyChips.addView(chip);
        }
    }

    private TextView createChip(String text, boolean active, boolean monospace) {
        TextView tv = new TextView(this);
        tv.setText(text);
        tv.setTextSize(monospace ? 11f : 12.5f);
        if (monospace) {
            tv.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        } else {
            tv.setTypeface(null, Typeface.BOLD);
        }

        int hPad = dp(14);
        int vPad = dp(7);
        tv.setPadding(hPad, vPad, hPad, vPad);

        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        lp.setMarginEnd(dp(8));
        tv.setLayoutParams(lp);

        if (active) {
            tv.setBackgroundResource(R.drawable.bg_pill_white);
            tv.setTextColor(Color.BLACK);
        } else {
            tv.setBackgroundResource(R.drawable.bg_pill_dark);
            tv.setTextColor(ContextCompat.getColor(this, R.color.vocl_text_muted));
        }
        return tv;
    }

    private void applyFilters() {
        String q = query.trim().toLowerCase(Locale.US);
        List<Models.Problem> filtered = new ArrayList<>();
        for (Models.Problem p : allProblems) {
            if (!"All".equals(selectedCategory) && !selectedCategory.equals(p.category)) continue;
            if (!"All".equals(selectedDifficulty) && !selectedDifficulty.equals(p.difficulty)) continue;
            if (!q.isEmpty()) {
                boolean match = p.title.toLowerCase(Locale.US).contains(q)
                        || p.category.toLowerCase(Locale.US).contains(q)
                        || p.prompt.toLowerCase(Locale.US).contains(q);
                if (!match) {
                    for (String tag : p.tags) {
                        if (tag.toLowerCase(Locale.US).contains(q)) {
                            match = true;
                            break;
                        }
                    }
                }
                if (!match) continue;
            }
            filtered.add(p);
        }

        adapter.submitList(filtered);
        if (filtered.isEmpty()) {
            tvEmptyDrills.setVisibility(View.VISIBLE);
            tvEmptyDrills.setText(allProblems.isEmpty()
                    ? "Loading interview drills..."
                    : "No drills match your filters.");
        } else {
            tvEmptyDrills.setVisibility(View.GONE);
        }
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Override
    protected void onDestroy() {
        executor.shutdownNow();
        super.onDestroy();
    }
}
