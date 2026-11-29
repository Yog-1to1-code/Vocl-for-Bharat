package com.vocl.hackathon.ui;

import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.recyclerview.widget.RecyclerView;

import com.vocl.hackathon.R;
import com.vocl.hackathon.model.Models;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

public class DrillAdapter extends RecyclerView.Adapter<DrillAdapter.DrillViewHolder> {

    public interface OnDrillClickListener {
        void onDrillClicked(Models.Problem problem);
    }

    private final List<Models.Problem> items = new ArrayList<>();
    private final Map<String, Double> bestScores = new HashMap<>();
    private final Map<String, Integer> attemptCounts = new HashMap<>();
    private final OnDrillClickListener listener;

    public DrillAdapter(OnDrillClickListener listener) {
        this.listener = listener;
    }

    public void submitList(List<Models.Problem> next) {
        items.clear();
        if (next != null) {
            items.addAll(next);
        }
        notifyDataSetChanged();
    }

    public void setStats(Map<String, Double> scores, Map<String, Integer> attempts) {
        bestScores.clear();
        if (scores != null) bestScores.putAll(scores);
        attemptCounts.clear();
        if (attempts != null) attemptCounts.putAll(attempts);
        notifyDataSetChanged();
    }

    @NonNull
    @Override
    public DrillViewHolder onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
        View v = LayoutInflater.from(parent.getContext()).inflate(R.layout.item_drill, parent, false);
        return new DrillViewHolder(v);
    }

    @Override
    public void onBindViewHolder(@NonNull DrillViewHolder holder, int position) {
        Models.Problem p = items.get(position);
        holder.tvTitle.setText(p.title);
        holder.tvCategory.setText(p.category);
        if (p.leetcodeNumber != null && p.leetcodeNumber > 0) {
            holder.tvLcNumber.setText("#" + p.leetcodeNumber);
            holder.tvLcNumber.setVisibility(View.VISIBLE);
        } else {
            holder.tvLcNumber.setVisibility(View.GONE);
        }
        holder.tvDuration.setText(p.estimatedMinutes + "m");

        if ("Easy".equalsIgnoreCase(p.difficulty)) {
            holder.ivDifficultyDot.setImageResource(R.drawable.ic_dot_green);
        } else if ("Hard".equalsIgnoreCase(p.difficulty)) {
            holder.ivDifficultyDot.setImageResource(R.drawable.ic_dot_red);
        } else {
            holder.ivDifficultyDot.setImageResource(R.drawable.ic_dot_amber);
        }

        Double best = bestScores.get(p.id);
        if (best != null) {
            int count = attemptCounts.containsKey(p.id) ? attemptCounts.get(p.id) : 1;
            String scoreStr = (best % 1.0 == 0.0)
                    ? String.format(Locale.US, "%d/10", best.intValue())
                    : String.format(Locale.US, "%.1f/10", best);
            holder.tvScoreBadge.setText(count > 1 ? "Best " + scoreStr + " · " + count + "x" : scoreStr);
            holder.tvScoreBadge.setVisibility(View.VISIBLE);
        } else {
            holder.tvScoreBadge.setVisibility(View.GONE);
        }

        holder.divider.setVisibility(position == items.size() - 1 ? View.GONE : View.VISIBLE);
        holder.itemView.setOnClickListener(v -> listener.onDrillClicked(p));
    }

    @Override
    public int getItemCount() {
        return items.size();
    }

    static class DrillViewHolder extends RecyclerView.ViewHolder {
        final TextView tvTitle;
        final TextView tvCategory;
        final TextView tvLcNumber;
        final TextView tvDuration;
        final TextView tvScoreBadge;
        final ImageView ivDifficultyDot;
        final View divider;

        DrillViewHolder(@NonNull View itemView) {
            super(itemView);
            tvTitle = itemView.findViewById(R.id.tvDrillTitle);
            tvCategory = itemView.findViewById(R.id.tvDrillCategory);
            tvLcNumber = itemView.findViewById(R.id.tvDrillLcNumber);
            tvDuration = itemView.findViewById(R.id.tvDrillDuration);
            tvScoreBadge = itemView.findViewById(R.id.tvDrillScoreBadge);
            ivDifficultyDot = itemView.findViewById(R.id.ivDifficultyDot);
            divider = itemView.findViewById(R.id.dividerDrill);
        }
    }
}
