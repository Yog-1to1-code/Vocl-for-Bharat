package com.vocl.hackathon.ui;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.util.AttributeSet;
import android.view.View;

import androidx.annotation.Nullable;

import com.vocl.hackathon.model.Models;

import java.util.List;

public class MiniBarChartView extends View {

    private final Paint dimBarPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint latestBarPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF barRect = new RectF();
    private int[] scores = {30, 48, 42, 65, 80};

    public MiniBarChartView(Context context) {
        super(context);
        init();
    }

    public MiniBarChartView(Context context, @Nullable AttributeSet attrs) {
        super(context, attrs);
        init();
    }

    public MiniBarChartView(Context context, @Nullable AttributeSet attrs, int defStyleAttr) {
        super(context, attrs, defStyleAttr);
        init();
    }

    private void init() {
        dimBarPaint.setStyle(Paint.Style.FILL);
        dimBarPaint.setColor(Color.parseColor("#4D28D763"));

        latestBarPaint.setStyle(Paint.Style.FILL);
        latestBarPaint.setColor(Color.parseColor("#28D763"));
    }

    public void setScores(List<Integer> recentScores) {
        int[] padded = new int[5];
        int count = recentScores != null ? recentScores.size() : 0;
        for (int i = 0; i < 5; i++) {
            int srcIdx = count - (5 - i);
            padded[i] = (srcIdx >= 0 && srcIdx < count) ? recentScores.get(srcIdx) : 22;
        }
        this.scores = padded;
        invalidate();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        int w = getWidth();
        int h = getHeight();
        if (w <= 0 || h <= 0) return;

        float density = getResources().getDisplayMetrics().density;
        int n = scores.length;
        float gap = 6f * density;
        float barWidth = (w - gap * (n - 1)) / n;
        float radius = 4f * density;

        for (int i = 0; i < n; i++) {
            float pct = Math.max(0.22f, Math.min(1.0f, scores[i] / 100.0f));
            float barH = h * pct;
            float left = i * (barWidth + gap);
            float top = h - barH;
            barRect.set(left, top, left + barWidth, h);
            if (i == n - 1) {
                latestBarPaint.setColor(Models.scoreColor(scores[i] / 10.0));
                canvas.drawRoundRect(barRect, radius, radius, latestBarPaint);
            } else {
                canvas.drawRoundRect(barRect, radius, radius, dimBarPaint);
            }
        }
    }
}
