package com.vocl.hackathon.network;

import android.net.Uri;
import android.util.Base64;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.vocl.hackathon.model.Models;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okio.ByteString;

/**
 * Direct OkHttp WebSocket client to Gemini Live v1alpha using ephemeral access_token.
 * Mirrors web/src/lib/geminiLive.ts 1:1:
 * - Uses exact wsUrl returned by /api/session/start (v1alpha BidiGenerateContentConstrained).
 * - Handles BOTH text AND binary (ByteString) WebSocket frames from Gemini Live.
 * - Sends hidden opening turn on setupComplete so Gemini speaks first.
 * - Relays evaluate_approach tool calls to Worker and always returns a toolResponse.
 * - Surfaces exact HTTP/WebSocket errors to the UI instead of hanging on "Connecting...".
 */
public class GeminiLiveSocket {

    private static final String GEMINI_LIVE_WS_BASE =
            "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained";
    private static final long MAX_WS_QUEUE_BYTES = 64L * 1024L;

    public interface Listener {
        void onReady();
        void onStateChange(Models.LiveSessionState state);
        void onPcm24kAudio(byte[] pcmBytes);
        void onInterrupted();
        void onCaptionUpdate(String caption);
        void onError(String message);
    }

    private final Models.StartSessionResponse session;
    private final ExecutorService ioExecutor;
    private final Listener listener;

    private WebSocket webSocket;
    private final AtomicBoolean setupDone = new AtomicBoolean(false);
    private final AtomicBoolean closed = new AtomicBoolean(false);
    private final AtomicBoolean analyzing = new AtomicBoolean(false);
    private volatile String resumptionHandle = null;

    private final List<Models.TranscriptTurn> transcript =
            Collections.synchronizedList(new ArrayList<>());

    private final Object captionLock = new Object();
    private String currentCaption = "";
    private boolean captionTurnEnded = false;

    private long connectStartMs = 0L;
    private long connectLatencyMs = 0L;
    private final AtomicInteger bargeInCount = new AtomicInteger(0);
    private final AtomicInteger toolCallCount = new AtomicInteger(0);
    private final AtomicInteger hintsTriggered = new AtomicInteger(0);
    private final AtomicInteger audioChunksSent = new AtomicInteger(0);
    private final AtomicInteger audioChunksReceived = new AtomicInteger(0);

    public GeminiLiveSocket(
            Models.StartSessionResponse session,
            ExecutorService ioExecutor,
            Listener listener
    ) {
        this.session = session;
        this.ioExecutor = ioExecutor;
        this.listener = listener;
    }

    public void connect() {
        connectStartMs = System.currentTimeMillis();
        listener.onStateChange(Models.LiveSessionState.CONNECTING);

        String targetUrl = (session.wsUrl != null && !session.wsUrl.trim().isEmpty())
                ? session.wsUrl.trim()
                : GEMINI_LIVE_WS_BASE + "?access_token=" + Uri.encode(session.ephemeralToken != null ? session.ephemeralToken : "");

        Request req = new Request.Builder()
                .url(targetUrl)
                .build();

        webSocket = WorkerApiClient.HTTP_CLIENT.newWebSocket(req, new WebSocketListener() {
            @Override
            public void onOpen(@NonNull WebSocket ws, @NonNull Response response) {
                connectLatencyMs = System.currentTimeMillis() - connectStartMs;
                sendSetupMessage(ws, null);
            }

            @Override
            public void onMessage(@NonNull WebSocket ws, @NonNull String text) {
                handleServerText(text);
            }

            @Override
            public void onMessage(@NonNull WebSocket ws, @NonNull ByteString bytes) {
                // Critical: Gemini Live sends JSON payloads as binary WebSocket frames.
                handleServerText(bytes.utf8());
            }

            @Override
            public void onClosing(@NonNull WebSocket ws, int code, @NonNull String reason) {
                ws.close(1000, null);
                if (!closed.get() && code != 1000) {
                    String msg = (reason != null && !reason.trim().isEmpty())
                            ? "Live session closing (" + code + "): " + reason
                            : "Live session closed unexpectedly (" + code + ")";
                    listener.onError(msg);
                    listener.onStateChange(Models.LiveSessionState.ERROR);
                }
            }

            @Override
            public void onClosed(@NonNull WebSocket ws, int code, @NonNull String reason) {
                if (!closed.get() && code != 1000) {
                    String msg = (reason != null && !reason.trim().isEmpty())
                            ? "Live session closed (" + code + "): " + reason
                            : "Live session closed (" + code + ")";
                    listener.onError(msg);
                    listener.onStateChange(Models.LiveSessionState.ERROR);
                }
            }

            @Override
            public void onFailure(@NonNull WebSocket ws, @NonNull Throwable t, @Nullable Response response) {
                if (!closed.get()) {
                    StringBuilder sb = new StringBuilder();
                    if (response != null) {
                        sb.append("HTTP ").append(response.code());
                        if (response.message() != null && !response.message().isEmpty()) {
                            sb.append(" ").append(response.message());
                        }
                        try {
                            if (response.body() != null) {
                                String body = response.body().string();
                                if (!body.trim().isEmpty()) {
                                    sb.append(" — ").append(body.trim().substring(0, Math.min(140, body.trim().length())));
                                }
                            }
                        } catch (Exception ignored) {}
                    } else if (t.getMessage() != null && !t.getMessage().isEmpty()) {
                        sb.append(t.getMessage());
                    } else {
                        sb.append("Live voice connection failed (").append(t.getClass().getSimpleName()).append(")");
                    }
                    listener.onError(sb.toString());
                    listener.onStateChange(Models.LiveSessionState.ERROR);
                }
            }
        });
    }

