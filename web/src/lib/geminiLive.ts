import { relayToolCall } from './api';
import { OpusSessionRecorder } from './recorder';
import type {
  ClientTelemetry,
  LiveSessionState,
  StartSessionResponse,
  TranscriptTurn,
} from '../types';

export interface GeminiLiveCallbacks {
  onStateChange: (state: LiveSessionState) => void;
  onAmplitude: (level: number) => void;
  onFirstAiAudio: () => void;
  onCaptionUpdate: (caption: string) => void;
  onError: (message: string) => void;
}

const GEMINI_LIVE_WS_BASE =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained';
const MAX_WS_BUFFERED_BYTES = 64 * 1024; // 64 KB backpressure guard
const MAX_RECONNECT_ATTEMPTS = 4;

export function formatCaption(text: string): string {
  return text
    .replace(/\$\$([\s\S]*?)\$\$/g, '$1')
    .replace(/\$([^$]+)\$/g, '$1')
    .replace(/\$/g, '')
    .replace(/\\leq?/g, '<=')
    .replace(/\\geq?/g, '>=')
    .replace(/\\times/g, 'x')
    .replace(/\\log/g, 'log')
    .replace(/\\cdot/g, '*')
    .replace(/\\neq/g, '!=')
    .replace(/\\approx/g, '~')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/`/g, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToInt16Array(base64: string): Int16Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

interface BidiServerMessage {
  setupComplete?: Record<string, unknown>;
  goAway?: { timeLeft?: string };
  sessionResumptionUpdate?: {
    newHandle?: string;
    resumable?: boolean;
  };
  serverContent?: {
    interrupted?: boolean;
    turnComplete?: boolean;
    modelTurn?: {
      parts?: Array<{
        inlineData?: { mimeType?: string; data?: string };
        text?: string;
      }>;
    };
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
  };
  toolCall?: {
    functionCalls?: Array<{
      id: string;
      name: string;
      args?: Record<string, unknown>;
    }>;
  };
}

export class GeminiLiveClient {
  private session: StartSessionResponse;
  private callbacks: GeminiLiveCallbacks;

  private ws: WebSocket | null = null;
  private micStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private playbackGain: GainNode | null = null;
  private micMixGain: GainNode | null = null;
  private mixDest: MediaStreamAudioDestinationNode | null = null;

  private nextPlaybackTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private isModelSpeaking = false;
  private isAnalyzing = false;
  private isMuted = false;
  private isPaused = false;
  private closed = false;
  private micTransmissionOpen = false;
  private micGateTimer: number | null = null;
  private hasDeliveredFirstAudio = false;
  private currentCaption = '';
  private captionTurnEnded = false;

  private resumptionHandle: string | null = null;
  private reconnectAttempts = 0;
  private reconnectTimer: number | null = null;
  private reconnecting = false;

  private recorder = new OpusSessionRecorder();
  private transcript: TranscriptTurn[] = [];
  private telemetry: ClientTelemetry = {
    connectLatencyMs: 0,
    bargeInCount: 0,
    toolCallCount: 0,
    hintsTriggered: 0,
    audioChunksSent: 0,
    audioChunksReceived: 0,
  };

  constructor(session: StartSessionResponse, callbacks: GeminiLiveCallbacks) {
    this.session = session;
    this.callbacks = callbacks;
  }

  async connect(): Promise<void> {
    const startTs = performance.now();
    this.callbacks.onStateChange('connecting');

    // 1. Acquire microphone with hardware echo cancellation & noise suppression
    this.micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });

    // 2. Shared AudioContext + MediaStreamAudioDestinationNode to mix User + Gemini audio
    this.audioCtx = new AudioContext();
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }
    this.audioCtx.onstatechange = () => {
      if (!this.closed && this.audioCtx && this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
    };

    this.mixDest = this.audioCtx.createMediaStreamDestination();
    this.playbackGain = this.audioCtx.createGain();
    this.playbackGain.gain.value = 1;
    this.playbackGain.connect(this.audioCtx.destination);
    this.playbackGain.connect(this.mixDest);

    // 3. Prepare mic capture worklet & route mic into recording mix
    await this.audioCtx.audioWorklet.addModule('/pcm-processor.js');
    const micSource = this.audioCtx.createMediaStreamSource(this.micStream);

    this.micMixGain = this.audioCtx.createGain();
    this.micMixGain.gain.value = 1;
    micSource.connect(this.micMixGain);
    this.micMixGain.connect(this.mixDest);

    this.workletNode = new AudioWorkletNode(this.audioCtx, 'pcm-16k-processor');
    micSource.connect(this.workletNode);
    this.attachWorkletHandler();

    // 4. Start mixed 16 kbps Opus recording (captures both user & Gemini)
    this.recorder.start(this.mixDest.stream);

    // 5. Open direct WebSocket to Gemini Live using ephemeral access_token
    await this.openWebSocket(startTs, false);
  }

  private openWebSocket(startTs: number, isResume: boolean): Promise<void> {
    const wsUrl =
      this.session.wsUrl ||
      `${GEMINI_LIVE_WS_BASE}?access_token=${encodeURIComponent(this.session.ephemeralToken)}`;

    return new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      let resolved = false;

      ws.onopen = () => {
        if (!isResume) {
          this.telemetry.connectLatencyMs = Math.round(
            performance.now() - startTs
          );
        }
        this.sendSetupMessage(isResume ? this.resumptionHandle : null);
      };

      ws.onmessage = async (event: MessageEvent) => {
        try {
          const text =
            typeof event.data === 'string'
              ? event.data
              : await (event.data as Blob).text();
          const msg = JSON.parse(text) as BidiServerMessage;

          if (msg.setupComplete && !resolved) {
            resolved = true;
            this.reconnecting = false;
            this.reconnectAttempts = 0;
            this.callbacks.onStateChange(
              this.isPaused ? 'paused' : 'listening'
            );
            if (!isResume) {
              // Keep mic gated while sending opening prompt so room noise never interrupts greeting
              this.micTransmissionOpen = false;
              this.sendClientText(
                'Start the interview now. Greet me briefly in 1 sentence and state the problem clearly.'
              );
              this.openMicGateSoon(450);
            } else {
              this.micTransmissionOpen = true;
            }
            resolve();
            return;
          }

          this.handleServerMessage(msg);
        } catch (err) {
          console.error('Error parsing Gemini Live message:', err);
        }
      };

      ws.onerror = () => {
        if (!resolved && !isResume) {
          resolved = true;
          reject(new Error('Live voice connection encountered an error.'));
        }
      };

      ws.onclose = (ev: CloseEvent) => {
        if (!resolved) {
          resolved = true;
          if (!isResume) {
            reject(
              new Error(
                ev.reason ||
                  `Live voice WebSocket closed unexpectedly (${ev.code})`
              )
            );
          } else {
            this.scheduleReconnect();
            resolve();
          }
          return;
        }

        if (!this.closed && ev.code !== 1000) {
          this.scheduleReconnect();
        }
      };
    });
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnecting) return;

    if (
      !this.resumptionHandle ||
      this.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS
    ) {
      this.callbacks.onError(
        'Live voice connection dropped. Tap End & grade to save your session.'
      );
      this.callbacks.onStateChange('error');
      return;
    }

    this.reconnecting = true;
    this.reconnectAttempts += 1;
    this.flushPlayback();
    this.callbacks.onStateChange('reconnecting');

    const delayMs = Math.min(8000, 700 * Math.pow(2, this.reconnectAttempts - 1));
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.closed) return;
      void this.openWebSocket(performance.now(), true).catch(() => {
        this.reconnecting = false;
        this.scheduleReconnect();
      });
    }, delayMs);
  }

  private sendSetupMessage(resumeHandle: string | null): void {
    const setupPayload = {
      setup: {
        model: `models/${this.session.liveModel}`,
        generationConfig: {
          responseModalities: ['AUDIO'],
        },
        systemInstruction: {
          parts: [{ text: this.session.systemInstruction }],
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        contextWindowCompression: {
          slidingWindow: {},
        },
        sessionResumption: resumeHandle ? { handle: resumeHandle } : {},
        tools: [
          {
            functionDeclarations: this.session.toolDeclarations,
          },
        ],
      },
    };
    this.sendJson(setupPayload);
  }

  private attachWorkletHandler(): void {
    if (!this.workletNode) return;

    this.workletNode.port.onmessage = (
      event: MessageEvent<{ pcmBuffer: ArrayBuffer; level: number }>
    ) => {
      if (
        this.closed ||
        this.isMuted ||
        this.isPaused ||
        this.reconnecting ||
        !this.micTransmissionOpen
      ) {
        if (!this.isModelSpeaking) {
          this.callbacks.onAmplitude(0);
        }
        return;
      }

      const { pcmBuffer, level } = event.data;
      if (!this.isModelSpeaking) {
        this.callbacks.onAmplitude(level);
      }

      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        // Low-network backpressure guard: drop frame if > 64 KB queued
        if (this.ws.bufferedAmount > MAX_WS_BUFFERED_BYTES) {
          return;
        }
        this.telemetry.audioChunksSent += 1;
        this.sendJson({
          realtimeInput: {
            audio: {
              mimeType: 'audio/pcm;rate=16000',
              data: arrayBufferToBase64(pcmBuffer),
            },
          },
        });
      }
    };
  }

  private handleServerMessage(msg: BidiServerMessage): void {
    if (this.closed) return;

    if (msg.sessionResumptionUpdate?.newHandle) {
      this.resumptionHandle = msg.sessionResumptionUpdate.newHandle;
    }

    if (msg.goAway) {
      if (this.ws) {
        try {
          this.ws.close(4000, 'go_away_reconnect');
        } catch {
          // ignore
        }
      }
      this.scheduleReconnect();
      return;
    }

    if (msg.serverContent) {
      const sc = msg.serverContent;

      if (sc.interrupted) {
        this.telemetry.bargeInCount += 1;
        this.flushPlayback();
        this.isModelSpeaking = false;
        if (this.currentCaption) {
          this.captionTurnEnded = true;
        }
        if (!this.isAnalyzing && !this.isPaused) {
          this.callbacks.onStateChange('listening');
        }
      }

      if (sc.inputTranscription?.text) {
        this.appendTranscript('user', sc.inputTranscription.text);
      }

      if (sc.outputTranscription?.text) {
        this.appendTranscript('model', sc.outputTranscription.text);
        this.updateLiveCaption(sc.outputTranscription.text);
      }

      if (!this.isPaused) {
        const parts = sc.modelTurn?.parts ?? [];
        for (const part of parts) {
          if (part.inlineData?.data) {
            this.telemetry.audioChunksReceived += 1;
            this.enqueuePcm24k(part.inlineData.data);
          }
        }
      }

      if (sc.turnComplete) {
        if (this.currentCaption) {
          this.captionTurnEnded = true;
        }
        if (this.activeSources.size === 0) {
          this.isModelSpeaking = false;
          if (!this.isAnalyzing && !this.isPaused) {
            this.callbacks.onStateChange('listening');
          }
        }
      }
    }

    if (msg.toolCall?.functionCalls?.length) {
      void this.handleToolCalls(msg.toolCall.functionCalls);
    }
  }

  /**
   * Non-blocking tool call handler: fires relay asynchronously so mic streaming
   * and AI audio playback continue uninterrupted. Sends toolResponse with
   * scheduling: "WHEN_IDLE" so Gemini weaves the verdict into its next natural pause.
   * Falls back after 6 seconds if relay hasn't resolved.
   */
  private handleToolCalls(
    calls: Array<{ id: string; name: string; args?: Record<string, unknown> }>
  ): void {
    // Do NOT set isAnalyzing or change state — keep conversation flowing

    for (const call of calls) {
      this.telemetry.toolCallCount += 1;

      let resolved = false;
      const timer = window.setTimeout(() => {
        if (resolved || this.closed) return;
        resolved = true;
        // Timeout fallback — send neutral response so Gemini isn't stuck waiting
        this.sendToolResponse(call.id, call.name, { status: 'timeout' });
      }, 6000);

      relayToolCall({
        sessionId: this.session.sessionId,
        problemId: this.session.problem.id,
        toolName: call.name,
        args: call.args ?? {},
      })
        .then((verdict) => {
          if (resolved || this.closed) return;
          resolved = true;
          window.clearTimeout(timer);
          this.sendToolResponse(call.id, call.name, { output: verdict });
        })
        .catch((err) => {
          if (resolved || this.closed) return;
          resolved = true;
          window.clearTimeout(timer);
          console.warn('Tool relay failed; returning fallback response:', err);
          this.sendToolResponse(call.id, call.name, { status: 'unavailable' });
        });
    }
  }

  private sendToolResponse(
    id: string,
    name: string,
    response: Record<string, unknown>
  ): void {
    if (this.closed || this.ws?.readyState !== WebSocket.OPEN) return;
    this.sendJson({
      toolResponse: {
        functionResponses: [{ id, name, response }],
        scheduling: 'WHEN_IDLE',
      },
    });
  }

  private enqueuePcm24k(base64Pcm: string): void {
    const ctx = this.audioCtx;
    const gain = this.playbackGain;
    if (!ctx || !gain || this.closed || this.isPaused) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const int16 = base64ToInt16Array(base64Pcm);
    if (int16.length === 0) return;

    if (!this.hasDeliveredFirstAudio) {
      this.hasDeliveredFirstAudio = true;
      this.callbacks.onFirstAiAudio();
    }

    const float32 = new Float32Array(int16.length);
    let sumSq = 0;
    for (let i = 0; i < int16.length; i++) {
      const sample = int16[i] / 32768;
      float32[i] = sample;
      sumSq += sample * sample;
    }
    const rms = Math.sqrt(sumSq / int16.length);
    this.callbacks.onAmplitude(Math.min(1, rms * 3.8));

    const audioBuffer = ctx.createBuffer(1, float32.length, 24000);
    audioBuffer.copyToChannel(float32, 0);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(gain);

    const now = ctx.currentTime;
    const jitterLead = 0.03;
    const startTime = Math.max(now + jitterLead, this.nextPlaybackTime);
    this.nextPlaybackTime = startTime + audioBuffer.duration;

    this.activeSources.add(source);
    if (!this.isModelSpeaking) {
      this.isModelSpeaking = true;
      if (!this.isAnalyzing && !this.isPaused) {
        this.callbacks.onStateChange('speaking');
      }
    }

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0 && !this.closed) {
        this.isModelSpeaking = false;
        this.callbacks.onAmplitude(0);
        if (!this.isAnalyzing && !this.isPaused) {
          this.callbacks.onStateChange('listening');
        }
      }
    };

    source.start(startTime);
  }

  private flushPlayback(): void {
    for (const source of this.activeSources) {
      try {
        source.onended = null;
        source.stop();
        source.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.activeSources.clear();
    if (this.audioCtx) {
      this.nextPlaybackTime = this.audioCtx.currentTime;
    }
    this.isModelSpeaking = false;
    this.callbacks.onAmplitude(0);
  }

  private openMicGateSoon(delayMs: number): void {
    if (this.micGateTimer !== null) {
      window.clearTimeout(this.micGateTimer);
    }
    this.micGateTimer = window.setTimeout(() => {
      this.micGateTimer = null;
      if (!this.closed && !this.isPaused) {
        this.micTransmissionOpen = true;
      }
    }, delayMs);
  }

  private updateLiveCaption(chunk: string): void {
    const cleaned = chunk.replace(/\s+/g, ' ').trim();
    if (!cleaned) return;
    if (this.captionTurnEnded) {
      this.currentCaption = cleaned;
      this.captionTurnEnded = false;
    } else {
      this.currentCaption = this.currentCaption
        ? `${this.currentCaption} ${cleaned}`.replace(/\s+/g, ' ').trim()
        : cleaned;
    }
    this.callbacks.onCaptionUpdate(formatCaption(this.currentCaption));
  }

  private appendTranscript(role: 'user' | 'model', chunk: string): void {
    const cleaned = chunk.trim();
    if (!cleaned) return;

    const last = this.transcript[this.transcript.length - 1];
    if (last && last.role === role) {
      last.text = `${last.text} ${cleaned}`.replace(/\s+/g, ' ').trim();
    } else {
      this.transcript.push({
        role,
        text: cleaned,
        timestampMs: Date.now(),
      });
    }
  }

  setMuted(muted: boolean): void {
    this.isMuted = muted;
    if (this.micMixGain) {
      this.micMixGain.gain.value = muted || this.isPaused ? 0 : 1;
    }
    if (this.micStream) {
      for (const track of this.micStream.getAudioTracks()) {
        track.enabled = !muted && !this.isPaused;
      }
    }
    if (muted && !this.isModelSpeaking) {
      this.callbacks.onAmplitude(0);
    }
  }

  setPaused(paused: boolean): void {
    this.isPaused = paused;
    if (paused) {
      this.micTransmissionOpen = false;
      this.flushPlayback();
      this.recorder.pause();
      if (this.micMixGain) this.micMixGain.gain.value = 0;
      if (this.micStream) {
        for (const track of this.micStream.getAudioTracks()) {
          track.enabled = false;
        }
      }
      this.callbacks.onAmplitude(0);
      this.callbacks.onStateChange('paused');
    } else {
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
      this.recorder.resume();
      if (this.micMixGain) this.micMixGain.gain.value = this.isMuted ? 0 : 1;
      if (this.micStream) {
        for (const track of this.micStream.getAudioTracks()) {
          track.enabled = !this.isMuted;
        }
      }
      // Keep mic briefly gated while sending hidden resume turn so Gemini speaks first cleanly
      this.micTransmissionOpen = false;
      this.callbacks.onStateChange('listening');
      this.sendClientText(
        'I just resumed the interview after a short pause. Acknowledge briefly in 1 short sentence and prompt me from where we left off.'
      );
      this.openMicGateSoon(350);
    }
  }

  requestHint(): void {
    if (this.isPaused || this.reconnecting) return;
    this.telemetry.hintsTriggered += 1;
    this.flushPlayback();
    this.sendClientText(
      'I am stuck. Please give me one short, gentle Socratic hint without giving away the full answer.'
    );
  }

  private sendClientText(text: string): void {
    this.sendJson({
      clientContent: {
        turns: [
          {
            role: 'user',
            parts: [{ text }],
          },
        ],
        turnComplete: true,
      },
    });
  }

  private sendJson(payload: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  /**
   * Synchronous instant audio cutoff + WebSocket close + mic stop.
   * Call immediately when the user taps End & Grade before transitioning to Grading screen.
   */
  teardownImmediately(): void {
    this.closed = true;
    this.micTransmissionOpen = false;
    if (this.micGateTimer !== null) {
      window.clearTimeout(this.micGateTimer);
      this.micGateTimer = null;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.playbackGain) {
      this.playbackGain.gain.value = 0;
    }
    this.flushPlayback();

    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
      this.workletNode.disconnect();
      this.workletNode = null;
    }

    if (this.ws) {
      try {
        this.ws.close(1000, 'session_ended');
      } catch {
        // ignore
      }
      this.ws = null;
    }

    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }
  }

  /**
   * Tears down live media immediately, kicks off the Supabase signed-URL audio PUT
   * in the background, and returns transcript + telemetry right away so grading
   * can run concurrently without waiting on the upload.
   */
  stopAndStartUpload(): {
    transcript: TranscriptTurn[];
    telemetry: ClientTelemetry;
    uploadPromise: Promise<boolean>;
  } {
    this.teardownImmediately();

    const transcriptSnapshot = [...this.transcript];
    const telemetrySnapshot = { ...this.telemetry };
    const uploadUrl = this.session.uploadUrl;
    const uploadToken = this.session.uploadToken;
    const audioCtx = this.audioCtx;
    this.audioCtx = null;
    this.playbackGain = null;
    this.micMixGain = null;
    this.mixDest = null;

    const uploadPromise = (async () => {
      try {
        const audioBlob = await this.recorder.stop();
        if (audioCtx) {
          audioCtx.onstatechange = null;
          await audioCtx.close().catch(() => {});
        }
        return await this.recorder.uploadDirectly(
          audioBlob,
          uploadUrl,
          uploadToken
        );
      } catch {
        return false;
      }
    })();

    return {
      transcript: transcriptSnapshot,
      telemetry: telemetrySnapshot,
      uploadPromise,
    };
  }

  async stopAndUpload(): Promise<{
    transcript: TranscriptTurn[];
    audioUploaded: boolean;
    telemetry: ClientTelemetry;
  }> {
    const { transcript, telemetry, uploadPromise } = this.stopAndStartUpload();
    const audioUploaded = await uploadPromise;
    return {
      transcript,
      audioUploaded,
      telemetry,
    };
  }
}
