package com.vocl.hackathon.ui;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.os.SystemClock;
import android.util.AttributeSet;
import android.view.View;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.vocl.hackathon.service.PocketModeForegroundService;

/**
 * Production-matched concentric OLED voice orb with 15 real-time animated waveform bars.
 * Reacts at 60fps to normalized RMS amplitude (0.0f - 1.0f) from both user mic PCM
 * and Gemini 24 kHz playback PCM, with subtle idle breathing and a still/dimmed paused state.
 */
public class VoiceOrbView extends View {

    private static final float[] BASE_BAR_WEIGHTS = {
            0.18f, 0.28f, 0.42f, 0.34f, 0.62f, 0.80f, 0.72f, 1.00f,
            0.72f, 0.80f, 0.62f, 0.34f, 0.42f, 0.28f, 0.18f
    };

    private final Paint outerRingPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint midRingPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint coreFillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint coreBorderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint barPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF barRect = new RectF();

    private String state = "connecting";
    private float targetAmplitude = 0f;
    private float smoothedLevel = 0.08f;
    private long lastExplicitAmplitudeMs = 0L;
    private int lastGradientWidth = 0;
    private String lastGradientState = "";
    private boolean attached = false;

    public VoiceOrbView(Context context) {
        super(context);
        init();
    }

    public VoiceOrbView(Context context, @Nullable AttributeSet attrs) {
        super(context, attrs);
        init();
    }

    public VoiceOrbView(Context context, @Nullable AttributeSet attrs, int defStyleAttr) {
        super(context, attrs, defStyleAttr);
        init();
    }

    private void init() {
        float density = getResources().getDisplayMetrics().density;
        outerRingPaint.setStyle(Paint.Style.STROKE);
        outerRingPaint.setStrokeWidth(1.0f * density);

        midRingPaint.setStyle(Paint.Style.STROKE);
        midRingPaint.setStrokeWidth(1.1f * density);

        coreBorderPaint.setStyle(Paint.Style.STROKE);
        coreBorderPaint.setStrokeWidth(1.3f * density);

        coreFillPaint.setStyle(Paint.Style.FILL);
        barPaint.setStyle(Paint.Style.FILL);
    }