    private void sendSetupMessage(WebSocket ws, @Nullable String resumeHandle) {
        try {
            JSONObject setup = new JSONObject();
            setup.put("model", "models/" + session.liveModel);

            JSONObject genCfg = new JSONObject();
            genCfg.put("responseModalities", new JSONArray().put("AUDIO"));
            setup.put("generationConfig", genCfg);

            JSONObject sysInstr = new JSONObject();
            sysInstr.put("parts", new JSONArray().put(new JSONObject().put("text", session.systemInstruction)));
            setup.put("systemInstruction", sysInstr);

            setup.put("inputAudioTranscription", new JSONObject());
            setup.put("outputAudioTranscription", new JSONObject());
            setup.put("contextWindowCompression",
                    new JSONObject().put("slidingWindow", new JSONObject()));

            JSONObject resumption = new JSONObject();
            if (resumeHandle != null && !resumeHandle.isEmpty()) {
                resumption.put("handle", resumeHandle);
            }
            setup.put("sessionResumption", resumption);

            JSONObject vad = new JSONObject();
            vad.put("disabled", false);
            vad.put("startOfSpeechSensitivity", "START_SENSITIVITY_HIGH");

            JSONObject realtimeInputConfig = new JSONObject();
            realtimeInputConfig.put("automaticActivityDetection", vad);
            realtimeInputConfig.put("activityHandling", "START_OF_ACTIVITY_INTERRUPTS");
            setup.put("realtimeInputConfig", realtimeInputConfig);

            JSONObject toolGroup = new JSONObject();
            toolGroup.put("functionDeclarations", session.toolDeclarations);
            setup.put("tools", new JSONArray().put(toolGroup));

            JSONObject root = new JSONObject();
            root.put("setup", setup);
            ws.send(root.toString());
        } catch (Exception e) {
            listener.onError("Failed to send live setup: " + e.getMessage());
            listener.onStateChange(Models.LiveSessionState.ERROR);
        }
    }

    public void sendPcm16kChunk(byte[] pcmBytes) {
        if (closed.get() || !setupDone.get() || webSocket == null) return;
        if (webSocket.queueSize() > MAX_WS_QUEUE_BYTES) {
            return; // Backpressure guard on fluctuating mobile networks
        }
        try {
            String b64 = Base64.encodeToString(pcmBytes, Base64.NO_WRAP);
            JSONObject audio = new JSONObject();
            audio.put("mimeType", "audio/pcm;rate=16000");
            audio.put("data", b64);

            JSONObject realtime = new JSONObject();
            realtime.put("audio", audio);

            JSONObject root = new JSONObject();
            root.put("realtimeInput", realtime);

            audioChunksSent.incrementAndGet();
            webSocket.send(root.toString());
        } catch (Exception ignored) {}
    }

    public void requestHint() {
        hintsTriggered.incrementAndGet();
        listener.onInterrupted();
        sendClientText(
                "I am stuck. Please give me one short, gentle Socratic hint without revealing the full answer."
        );
    }

