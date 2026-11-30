package com.vocl.hackathon.service;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;

import com.vocl.hackathon.LiveInterviewActivity;
import com.vocl.hackathon.R;
import com.vocl.hackathon.audio.OpusFileRecorder;
import com.vocl.hackathon.audio.VoiceAudioEngine;
import com.vocl.hackathon.data.LocalHistoryStore;
import com.vocl.hackathon.model.Models;
import com.vocl.hackathon.network.GeminiLiveSocket;
import com.vocl.hackathon.network.WorkerApiClient;

import org.json.JSONObject;

import java.io.File;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArraySet;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

/**
 * True Pocket Mode Foreground Service (FOREGROUND_SERVICE_TYPE_MICROPHONE + PARTIAL_WAKE_LOCK).
 * Keeps microphone capture, Bluetooth/earphone audio routing, and Gemini Live WebSocket alive
 * even when the user locks their phone screen and puts it in their pocket.
 */
public class PocketModeForegroundService extends Service {

    public static final String ACTION_START = "com.vocl.hackathon.ACTION_START";
    public static final String ACTION_TOGGLE_MUTE = "com.vocl.hackathon.ACTION_TOGGLE_MUTE";
    public static final String ACTION_TOGGLE_PAUSE = "com.vocl.hackathon.ACTION_TOGGLE_PAUSE";
    public static final String ACTION_ASK_HINT = "com.vocl.hackathon.ACTION_ASK_HINT";
    public static final String ACTION_END_AND_GRADE = "com.vocl.hackathon.ACTION_END_AND_GRADE";
    public static final String EXTRA_PROBLEM_JSON = "extra_problem_json";

    private static final String CHANNEL_ID = "vocl_pocket_mode_channel";
    private static final int NOTIFICATION_ID = 4201;

    public interface SnapshotListener {
        void onSnapshot(Models.PocketSessionSnapshot snapshot);
    }

    public interface AmplitudeListener {
        void onAmplitude(float amplitude);
    }

    public static final class Store {
        private static final Handler MAIN = new Handler(Looper.getMainLooper());
        private static final Set<SnapshotListener> LISTENERS = new CopyOnWriteArraySet<>();
        private static final Set<AmplitudeListener> AMPLITUDE_LISTENERS = new CopyOnWriteArraySet<>();
        private static volatile Models.PocketSessionSnapshot current = Models.PocketSessionSnapshot.idle();
        private static volatile float liveAmplitude = 0f;
        private static volatile long liveAmplitudeUpdatedAtMs = 0L;

        public static Models.PocketSessionSnapshot get() {
            return current;
        }

        public static float getLiveAmplitude() {
            Models.PocketSessionSnapshot snap = current;
            if (snap == null
                    || snap.state == Models.LiveSessionState.IDLE
                    || snap.state == Models.LiveSessionState.PAUSED
                    || snap.state == Models.LiveSessionState.ENDING
                    || snap.state == Models.LiveSessionState.COMPLETED
                    || snap.state == Models.LiveSessionState.ERROR) {
                return 0f;
            }
            if (SystemClock.uptimeMillis() - liveAmplitudeUpdatedAtMs > 280L) {
                return 0f;
            }
            return liveAmplitude;
        }

        public static void addListener(SnapshotListener listener) {
            LISTENERS.add(listener);
            MAIN.post(() -> listener.onSnapshot(current));
        }

        public static void removeListener(SnapshotListener listener) {
            LISTENERS.remove(listener);
        }

        public static void addAmplitudeListener(AmplitudeListener listener) {
            AMPLITUDE_LISTENERS.add(listener);
            float level = getLiveAmplitude();
            MAIN.post(() -> listener.onAmplitude(level));
        }

        public static void removeAmplitudeListener(AmplitudeListener listener) {
            AMPLITUDE_LISTENERS.remove(listener);
        }

        public static void reset() {
            updateLiveAmplitude(0f);
            publish(Models.PocketSessionSnapshot.idle());
        }

        static void updateLiveAmplitude(float level) {
            float clamped = Math.max(0f, Math.min(1f, level));
            liveAmplitude = clamped;
            liveAmplitudeUpdatedAtMs = SystemClock.uptimeMillis();
            if (!AMPLITUDE_LISTENERS.isEmpty()) {
                MAIN.post(() -> {
                    for (AmplitudeListener l : AMPLITUDE_LISTENERS) {
                        l.onAmplitude(clamped);
                    }
                });
            }
        }

        static void publish(Models.PocketSessionSnapshot next) {
            current = next;
            MAIN.post(() -> {
                for (SnapshotListener l : LISTENERS) {
                    l.onSnapshot(next);
                }
            });
        }
    }

