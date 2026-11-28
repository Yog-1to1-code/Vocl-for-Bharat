package com.vocl.hackathon.ui;

import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.recyclerview.widget.RecyclerView;

import com.vocl.hackathon.R;
import com.vocl.hackathon.data.LocalHistoryStore;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;

public class SessionHistoryAdapter extends RecyclerView.Adapter<SessionHistoryAdapter.ViewHolder> {

    public interface OnSessionClickListener {
        void onSessionClicked(LocalHistoryStore.SavedSession session);
    }

    private final List<LocalHistoryStore.SavedSession> items = new ArrayList<>();
    private final OnSessionClickListener listener;

    public SessionHistoryAdapter(OnSessionClickListener listener) {
        this.listener = listener;
    }

    public void submitList(List<LocalHistoryStore.SavedSession> next) {
        items.clear();
        if (next != null) items.addAll(next);
        notifyDataSetChanged();
    }

    @NonNull
    @Override
    public ViewHolder onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
        View v = LayoutInflater.from(parent.getContext()).inflate(R.layout.item_session_history, parent, false);
        return new ViewHolder(v);
    }

    @Override
    public void onBindViewHolder(@NonNull ViewHolder holder, int position) {
        LocalHistoryStore.SavedSession item = items.get(position);
        holder.tvTitle.setText(item.problem.title);

        String dateStr = new SimpleDateFormat("MMM d", Locale.US).format(new Date(item.completedAtMs));
        int mins = Math.max(1, (int) Math.round(item.durationSec / 60.0));
        holder.tvMeta.setText(dateStr + " · " + mins + " min · " + item.scorecard.userComplexity);

        double sc = item.scorecard.overallScore;
        String scoreText = (sc % 1.0 == 0.0)
                ? String.format(Locale.US, "%d/10", (int) sc)
                : String.format(Locale.US, "%.1f/10", sc);
        holder.tvScore.setText(scoreText);

        int colorRes = sc >= 7.5 ? R.color.vocl_green : (sc >= 4.5 ? R.color.vocl_amber : R.color.vocl_red);
        holder.tvScore.setTextColor(ContextCompat.getColor(holder.itemView.getContext(), colorRes));

        holder.itemView.setOnClickListener(v -> listener.onSessionClicked(item));
    }

    @Override
    public int getItemCount() {
        return items.size();
    }

    static class ViewHolder extends RecyclerView.ViewHolder {
        final TextView tvTitle;
        final TextView tvMeta;
        final TextView tvScore;

        ViewHolder(@NonNull View itemView) {
            super(itemView);
            tvTitle = itemView.findViewById(R.id.tvHistoryTitle);
            tvMeta = itemView.findViewById(R.id.tvHistoryMeta);
            tvScore = itemView.findViewById(R.id.tvHistoryScore);
        }
    }
}