    public void sendResumePrompt() {
        sendClientText(
                "I just resumed the interview after a short pause. Acknowledge briefly in 1 short sentence and prompt me from where we left off."
        );
    }

    private void sendClientText(String text) {
        if (webSocket == null || closed.get()) return;
        try {
            JSONObject turn = new JSONObject();
            turn.put("role", "user");
            turn.put("parts", new JSONArray().put(new JSONObject().put("text", text)));

            JSONObject clientContent = new JSONObject();
            clientContent.put("turns", new JSONArray().put(turn));
            clientContent.put("turnComplete", true);

            JSONObject root = new JSONObject();
            root.put("clientContent", clientContent);
            webSocket.send(root.toString());
        } catch (Exception ignored) {}
    }

    private void handleServerText(String raw) {
        if (raw == null || raw.isEmpty() || closed.get()) return;
        try {
            JSONObject root = new JSONObject(raw);

            JSONObject resumptionUpdate = root.optJSONObject("sessionResumptionUpdate");
            if (resumptionUpdate != null) {
                String handle = resumptionUpdate.optString("newHandle", "");
                if (!handle.isEmpty()) {
                    resumptionHandle = handle;
                }
            }

            if (root.has("setupComplete") && setupDone.compareAndSet(false, true)) {
                listener.onStateChange(Models.LiveSessionState.LISTENING);
                // Stream 16 kHz mic audio immediately from setupComplete so user can barge in during greeting
                listener.onReady();
                sendClientText(
                        "Start the interview now. Greet me briefly in 1 sentence and state the problem clearly."
                );
                return;
            }

            JSONObject sc = root.optJSONObject("serverContent");
            if (sc != null) {
                if (sc.optBoolean("interrupted", false)) {
                    bargeInCount.incrementAndGet();
                    synchronized (captionLock) {
                        if (!currentCaption.isEmpty()) {
                            captionTurnEnded = true;
                        }
                    }
                    listener.onInterrupted();
                    if (!analyzing.get()) {
                        listener.onStateChange(Models.LiveSessionState.LISTENING);
                    }
                }

                JSONObject inTrans = sc.optJSONObject("inputTranscription");
                if (inTrans != null) {
                    appendTranscript("user", inTrans.optString("text", ""));
                }

                JSONObject outTrans = sc.optJSONObject("outputTranscription");
                if (outTrans != null) {
                    String outText = outTrans.optString("text", "");
                    appendTranscript("model", outText);
                    updateLiveCaption(outText);
                }

                JSONObject modelTurn = sc.optJSONObject("modelTurn");
                if (modelTurn != null) {
                    JSONArray parts = modelTurn.optJSONArray("parts");
                    if (parts != null) {
                        for (int i = 0; i < parts.length(); i++) {
                            JSONObject part = parts.optJSONObject(i);
                            if (part == null) continue;
                            JSONObject inline = part.optJSONObject("inlineData");
                            if (inline == null) continue;
                            String b64 = inline.optString("data", "");
                            if (!b64.isEmpty()) {
                                audioChunksReceived.incrementAndGet();
                                if (!analyzing.get()) {
                                    listener.onStateChange(Models.LiveSessionState.SPEAKING);
                                }
                                byte[] decoded = Base64.decode(b64, Base64.DEFAULT);
                                listener.onPcm24kAudio(decoded);
                            }
                        }
                    }
                }

                if (sc.optBoolean("turnComplete", false)) {
                    synchronized (captionLock) {
                        if (!currentCaption.isEmpty()) {
                            captionTurnEnded = true;
                        }
                    }
                    if (!analyzing.get()) {
                        listener.onStateChange(Models.LiveSessionState.LISTENING);
                    }
                }
            }

            JSONObject toolCall = root.optJSONObject("toolCall");
            if (toolCall != null) {
                JSONArray calls = toolCall.optJSONArray("functionCalls");
                if (calls != null && calls.length() > 0) {
                    handleToolCalls(calls);
                }
            }
        } catch (Exception ignored) {}
    }

