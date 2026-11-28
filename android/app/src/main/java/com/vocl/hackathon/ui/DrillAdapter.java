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
import java.util.List;

public class DrillAdapter extends RecyclerView.Adapter<DrillAdapter.DrillViewHolder> {

    public interface OnDrillClickListener {
        void onDrillClick(Models.Problem problem);
    }

    private final List<Models.Problem> items = new ArrayList<>();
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

    @NonNull
    @Override
    public DrillViewHolder onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
        View view = LayoutInflater.from(parent.getContext())
                .inflate(R.layout.item_drill, parent, false);
        return new DrillViewHolder(view);
    }

    @Override
    public void onBindViewHolder(@NonNull DrillViewHolder holder, int position) {
        Models.Problem problem = items.get(position);
        holder.tvTitle.setText(problem.title);
        holder.tvCategory.setText(problem.category);
        holder.tvDuration.setText(problem.estimatedMinutes + "m");

        if ("Easy".equalsIgnoreCase(problem.difficulty)) {
            holder.ivDot.setImageResource(R.drawable.ic_dot_green);
        } else if ("Hard".equalsIgnoreCase(problem.difficulty)) {
            holder.ivDot.setImageResource(R.drawable.ic_dot_red);
        } else {
            holder.ivDot.setImageResource(R.drawable.ic_dot_amber);
        }

        holder.divider.setVisibility(position == items.size() - 1 ? View.GONE : View.VISIBLE);
        holder.itemView.setOnClickListener(v -> listener.onDrillClick(problem));
    }

    @Override
    public int getItemCount() {
        return items.size();
    }

    static class DrillViewHolder extends RecyclerView.ViewHolder {
        final TextView tvTitle;
        final TextView tvCategory;
        final TextView tvDuration;
        final ImageView ivDot;
        final View divider;

        DrillViewHolder(@NonNull View itemView) {
            super(itemView);
            tvTitle = itemView.findViewById(R.id.tvDrillTitle);
            tvCategory = itemView.findViewById(R.id.tvDrillCategory);
            tvDuration = itemView.findViewById(R.id.tvDrillDuration);
            ivDot = itemView.findViewById(R.id.ivDifficultyDot);
            divider = itemView.findViewById(R.id.dividerDrill);
        }
    }
}
