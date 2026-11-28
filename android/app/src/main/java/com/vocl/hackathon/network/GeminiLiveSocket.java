package com.vocl.hackathon.network;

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

/**
 * Direct OkHttp WebSocket client to Gemini Live v1beta using ephemeral access_token.
 * Streams 16 kHz PCM up, plays 24 kHz PCM down, relays evaluate_approach to Worker,
 * and flushes playback immediately on `interrupted` for natural barge-in.
 */
public class GeminiLiveSocket {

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

        Request req = new Request.Builder()
                .url(session.wsUrl)
                .build();

        webSocket = WorkerApiClient.HTTP_CLIENT.newWebSocket(req, new WebSocketListener() {
            @Override
            public void onOpen(@NonNull WebSocket ws, @NonNull Response response) {
                connectLatencyMs = System.currentTimeMillis() - connectStartMs;
                sendSetupMessage(ws);
            }

            @Override
            public void onMessage(@NonNull WebSocket ws, @NonNull String text) {
                handleServerText(text);
            }

            @Override
            public void onClosing(@NonNull WebSocket ws, int code, @NonNull String reason) {
                ws.close(1000, null);
            }

            @Override
            public void onClosed(@NonNull WebSocket ws, int code, @NonNull String reason) {
                if (!closed.get() && code != 1000) {
                    listener.onError(reason.isEmpty() ? "Live session closed (" + code + ")" : reason);
                    listener.onStateChange(Models.LiveSessionState.ERROR);
                }
            }

            @Override
            public void onFailure(@NonNull WebSocket ws, @NonNull Throwable t, @Nullable Response response) {
                if (!closed.get()) {
                    listener.onError(t.getMessage() != null ? t.getMessage() : "Live voice connection failed");
                    listener.onStateChange(Models.LiveSessionState.ERROR);
                }
            }
        });
    }

    private void sendSetupMessage(WebSocket ws) {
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

            JSONObject toolGroup = new JSONObject();
            toolGroup.put("functionDeclarations", session.toolDeclarations);
            setup.put("tools", new JSONArray().put(toolGroup));

            JSONObject root = new JSONObject();
            root.put("setup", setup);
            ws.send(root.toString());
        } catch (Exception e) {
            listener.onError("Failed to send live setup: " + e.getMessage());
        }
    }

    public void sendPcm16kChunk(byte[] pcmBytes) {
        if (closed.get() || !setupDone.get() || webSocket == null) return;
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
        try {
            JSONObject root = new JSONObject(raw);

            if (root.has("setupComplete") && setupDone.compareAndSet(false, true)) {
                listener.onStateChange(Models.LiveSessionState.LISTENING);
                // Send opening prompt BEFORE starting mic capture so room noise doesn't interrupt greeting
                sendClientText(
                        "Start the interview now. Greet me briefly in 1 sentence and state the problem clearly."
                );
                listener.onReady();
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

    private void handleToolCalls(JSONArray calls) {
        analyzing.set(true);
        listener.onStateChange(Models.LiveSessionState.ANALYZING);

        ioExecutor.execute(() -> {
            JSONArray responses = new JSONArray();
            for (int i = 0; i < calls.length(); i++) {
                JSONObject call = calls.optJSONObject(i);
                if (call == null) continue;
                String callId = call.optString("id", "");
                String callName = call.optString("name", "");
                JSONObject callArgs = call.optJSONObject("args");
                if (callId.isEmpty() || callName.isEmpty()) continue;

                toolCallCount.incrementAndGet();
                JSONObject respWrapper = new JSONObject();
                try {
                    JSONObject verdict = WorkerApiClient.relayToolCall(
                            session.sessionId,
                            session.problem.id,
                            callName,
                            callArgs
                    );
                    respWrapper.put("output", verdict);
                } catch (Exception e) {
                    try {
                        respWrapper.put("error", e.getMessage() != null ? e.getMessage() : "Evaluation unavailable");
                    } catch (Exception ignored) {}
                }

                try {
                    JSONObject item = new JSONObject();
                    item.put("id", callId);
                    item.put("name", callName);
                    item.put("response", respWrapper);
                    responses.put(item);
                } catch (Exception ignored) {}
            }

            if (!closed.get() && webSocket != null) {
                try {
                    JSONObject toolResp = new JSONObject();
                    toolResp.put("toolResponse", new JSONObject().put("functionResponses", responses));
                    webSocket.send(toolResp.toString());
                } catch (Exception ignored) {}
            }

            analyzing.set(false);
            if (!closed.get()) {
                listener.onStateChange(Models.LiveSessionState.LISTENING);
            }
        });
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