    /**
     * Non-blocking tool call handler: fires relay asynchronously so mic streaming
     * and AI audio playback continue uninterrupted. Sends toolResponse with
     * scheduling: "WHEN_IDLE" so Gemini weaves the verdict at a natural pause.
     * Falls back after 6 seconds if relay hasn't resolved.
     */
    private void handleToolCalls(JSONArray calls) {
        // Do NOT set analyzing or change state — keep conversation flowing

        for (int i = 0; i < calls.length(); i++) {
            JSONObject call = calls.optJSONObject(i);
            if (call == null) continue;
            String callId = call.optString("id", "");
            String callName = call.optString("name", "");
            JSONObject callArgs = call.optJSONObject("args");
            if (callId.isEmpty() || callName.isEmpty()) continue;

            toolCallCount.incrementAndGet();
            final String fCallId = callId;
            final String fCallName = callName;
            final AtomicBoolean resolved = new AtomicBoolean(false);

            // 6-second timeout fallback
            android.os.Handler mainHandler = new android.os.Handler(android.os.Looper.getMainLooper());
            mainHandler.postDelayed(() -> {
                if (resolved.compareAndSet(false, true)) {
                    try {
                        JSONObject timeoutResp = new JSONObject().put("status", "timeout");
                        sendToolResponse(fCallId, fCallName, timeoutResp);
                    } catch (Exception ignored) {}
                }
            }, 6000);

            ioExecutor.execute(() -> {
                JSONObject respWrapper = new JSONObject();
                try {
                    JSONObject verdict = WorkerApiClient.relayToolCall(
                            session.sessionId,
                            session.problem.id,
                            fCallName,
                            callArgs
                    );
                    respWrapper.put("output", verdict);
                } catch (Exception e) {
                    try {
                        respWrapper.put("status", "unavailable");
                        respWrapper.put("error", e.getMessage() != null ? e.getMessage() : "Evaluation unavailable");
                    } catch (Exception ignored) {}
                }

                if (resolved.compareAndSet(false, true)) {
                    mainHandler.removeCallbacksAndMessages(null);
                    sendToolResponse(fCallId, fCallName, respWrapper);
                }
            });
        }
    }

    private void sendToolResponse(String id, String name, JSONObject response) {
        if (closed.get() || webSocket == null) return;
        try {
            JSONObject item = new JSONObject();
            item.put("id", id);
            item.put("name", name);
            item.put("response", response);
            item.put("scheduling", "WHEN_IDLE");

            JSONObject inner = new JSONObject();
            inner.put("functionResponses", new JSONArray().put(item));

            JSONObject root = new JSONObject();
            root.put("toolResponse", inner);
            webSocket.send(root.toString());
        } catch (Exception ignored) {}
    }

    private void updateLiveCaption(String chunk) {
        if (chunk == null) return;
        String cleaned = chunk.replaceAll("\\s+", " ").trim();
        if (cleaned.isEmpty()) return;

        String latest;
        synchronized (captionLock) {
            if (captionTurnEnded) {
                currentCaption = cleaned;
                captionTurnEnded = false;
            } else {
                currentCaption = currentCaption.isEmpty()
                        ? cleaned
                        : (currentCaption + " " + cleaned).replaceAll("\\s+", " ").trim();
            }
            latest = currentCaption;
        }
        listener.onCaptionUpdate(latest);
    }

    private void appendTranscript(String role, String chunk) {
        if (chunk == null) return;
        String cleaned = chunk.trim();
        if (cleaned.isEmpty()) return;

        synchronized (transcript) {
            if (!transcript.isEmpty()) {
                Models.TranscriptTurn last = transcript.get(transcript.size() - 1);
                if (role.equals(last.role)) {
                    last.text = (last.text + " " + cleaned).replaceAll("\\s+", " ").trim();
                    return;
                }
            }
            transcript.add(new Models.TranscriptTurn(role, cleaned, System.currentTimeMillis()));
        }
    }

    public List<Models.TranscriptTurn> getTranscriptSnapshot() {
        synchronized (transcript) {
            return new ArrayList<>(transcript);
        }
    }

    public Models.ClientTelemetry getTelemetry() {
        Models.ClientTelemetry t = new Models.ClientTelemetry();
        t.connectLatencyMs = connectLatencyMs;
        t.bargeInCount = bargeInCount.get();
        t.toolCallCount = toolCallCount.get();
        t.hintsTriggered = hintsTriggered.get();
        t.audioChunksSent = audioChunksSent.get();
        t.audioChunksReceived = audioChunksReceived.get();
        t.pocketModeService = true;
        return t;
    }

    public void close() {
        if (!closed.compareAndSet(false, true)) return;
        if (webSocket != null) {
            try {
                webSocket.close(1000, "Session ended by user");
            } catch (Exception ignored) {}
            webSocket = null;
        }
    }
}