    public static void startDrill(Context context, Models.Problem problem) {
        Store.publish(new Models.PocketSessionSnapshot(
                problem,
                Models.LiveSessionState.CONNECTING,
                0,
                0f,
                false,
                null,
                null
        ));
        Intent intent = new Intent(context, PocketModeForegroundService.class);
        intent.setAction(ACTION_START);
        try {
            intent.putExtra(EXTRA_PROBLEM_JSON, problem.toJson().toString());
        } catch (Exception ignored) {}

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(intent);
        } else {
            context.startService(intent);
        }
    }

    public static void sendAction(Context context, String action) {
        Intent intent = new Intent(context, PocketModeForegroundService.class);
        intent.setAction(action);
        context.startService(intent);
    }

    private final ExecutorService ioExecutor = Executors.newCachedThreadPool();
    private final ScheduledExecutorService timerExecutor = Executors.newSingleThreadScheduledExecutor();
    private ScheduledFuture<?> timerTask;

    private PowerManager.WakeLock wakeLock;
    private VoiceAudioEngine audioEngine;
    private OpusFileRecorder opusRecorder;
    private GeminiLiveSocket liveSocket;
    private Models.StartSessionResponse sessionMeta;
    private volatile String activeDrillTitle = "Live Vocl Drill";
    private volatile long sessionStartWallClockMs = 0L;

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || intent.getAction() == null) {
            return START_NOT_STICKY;
        }

        switch (intent.getAction()) {
            case ACTION_START: {
                String probJson = intent.getStringExtra(EXTRA_PROBLEM_JSON);
                if (probJson == null) return START_NOT_STICKY;
                try {
                    cleanupResources();
                    Models.Problem problem = Models.Problem.fromJson(new JSONObject(probJson));
                    activeDrillTitle = (problem.title != null && !problem.title.trim().isEmpty())
                            ? problem.title.trim()
                            : "Live Vocl Drill";
                    sessionStartWallClockMs = System.currentTimeMillis();
                    promoteToForeground(activeDrillTitle);
                    acquireWakeLock();
                    startLiveSession(problem);
                } catch (Exception e) {
                    updateError("Invalid problem payload");
                    stopSelf();
                }
                break;
            }
            case ACTION_TOGGLE_MUTE:
                toggleMute();
                break;
            case ACTION_TOGGLE_PAUSE:
                togglePause();
                break;
            case ACTION_ASK_HINT:
                if (liveSocket != null) {
                    liveSocket.requestHint();
                }
                break;
            case ACTION_END_AND_GRADE:
                endAndGradeSession();
                break;
        }

        return START_NOT_STICKY;
    }

    private Notification buildNotification(String drillTitle, String subtitle) {
        Intent openIntent = new Intent(this, LiveInterviewActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pendingIntent = PendingIntent.getActivity(
                this,
                101,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        long whenMs = sessionStartWallClockMs > 0L ? sessionStartWallClockMs : System.currentTimeMillis();
        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle(drillTitle)
                .setContentText(subtitle)
                .setSmallIcon(R.drawable.ic_vocl_mark)
                .setOngoing(true)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setUsesChronometer(true)
                .setShowWhen(true)
                .setWhen(whenMs)
                .setContentIntent(pendingIntent)
                .build();
    }

    private void promoteToForeground(String drillTitle) {
        Notification notification = buildNotification(
                drillTitle,
                "Live voice drill in progress · Tap to return"
        );

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void updateOngoingNotification(String subtitle) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) {
            nm.notify(NOTIFICATION_ID, buildNotification(activeDrillTitle, subtitle));
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "Vocl Pocket Mode",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Keeps your hands-free technical interview active while screen is locked.");
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) {
                nm.createNotificationChannel(channel);
            }
        }
    }

    private void acquireWakeLock() {
        if (wakeLock != null && wakeLock.isHeld()) return;
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Vocl::PocketModeWakeLock");
            wakeLock.acquire(30 * 60 * 1000L);
        }
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {}
        wakeLock = null;
    }

    private void startLiveSession(Models.Problem problem) {
        ioExecutor.execute(() -> {
            try {
                Models.StartSessionResponse meta = WorkerApiClient.startSession(getApplicationContext(), problem.id);
                sessionMeta = meta;

                audioEngine = new VoiceAudioEngine(
                        getApplicationContext(),
                        (chunk, level) -> {
                            if (liveSocket != null) {
                                liveSocket.sendPcm16kChunk(chunk);
                            }
                            Models.PocketSessionSnapshot snap = Store.get();
                            if (!snap.muted
                                    && snap.state != Models.LiveSessionState.SPEAKING
                                    && snap.state != Models.LiveSessionState.PAUSED) {
                                Store.updateLiveAmplitude(level);
                            }
                        },
                        level -> {
                            Models.PocketSessionSnapshot snap = Store.get();
                            if (snap.state != Models.LiveSessionState.PAUSED) {
                                Store.updateLiveAmplitude(level);
                            }
                        },
                        () -> {
                            Models.PocketSessionSnapshot snap = Store.get();
                            if (snap.state != Models.LiveSessionState.PAUSED
                                    && snap.state != Models.LiveSessionState.ENDING) {
                                togglePause();
                            }
                        }
                );

                opusRecorder = new OpusFileRecorder(getApplicationContext());

                liveSocket = new GeminiLiveSocket(
                        meta,
                        ioExecutor,
                        new GeminiLiveSocket.Listener() {
                            @Override
                            public void onReady() {
                                if (audioEngine != null) audioEngine.start();
                                if (opusRecorder != null) opusRecorder.start(meta.sessionId);
                                startTimer();
                            }

                            @Override
                            public void onStateChange(Models.LiveSessionState state) {
                                Models.PocketSessionSnapshot snap = Store.get();
                                Store.publish(new Models.PocketSessionSnapshot(
                                        snap.activeProblem,
                                        state,
                                        snap.elapsedSec,
                                        snap.amplitude,
                                        snap.muted,
                                        snap.error,
                                        snap.scorecard,
                                        snap.liveCaption
                                ));
                            }

                            @Override
                            public void onPcm24kAudio(byte[] pcmBytes) {
                                if (audioEngine != null) {
                                    audioEngine.enqueuePcm24k(pcmBytes);
                                }
                            }

                            @Override
                            public void onInterrupted() {
                                Store.updateLiveAmplitude(0f);
                                if (audioEngine != null) {
                                    audioEngine.flushPlayback();
                                }
                            }

                            @Override
                            public void onCaptionUpdate(String caption) {
                                Models.PocketSessionSnapshot snap = Store.get();
                                Store.publish(new Models.PocketSessionSnapshot(
                                        snap.activeProblem,
                                        snap.state,
                                        snap.elapsedSec,
                                        snap.amplitude,
                                        snap.muted,
                                        snap.error,
                                        snap.scorecard,
                                        caption
                                ));
                            }

                            @Override
                            public void onError(String message) {
                                updateError(message);
                            }
                        }
                );
                liveSocket.connect();
            } catch (Exception e) {
                updateError(e.getMessage() != null ? e.getMessage() : "Unable to connect to Vocl Worker");
                cleanupResources();
                stopForeground(STOP_FOREGROUND_REMOVE);
                stopSelf();
            }
        });
    }

    private void startTimer() {
        if (timerTask != null) timerTask.cancel(false);
        timerTask = timerExecutor.scheduleAtFixedRate(() -> {
            Models.PocketSessionSnapshot snap = Store.get();
            if (snap.state == Models.LiveSessionState.PAUSED) return;
            int nextElapsed = snap.elapsedSec + 1;
            Store.publish(new Models.PocketSessionSnapshot(
                    snap.activeProblem,
                    snap.state,
                    nextElapsed,
                    snap.amplitude,
                    snap.muted,
                    snap.error,
                    snap.scorecard,
                    snap.liveCaption
            ));
            Models.StartSessionResponse meta = sessionMeta;
            if (meta != null
                    && meta.quota != null
                    && !meta.quota.isUnlimited
                    && meta.quota.remainingSeconds != null
                    && nextElapsed >= meta.quota.remainingSeconds) {
                endAndGradeSession();
            }
        }, 1, 1, TimeUnit.SECONDS);
    }

    private void togglePause() {
        Models.PocketSessionSnapshot snap = Store.get();
        if (snap.state == Models.LiveSessionState.ENDING || snap.state == Models.LiveSessionState.CONNECTING) {
            return;
        }
        boolean nextPaused = snap.state != Models.LiveSessionState.PAUSED;
        if (audioEngine != null) {
            if (nextPaused) {
                audioEngine.setMuted(true);
                audioEngine.flushPlayback();
            } else {
                audioEngine.setMuted(snap.muted);
                if (liveSocket != null) {
                    liveSocket.sendResumePrompt();
                }
            }
        }
        if (nextPaused) {
            Store.updateLiveAmplitude(0f);
        }
        updateOngoingNotification(nextPaused
                ? "Session paused · Tap to return"
                : "Live voice drill in progress · Tap to return");
        Store.publish(new Models.PocketSessionSnapshot(
                snap.activeProblem,
                nextPaused ? Models.LiveSessionState.PAUSED : Models.LiveSessionState.LISTENING,
                snap.elapsedSec,
                0f,
                snap.muted,
                snap.error,
                snap.scorecard,
                snap.liveCaption
        ));
    }

    private void toggleMute() {
        Models.PocketSessionSnapshot snap = Store.get();
        boolean nextMuted = !snap.muted;
        if (audioEngine != null) {
            audioEngine.setMuted(nextMuted);
        }
        if (nextMuted) {
            Store.updateLiveAmplitude(0f);
        }
        Store.publish(new Models.PocketSessionSnapshot(
                snap.activeProblem,
                snap.state,
                snap.elapsedSec,
                nextMuted ? 0f : snap.amplitude,
                nextMuted,
                snap.error,
                snap.scorecard,
                snap.liveCaption
        ));
    }

    private void endAndGradeSession() {
        Models.PocketSessionSnapshot snap = Store.get();
        if (snap.state == Models.LiveSessionState.ENDING) return;

        Store.publish(new Models.PocketSessionSnapshot(
                snap.activeProblem,
                Models.LiveSessionState.ENDING,
                snap.elapsedSec,
                0f,
                snap.muted,
                null,
                null
        ));

        ioExecutor.execute(() -> {
            if (timerTask != null) {
                timerTask.cancel(false);
                timerTask = null;
            }

            List<Models.TranscriptTurn> transcript = liveSocket != null
                    ? liveSocket.getTranscriptSnapshot()
                    : java.util.Collections.emptyList();
            Models.ClientTelemetry telemetry = liveSocket != null
                    ? liveSocket.getTelemetry()
                    : new Models.ClientTelemetry();
            Models.StartSessionResponse meta = sessionMeta;
            int durationSec = Store.get().elapsedSec;

            if (liveSocket != null) {
                liveSocket.close();
                liveSocket = null;
            }
            if (audioEngine != null) {
                audioEngine.stop();
                audioEngine = null;
            }

            File recordedFile = opusRecorder != null ? opusRecorder.stop() : null;
            String mimeType = opusRecorder != null ? opusRecorder.getMimeType() : "audio/ogg";
            opusRecorder = null;

            try {
                if (meta == null) {
                    throw new IllegalStateException("Session metadata unavailable");
                }

                boolean uploaded = WorkerApiClient.uploadRecordingDirectly(
                        recordedFile,
                        meta.uploadUrl,
                        meta.uploadToken,
                        mimeType
                );

                Models.AutopsyScorecard scorecard = WorkerApiClient.endSession(
                        getApplicationContext(),
                        meta.sessionId,
                        meta.problem.id,
                        durationSec,
                        transcript,
                        uploaded,
                        telemetry
                );

                Models.PocketSessionSnapshot latest = Store.get();
                LocalHistoryStore.save(getApplicationContext(), meta.sessionId, latest.activeProblem, scorecard, durationSec);
                Store.publish(new Models.PocketSessionSnapshot(
                        latest.activeProblem,
                        Models.LiveSessionState.COMPLETED,
                        durationSec,
                        0f,
                        false,
                        null,
                        scorecard
                ));
            } catch (Exception e) {
                updateError(e.getMessage() != null ? e.getMessage() : "Session grading failed");
            } finally {
                releaseWakeLock();
                stopForeground(STOP_FOREGROUND_REMOVE);
                stopSelf();
            }
        });
    }

    private void updateError(String message) {
        Models.PocketSessionSnapshot snap = Store.get();
        Store.publish(new Models.PocketSessionSnapshot(
                snap.activeProblem,
                Models.LiveSessionState.ERROR,
                snap.elapsedSec,
                0f,
                snap.muted,
                message,
                snap.scorecard
        ));
    }

    private void cleanupResources() {
        if (timerTask != null) {
            timerTask.cancel(false);
            timerTask = null;
        }
        if (liveSocket != null) {
            liveSocket.close();
            liveSocket = null;
        }
        if (audioEngine != null) {
            audioEngine.stop();
            audioEngine = null;
        }
        if (opusRecorder != null) {
            opusRecorder.stop();
            opusRecorder = null;
        }
        releaseWakeLock();
    }

    @Override
    public void onDestroy() {
        cleanupResources();
        timerExecutor.shutdownNow();
        ioExecutor.shutdownNow();
        super.onDestroy();
    }
}
