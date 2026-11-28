package com.vocl.hackathon.ui;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.util.AttributeSet;
import android.view.View;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

/**
 * Concentric pulsing OLED voice orb reacting to mic/AI amplitude and session state.
 */
public class VoiceOrbView extends View {

    private final Paint outerRingPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint midRingPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint coreFillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint coreStrokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);

    private int accentColor = Color.parseColor("#9AB8FF");
    private float targetAmplitude = 0f;
    private float smoothAmplitude = 0f;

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
        outerRingPaint.setStyle(Paint.Style.STROKE);
        outerRingPaint.setStrokeWidth(4f);

        midRingPaint.setStyle(Paint.Style.STROKE);
        midRingPaint.setStrokeWidth(4f);

        coreFillPaint.setStyle(Paint.Style.FILL);
        coreFillPaint.setColor(Color.parseColor("#0C0C0E"));

        coreStrokePaint.setStyle(Paint.Style.STROKE);
        coreStrokePaint.setStrokeWidth(4f);
    }

    public void setAccentColor(int color) {
        this.accentColor = color;
        invalidate();
    }

    public void setAmplitude(float amp) {
        this.targetAmplitude = Math.max(0f, Math.min(1f, amp));
        // Drive 60fps animation loop only while amplitude is non-zero
        if (targetAmplitude > 0.001f || smoothAmplitude > 0.001f) {
            postInvalidateOnAnimation();
        } else {
            invalidate();
        }
    }

    @Override
    protected void onDraw(@NonNull Canvas canvas) {
        super.onDraw(canvas);
        // Smooth exponential interpolation toward target (60fps-friendly)
        smoothAmplitude = smoothAmplitude * 0.65f + targetAmplitude * 0.35f;

        float cx = getWidth() / 2f;
        float cy = getHeight() / 2f;
        float minDim = Math.min(getWidth(), getHeight());

        float baseOuter = minDim * 0.36f;
        float baseMid = minDim * 0.29f;
        float coreRadius = minDim * 0.22f;

        float outerRadius = baseOuter + (minDim * 0.12f * smoothAmplitude);
        float midRadius = baseMid + (minDim * 0.06f * smoothAmplitude);

        outerRingPaint.setColor(withAlpha(accentColor, 72));
        midRingPaint.setColor(withAlpha(accentColor, 145));
        coreStrokePaint.setColor(accentColor);

        canvas.drawCircle(cx, cy, outerRadius, outerRingPaint);
        canvas.drawCircle(cx, cy, midRadius, midRingPaint);
        canvas.drawCircle(cx, cy, coreRadius, coreFillPaint);
        canvas.drawCircle(cx, cy, coreRadius, coreStrokePaint);

        // Keep animating toward target while there's visible movement
        if (Math.abs(smoothAmplitude - targetAmplitude) > 0.001f || targetAmplitude > 0.001f) {
            postInvalidateOnAnimation();
        }
    }

    private static int withAlpha(int color, int alpha) {
        return Color.argb(alpha, Color.red(color), Color.green(color), Color.blue(color));
    }
}
