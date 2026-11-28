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
  onError: (message: string) => void;
}

const GEMINI_LIVE_WS_BASE =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained';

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
  private captureCtx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;

  private playbackCtx: AudioContext | null = null;
  private nextPlaybackTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private isModelSpeaking = false;
  private isAnalyzing = false;
  private isMuted = false;
  private closed = false;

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

    // 2. Start local Opus recording (24 kbps) simultaneously
    this.recorder.start(this.micStream);

    // 3. Prepare 24 kHz playback AudioContext
    this.playbackCtx = new AudioContext({ sampleRate: 24000 });
    if (this.playbackCtx.state === 'suspended') {
      await this.playbackCtx.resume();
    }

    // 4. Open direct WebSocket to Gemini Live v1beta using ephemeral access_token
    const wsUrl =
      this.session.wsUrl ||
      `${GEMINI_LIVE_WS_BASE}?access_token=${encodeURIComponent(this.session.ephemeralToken)}`;

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      let resolved = false;

      ws.onopen = () => {
        this.telemetry.connectLatencyMs = Math.round(performance.now() - startTs);
        this.sendSetupMessage();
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
            await this.startMicCapture();
            this.callbacks.onStateChange('listening');
            // Prompt interviewer to open immediately with the problem brief
            this.sendClientText(
              'Hello, I am ready to begin the interview drill. Please introduce the problem briefly.'
            );
            resolve();
            return;
          }

          this.handleServerMessage(msg);
        } catch (err) {
          console.error('Error parsing Gemini Live message:', err);
        }
      };

      ws.onerror = () => {
        const msg = 'Live voice connection encountered an error.';
        if (!resolved) {
          resolved = true;
          reject(new Error(msg));
        } else if (!this.closed) {
          this.callbacks.onError(msg);
          this.callbacks.onStateChange('error');
        }
      };

      ws.onclose = (ev: CloseEvent) => {
        if (!resolved) {
          resolved = true;
          reject(
            new Error(
              ev.reason || `Live voice WebSocket closed unexpectedly (${ev.code})`
            )
          );
        } else if (!this.closed && ev.code !== 1000) {
          this.callbacks.onError(
            ev.reason || `Connection closed (${ev.code}). Tap End & Grade to save.`
          );
          this.callbacks.onStateChange('error');
        }
      };
    });
  }

  private sendSetupMessage(): void {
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
        tools: [
          {
            functionDeclarations: this.session.toolDeclarations,
          },
        ],
      },
    };
    this.sendJson(setupPayload);
  }

  private async startMicCapture(): Promise<void> {
    if (!this.micStream) return;

    this.captureCtx = new AudioContext();
    if (this.captureCtx.state === 'suspended') {
      await this.captureCtx.resume();
    }

    await this.captureCtx.audioWorklet.addModule('/pcm-processor.js');
    const source = this.captureCtx.createMediaStreamSource(this.micStream);
    this.workletNode = new AudioWorkletNode(this.captureCtx, 'pcm-16k-processor');

    this.workletNode.port.onmessage = (
      event: MessageEvent<{ pcmBuffer: ArrayBuffer; level: number }>
    ) => {
      if (this.closed || this.isMuted) {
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

    source.connect(this.workletNode);
  }

  private handleServerMessage(msg: BidiServerMessage): void {
    if (msg.serverContent) {
      const sc = msg.serverContent;

      if (sc.interrupted) {
        this.telemetry.bargeInCount += 1;
        this.flushPlayback();
        this.isModelSpeaking = false;
        if (!this.isAnalyzing) {
          this.callbacks.onStateChange('listening');
        }
      }

      if (sc.inputTranscription?.text) {
        this.appendTranscript('user', sc.inputTranscription.text);
      }

      if (sc.outputTranscription?.text) {
        this.appendTranscript('model', sc.outputTranscription.text);
      }

      const parts = sc.modelTurn?.parts ?? [];
      for (const part of parts) {
        if (part.inlineData?.data) {
          this.telemetry.audioChunksReceived += 1;
          this.enqueuePcm24k(part.inlineData.data);
        }
      }

      if (sc.turnComplete && this.activeSources.size === 0) {
        this.isModelSpeaking = false;
        if (!this.isAnalyzing) {
          this.callbacks.onStateChange('listening');
        }
      }
    }

    if (msg.toolCall?.functionCalls?.length) {
      void this.handleToolCalls(msg.toolCall.functionCalls);
    }
  }

  private async handleToolCalls(
    calls: Array<{ id: string; name: string; args?: Record<string, unknown> }>
  ): Promise<void> {
    this.isAnalyzing = true;
    this.callbacks.onStateChange('analyzing');

    const functionResponses: Array<{
      id: string;
      name: string;
      response: Record<string, unknown>;
    }> = [];

    for (const call of calls) {
      this.telemetry.toolCallCount += 1;
      try {
        const verdict = await relayToolCall({
          sessionId: this.session.sessionId,
          problemId: this.session.problem.id,
          toolName: call.name,
          args: call.args ?? {},
        });
        functionResponses.push({
          id: call.id,
          name: call.name,
          response: { output: verdict },
        });
      } catch (err) {
        console.error('Tool relay error:', err);
        functionResponses.push({
          id: call.id,
          name: call.name,
          response: {
            error:
              err instanceof Error ? err.message : 'Tool evaluation unavailable',
          },
        });
      }
    }

    if (!this.closed && this.ws?.readyState === WebSocket.OPEN) {
      this.sendJson({
        toolResponse: { functionResponses },
      });
    }

    this.isAnalyzing = false;
    this.callbacks.onStateChange(
      this.isModelSpeaking ? 'speaking' : 'listening'
    );
  }

  private enqueuePcm24k(base64Pcm: string): void {
    const ctx = this.playbackCtx;
    if (!ctx || this.closed) return;

    const int16 = base64ToInt16Array(base64Pcm);
    if (int16.length === 0) return;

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
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const jitterLead = 0.03; // 30ms jitter buffer
    const startTime = Math.max(now + jitterLead, this.nextPlaybackTime);
    this.nextPlaybackTime = startTime + audioBuffer.duration;

    this.activeSources.add(source);
    if (!this.isModelSpeaking) {
      this.isModelSpeaking = true;
      if (!this.isAnalyzing) {
        this.callbacks.onStateChange('speaking');
      }
    }

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0 && !this.closed) {
        this.isModelSpeaking = false;
        this.callbacks.onAmplitude(0);
        if (!this.isAnalyzing) {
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
    if (this.playbackCtx) {
      this.nextPlaybackTime = this.playbackCtx.currentTime;
    }
    this.callbacks.onAmplitude(0);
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
    if (this.micStream) {
      for (const track of this.micStream.getAudioTracks()) {
        track.enabled = !muted;
      }
    }
    if (muted && !this.isModelSpeaking) {
      this.callbacks.onAmplitude(0);
    }
  }

  requestHint(): void {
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

  async stopAndUpload(): Promise<{
    transcript: TranscriptTurn[];
    audioUploaded: boolean;
    telemetry: ClientTelemetry;
  }> {
    this.closed = true;
    this.flushPlayback();

    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
      this.workletNode.disconnect();
      this.workletNode = null;
    }

    if (this.ws) {
      try {
        this.ws.close(1000, 'Session ended by user');
      } catch {
        // ignore
      }
      this.ws = null;
    }

    const audioBlob = await this.recorder.stop();

    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }

    await Promise.allSettled([
      this.captureCtx?.close(),
      this.playbackCtx?.close(),
    ]);
    this.captureCtx = null;
    this.playbackCtx = null;

    const audioUploaded = await this.recorder.uploadDirectly(
      audioBlob,
      this.session.uploadUrl,
      this.session.uploadToken
    );

    return {
      transcript: [...this.transcript],
      audioUploaded,
      telemetry: { ...this.telemetry },
    };
  }
}