    @Override
    protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        attached = true;
        if (isAnimatingState()) {
            postInvalidateOnAnimation();
        }
    }

    @Override
    protected void onDetachedFromWindow() {
        attached = false;
        super.onDetachedFromWindow();
    }

    public void setOrbState(String newState) {
        String normalized = newState != null ? newState : "listening";
        if (!normalized.equals(this.state)) {
            this.state = normalized;
            if (!isAnimatingState()) {
                this.targetAmplitude = 0f;
                this.smoothedLevel = 0f;
            }
            postInvalidateOnAnimation();
        }
    }

    /**
     * Kept for backwards compatibility; prefer setOrbState() for full palette + core gradient.
     */
    public void setAccentColor(int color) {
        invalidate();
    }

    public void setAmplitude(float amp) {
        this.targetAmplitude = Math.max(0f, Math.min(1f, amp));
        this.lastExplicitAmplitudeMs = SystemClock.uptimeMillis();
        if (attached && isAnimatingState()) {
            postInvalidateOnAnimation();
        }
    }

    private boolean isAnimatingState() {
        return !"paused".equals(state) && !"error".equals(state);
    }

    private void updateCoreGradient(float cx, float cy, float coreRadius) {
        if (getWidth() == lastGradientWidth && state.equals(lastGradientState)) {
            return;
        }
        lastGradientWidth = getWidth();
        lastGradientState = state;

        int centerColor;
        int edgeColor;
        switch (state) {
            case "speaking":
            case "connecting":
                centerColor = Color.parseColor("#0F2D54");
                edgeColor = Color.parseColor("#040C17");
                break;
            case "analyzing":
            case "reconnecting":
                centerColor = Color.parseColor("#2E1E08");
                edgeColor = Color.parseColor("#0E0902");
                break;
            case "paused":
            case "muted":
                centerColor = Color.parseColor("#1D1D22");
                edgeColor = Color.parseColor("#0B0B0D");
                break;
            case "error":
                centerColor = Color.parseColor("#2E0E0C");
                edgeColor = Color.parseColor("#110404");
                break;
            default: // listening
                centerColor = Color.parseColor("#0B2A18");
                edgeColor = Color.parseColor("#030E08");
                break;
        }
        coreFillPaint.setShader(new RadialGradient(
                cx, cy - coreRadius * 0.12f, coreRadius,
                centerColor, edgeColor, Shader.TileMode.CLAMP
        ));
    }

    @Override
    protected void onDraw(@NonNull Canvas canvas) {
        super.onDraw(canvas);
        int w = getWidth();
        int h = getHeight();
        if (w <= 0 || h <= 0) return;

        float density = getResources().getDisplayMetrics().density;
        float cx = w * 0.5f;
        float cy = h * 0.5f;
        float maxRadius = Math.min(w, h) * 0.5f - 4f * density;

        long nowMs = SystemClock.uptimeMillis();
        float t = nowMs / 1000.0f;

        // Combine direct callback amplitude with lock-free service RMS so no audio tick is missed
        float callbackRms = (nowMs - lastExplicitAmplitudeMs <= 260L) ? targetAmplitude : 0f;
        float serviceRms = PocketModeForegroundService.Store.getLiveAmplitude();
        float liveRms = ("paused".equals(state) || "muted".equals(state) || "error".equals(state))
                ? 0f
                : Math.max(callbackRms, serviceRms);

        // Faster attack when voice rises, smooth organic release when voice drops
        float alpha = (liveRms > smoothedLevel) ? 0.34f : 0.16f;
        smoothedLevel = smoothedLevel * (1f - alpha) + liveRms * alpha;

        int primaryColor;
        int brightBarColor;
        switch (state) {
            case "speaking":
            case "connecting":
                primaryColor = Color.parseColor("#0A84FF");
                brightBarColor = Color.parseColor("#BAE6FD");
                break;
            case "analyzing":
            case "reconnecting":
                primaryColor = Color.parseColor("#FF9F0A");
                brightBarColor = Color.parseColor("#FDE68A");
                break;
            case "paused":
            case "muted":
                primaryColor = Color.parseColor("#8E8E93");
                brightBarColor = Color.parseColor("#A1A1AA");
                break;
            case "error":
                primaryColor = Color.parseColor("#FF453A");
                brightBarColor = Color.parseColor("#FCA5A5");
                break;
            default: // listening
                primaryColor = Color.parseColor("#28D763");
                brightBarColor = Color.parseColor("#BBF7D0");
                break;
        }

        boolean stillState = "paused".equals(state) || "error".equals(state);
        boolean dimmedState = stillState || "muted".equals(state);

        // Subtle idle breathing + reactive ring expansion on live audio
        float breathe = stillState
                ? 0f
                : ((float) Math.sin(t * 2.4f) * 0.022f + smoothedLevel * 0.055f);
        float outerRadius = maxRadius * (0.95f + breathe);
        float midRadius = maxRadius * (0.82f + breathe * 0.7f);
        float coreRadius = maxRadius * 0.69f;

        outerRingPaint.setColor(primaryColor);
        outerRingPaint.setAlpha(dimmedState ? 28 : (int) Math.min(95, 45 + smoothedLevel * 45));
        canvas.drawCircle(cx, cy, outerRadius, outerRingPaint);

        midRingPaint.setColor(primaryColor);
        midRingPaint.setAlpha(dimmedState ? 52 : (int) Math.min(155, 90 + smoothedLevel * 55));
        canvas.drawCircle(cx, cy, midRadius, midRingPaint);

        updateCoreGradient(cx, cy, coreRadius);
        canvas.drawCircle(cx, cy, coreRadius, coreFillPaint);

        coreBorderPaint.setColor(primaryColor);
        coreBorderPaint.setAlpha(dimmedState ? 80 : 145);
        canvas.drawCircle(cx, cy, coreRadius, coreBorderPaint);

        // 15 vertical rounded waveform bars inside the orb core (matching production Vocl)
        int barCount = BASE_BAR_WEIGHTS.length;
        float barWidth = 3.5f * density;
        float barGap = 4.6f * density;
        float totalBarsWidth = barCount * barWidth + (barCount - 1) * barGap;
        float startX = cx - totalBarsWidth * 0.5f;
        float maxBarHeight = coreRadius * 0.88f;
        float minBarHeight = 8f * density;

        float speed = "speaking".equals(state) ? 6.4f
                : ("analyzing".equals(state) ? 7.5f
                : ("connecting".equals(state) ? 3.0f : 3.8f));

        for (int i = 0; i < barCount; i++) {
            float baseWeight = BASE_BAR_WEIGHTS[i];
            float wave;
            float ampBoost;
            if (stillState) {
                wave = 0.34f;
                ampBoost = 1.0f;
            } else if ("muted".equals(state)) {
                wave = 0.36f + 0.06f * (float) Math.sin(t * 2.0f + i * 0.45f);
                ampBoost = 1.0f;
            } else {
                // Blend subtle idle breathing wave into energetic voice-reactive wave
                float idleWave = 0.52f + 0.18f * (float) Math.sin(t * speed + i * 0.55f);
                float activeWave = 0.72f + 0.28f * (float) Math.sin(t * (speed * 1.15f) + i * 0.62f);
                float energyMix = Math.min(1f, smoothedLevel * 2.2f);
                wave = idleWave * (1f - energyMix) + activeWave * energyMix;
                ampBoost = 1.0f + smoothedLevel * 0.90f;
            }

            float barH = Math.max(minBarHeight, Math.min(maxBarHeight, maxBarHeight * baseWeight * wave * ampBoost));
            float left = startX + i * (barWidth + barGap);
            float top = cy - barH * 0.5f;
            barRect.set(left, top, left + barWidth, top + barH);

            int distFromCenter = Math.abs(i - barCount / 2);
            if (distFromCenter <= 1) {
                barPaint.setColor(dimmedState ? brightBarColor : Color.WHITE);
            } else if (distFromCenter <= 3) {
                barPaint.setColor(brightBarColor);
            } else {
                barPaint.setColor(primaryColor);
            }
            barPaint.setAlpha(dimmedState ? 150 : 255);
            canvas.drawRoundRect(barRect, barWidth * 0.5f, barWidth * 0.5f, barPaint);
        }

        if (attached && isAnimatingState()) {
            postInvalidateOnAnimation();
        }
    }
}
