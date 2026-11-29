package com.vocl.hackathon.ui;

import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.ImageButton;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.Fragment;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;

import com.vocl.hackathon.ProblemBriefActivity;
import com.vocl.hackathon.R;
import com.vocl.hackathon.data.LocalHistoryStore;
import com.vocl.hackathon.model.Models;
import com.vocl.hackathon.network.WorkerApiClient;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class DrillsFragment extends Fragment {

    private static final List<String> FEATURED_IDS = Arrays.asList(
            "dsa-longest-palindromic-substring",
            "sd-upi-payment-ledger",
            "sd-irctc-tatkal-queue",
            "dsa-lru-cache",
            "devops-postgres-99-cpu"
    );

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final List<Models.Problem> allProblems = new ArrayList<>();

    private SwipeRefreshLayout swipeRefresh;
    private TextView tvStreakPill;
    private TextView tvDiagnosticBanner;
    private TextView tvHeroDuration;
    private TextView tvHeroDifficulty;
    private TextView tvHeroTitle;
    private TextView tvHeroReason;
    private TextView tvHeroComplexity;
    private TextView tvHeroCategory;
    private TextView tvDrillsCount;
    private TextView tvEmptyDrills;
    private View cardUpNext;
    private View btnStartHeroDrill;

    private TextView chipAll, chipDsa, chipSystemDesign, chipDevOps, chipCsFundamentals;
    private EditText etSearchDrills;
    private ImageButton btnClearSearch;
    private DrillAdapter adapter;

    private String selectedCategory = "All";
    private String searchQuery = "";
    private Models.Problem heroProblem;

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_drills, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);

        swipeRefresh = view.findViewById(R.id.swipeRefreshDrills);
        tvStreakPill = view.findViewById(R.id.tvStreakPill);
        tvDiagnosticBanner = view.findViewById(R.id.tvDrillsDiagnosticBanner);
        tvHeroDuration = view.findViewById(R.id.tvHeroDuration);
        tvHeroDifficulty = view.findViewById(R.id.tvHeroDifficulty);
        tvHeroTitle = view.findViewById(R.id.tvHeroTitle);
        tvHeroReason = view.findViewById(R.id.tvHeroReason);
        tvHeroComplexity = view.findViewById(R.id.tvHeroComplexity);
        tvHeroCategory = view.findViewById(R.id.tvHeroCategory);
        tvDrillsCount = view.findViewById(R.id.tvDrillsCount);
        tvEmptyDrills = view.findViewById(R.id.tvEmptyDrills);
        cardUpNext = view.findViewById(R.id.cardUpNext);
        btnStartHeroDrill = view.findViewById(R.id.btnStartHeroDrill);

        chipAll = view.findViewById(R.id.chipAll);
        chipDsa = view.findViewById(R.id.chipDsa);
        chipSystemDesign = view.findViewById(R.id.chipSystemDesign);
        chipDevOps = view.findViewById(R.id.chipDevOps);
        chipCsFundamentals = view.findViewById(R.id.chipCsFundamentals);

        etSearchDrills = view.findViewById(R.id.etSearchDrills);
        btnClearSearch = view.findViewById(R.id.btnClearSearch);

        RecyclerView rvDrills = view.findViewById(R.id.rvDrills);
        adapter = new DrillAdapter(this::openBrief);
        rvDrills.setLayoutManager(new LinearLayoutManager(requireContext()));
        rvDrills.setAdapter(adapter);

        btnStartHeroDrill.setOnClickListener(v -> {
            if (heroProblem != null) {
                openBrief(heroProblem);
            }
        });

        chipAll.setOnClickListener(v -> selectCategory("All"));
        chipDsa.setOnClickListener(v -> selectCategory("DSA"));
        chipSystemDesign.setOnClickListener(v -> selectCategory("System Design"));
        chipDevOps.setOnClickListener(v -> selectCategory("DevOps"));
        chipCsFundamentals.setOnClickListener(v -> selectCategory("CS Fundamentals"));

        etSearchDrills.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {}
            @Override
            public void afterTextChanged(Editable s) {
                searchQuery = s.toString().trim().toLowerCase(Locale.US);
                btnClearSearch.setVisibility(s.length() > 0 ? View.VISIBLE : View.GONE);
                applyCategoryFilter();
            }
        });
        btnClearSearch.setOnClickListener(v -> etSearchDrills.setText(""));

        swipeRefresh.setColorSchemeColors(ContextCompat.getColor(requireContext(), R.color.vocl_green));
        swipeRefresh.setProgressBackgroundColorSchemeColor(ContextCompat.getColor(requireContext(), R.color.vocl_surface));
        swipeRefresh.setOnRefreshListener(() -> loadProblems(true));

        // Immediately hydrate from bundled assets so screen is NEVER blank even for 1 frame
        List<Models.Problem> bundled = WorkerApiClient.loadBundledProblems(requireContext());
        if (!bundled.isEmpty()) {
            allProblems.clear();
            allProblems.addAll(bundled);
            refreshHistoryAndUi();
        }

        loadProblems(false);
    }

    @Override
    public void onResume() {
        super.onResume();
        refreshHistoryAndUi();
    }

    private void loadProblems(boolean userTriggered) {
        if (!isAdded()) return;
        executor.execute(() -> {
            WorkerApiClient.FetchProblemsResult result =
                    WorkerApiClient.fetchProblemsWithDiagnostics(requireContext().getApplicationContext());
            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                if (!isAdded()) return;
                swipeRefresh.setRefreshing(false);
                if (result.problems != null && !result.problems.isEmpty()) {
                    allProblems.clear();
                    allProblems.addAll(result.problems);
                }

                if (result.fromFallback && result.errorReason != null && !result.errorReason.isEmpty()) {
                    tvDiagnosticBanner.setText("Using bundled drills · " + result.errorReason);
                    tvDiagnosticBanner.setVisibility(View.VISIBLE);
                    if (userTriggered) {
                        Toast.makeText(requireContext(), result.errorReason, Toast.LENGTH_SHORT).show();
                    }
                } else {
                    tvDiagnosticBanner.setVisibility(View.GONE);
                }

                refreshHistoryAndUi();
            });
        });
    }

    private void refreshHistoryAndUi() {
        if (!isAdded()) return;
        List<LocalHistoryStore.SavedSession> history = LocalHistoryStore.loadAll(requireContext());
        int streak = LocalHistoryStore.computeDailyStreak(history);
        tvStreakPill.setText(streak + "d streak");

        Map<String, Double> bestScores = LocalHistoryStore.bestScoresByProblem(history);
        Map<String, Integer> attempts = LocalHistoryStore.attemptCountsByProblem(history);
        adapter.setStats(bestScores, attempts);

        updateHeroCard(bestScores);
        applyCategoryFilter();
    }

    private void updateHeroCard(Map<String, Double> bestScores) {
        if (allProblems.isEmpty()) return;
        List<Models.Problem> ordered = orderFeatured(allProblems);
        Models.Problem pick = null;
        for (Models.Problem p : ordered) {
            if (!bestScores.containsKey(p.id)) {
                pick = p;
                break;
            }
        }
        if (pick == null) {
            pick = ordered.get(0);
        }
        heroProblem = pick;

        tvHeroDuration.setText(pick.estimatedMinutes + " MIN");
        tvHeroTitle.setText(pick.title);
        tvHeroCategory.setText(pick.category);
        tvHeroReason.setText(bestScores.containsKey(pick.id) ? "Retry for mastery" : "Recommended Up Next");
        String shortComplexity = pick.optimalComplexity != null && !pick.optimalComplexity.isEmpty()
                ? pick.optimalComplexity.split(";")[0].trim()
                : "Voice Drill";
        if (shortComplexity.length() > 24) {
            shortComplexity = shortComplexity.substring(0, 24) + "…";
        }
        tvHeroComplexity.setText(shortComplexity);

        tvHeroDifficulty.setText("● " + pick.difficulty.toUpperCase(Locale.US));
        if ("Easy".equalsIgnoreCase(pick.difficulty)) {
            tvHeroDifficulty.setBackgroundResource(R.drawable.bg_pill_green);
            tvHeroDifficulty.setTextColor(ContextCompat.getColor(requireContext(), R.color.vocl_green));
        } else if ("Hard".equalsIgnoreCase(pick.difficulty)) {
            tvHeroDifficulty.setBackgroundResource(R.drawable.bg_pill_red);
            tvHeroDifficulty.setTextColor(ContextCompat.getColor(requireContext(), R.color.vocl_red));
        } else {
            tvHeroDifficulty.setBackgroundResource(R.drawable.bg_pill_amber);
            tvHeroDifficulty.setTextColor(ContextCompat.getColor(requireContext(), R.color.vocl_amber));
        }
    }

    private void selectCategory(String cat) {
        selectedCategory = cat;
        styleChip(chipAll, "All".equals(cat));
        styleChip(chipDsa, "DSA".equals(cat));
        styleChip(chipSystemDesign, "System Design".equals(cat));
        styleChip(chipDevOps, "DevOps".equals(cat));
        styleChip(chipCsFundamentals, "CS Fundamentals".equals(cat));
        applyCategoryFilter();
    }

    private void styleChip(TextView chip, boolean active) {
        if (active) {
            chip.setBackgroundResource(R.drawable.bg_pill_white);
            chip.setTextColor(Color.BLACK);
        } else {
            chip.setBackgroundResource(R.drawable.bg_pill_dark);
            chip.setTextColor(ContextCompat.getColor(requireContext(), R.color.vocl_text_muted));
        }
    }

    private void applyCategoryFilter() {
        List<Models.Problem> source = "All".equals(selectedCategory)
                ? orderFeatured(allProblems)
                : allProblems;
        List<Models.Problem> filtered = new ArrayList<>();
        String numericQuery = searchQuery.replaceFirst("^(?:lc\\s*#?|#)", "").trim();
        boolean isPureDigits = !numericQuery.isEmpty() && numericQuery.matches("\\d+");

        for (Models.Problem p : source) {
            boolean matchesCat = "All".equals(selectedCategory) || selectedCategory.equalsIgnoreCase(p.category);
            boolean matchesLc = p.leetcodeNumber != null && (
                    (isPureDigits && String.valueOf(p.leetcodeNumber).equals(numericQuery))
                    || ("#" + p.leetcodeNumber).contains(searchQuery)
                    || ("lc " + p.leetcodeNumber).contains(searchQuery)
            );
            boolean matchesTags = false;
            if (!searchQuery.isEmpty() && p.tags != null) {
                for (String tag : p.tags) {
                    if (tag != null && tag.toLowerCase(Locale.US).contains(searchQuery)) {
                        matchesTags = true;
                        break;
                    }
                }
            }
            boolean matchesSearch = searchQuery.isEmpty()
                    || matchesLc
                    || matchesTags
                    || (p.title != null && p.title.toLowerCase(Locale.US).contains(searchQuery))
                    || (p.category != null && p.category.toLowerCase(Locale.US).contains(searchQuery))
                    || (p.id != null && p.id.toLowerCase(Locale.US).contains(searchQuery));
            if (matchesCat && matchesSearch) {
                filtered.add(p);
            }
        }
        adapter.submitList(filtered);
        if (cardUpNext != null) {
            cardUpNext.setVisibility(searchQuery.isEmpty() ? View.VISIBLE : View.GONE);
        }
        tvDrillsCount.setText(filtered.size() + " drills");
        tvEmptyDrills.setText(filtered.isEmpty() && !allProblems.isEmpty()
                ? "No drills match \"" + etSearchDrills.getText().toString().trim() + "\""
                : "Loading interview drills...");
        tvEmptyDrills.setVisibility(filtered.isEmpty() ? View.VISIBLE : View.GONE);
    }

    private static List<Models.Problem> orderFeatured(List<Models.Problem> input) {
        Map<String, Models.Problem> byId = new HashMap<>();
        for (Models.Problem p : input) {
            byId.put(p.id, p);
        }
        List<Models.Problem> ordered = new ArrayList<>(input.size());
        for (String id : FEATURED_IDS) {
            Models.Problem match = byId.remove(id);
            if (match != null) ordered.add(match);
        }
        for (Models.Problem p : input) {
            if (byId.containsKey(p.id)) {
                ordered.add(p);
            }
        }
        return ordered;
    }

    private void openBrief(Models.Problem problem) {
        try {
            Intent intent = new Intent(requireContext(), ProblemBriefActivity.class);
            intent.putExtra(ProblemBriefActivity.EXTRA_PROBLEM_JSON, problem.toJson().toString());
            startActivity(intent);
        } catch (Exception ignored) {}
    }

    @Override
    public void onDestroy() {
        executor.shutdownNow();
        super.onDestroy();
    }
}
