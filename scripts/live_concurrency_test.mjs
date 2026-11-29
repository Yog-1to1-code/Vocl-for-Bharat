#!/usr/bin/env node
/**
 * Real-world parallel live-drill concurrency test against the live Vocl Worker
 * and Gemini Live WebSocket API using tests/palindrome_ramble.wav.
 *
 * Zero hardcoded secrets — optional env vars:
 *   API_BASE_URL (defaults to https://vocl-for-bharat.aiprojecttester.workers.dev)
 *   JUDGE_CODE   (optional bypass code)
 *   WAV_PATH     (defaults to tests/palindrome_ramble.wav)
 *
 * Usage:
 *   node scripts/live_concurrency_test.mjs          # Wave 1 (N=3), 5s pause, Wave 2 (N=5)
 *   node scripts/live_concurrency_test.mjs 5        # Single wave of N=5 parallel live drills
 *   node scripts/live_concurrency_test.mjs 3 5      # Custom waves
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const API_BASE_URL = (
  process.env.API_BASE_URL || 'https://vocl-for-bharat.aiprojecttester.workers.dev'
).replace(/\/+$/, '');
const JUDGE_CODE = (process.env.JUDGE_CODE || '').trim();
const WAV_PATH = process.env.WAV_PATH || path.join(ROOT_DIR, 'tests', 'palindrome_ramble.wav');
const PROBLEM_ID = 'dsa-longest-palindromic-substring';

// 16 kHz mono 16-bit PCM = 32,000 bytes/sec -> 3,200 bytes per 100 ms chunk
const CHUNK_MS = 100;
const CHUNK_BYTES = 3200;
const SILENCE_TAIL_CHUNKS = 12; // 1.2s silence tail to trigger VAD cleanly
const POST_STREAM_WAIT_MS = 12000;
const OPENING_WAIT_MAX_MS = 8000;
const WAVE_PAUSE_MS = 5000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]);
}

function fmtMs(val) {
  return val === null || val === undefined ? '—' : `${val}ms`;
}

/**
 * Parses a RIFF/WAVE buffer and extracts the exact raw PCM payload from the "data" chunk.
 */
function extractWavPcm(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Input audio file is not a valid RIFF/WAVE file');
  }
  let offset = 12;
  let sampleRate = 16000;
  let channels = 1;
  let bitsPerSample = 16;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const dataStart = offset + 8;

    if (chunkId === 'fmt ') {
      channels = buf.readUInt16LE(dataStart + 2);
      sampleRate = buf.readUInt32LE(dataStart + 4);
      bitsPerSample = buf.readUInt16LE(dataStart + 14);
    } else if (chunkId === 'data') {
      const pcm = buf.subarray(dataStart, Math.min(buf.length, dataStart + chunkSize));
      return { pcm, sampleRate, channels, bitsPerSample };
    }

    offset = dataStart + chunkSize + (chunkSize % 2);
  }
  throw new Error('Could not locate "data" chunk in WAV file');
}

async function decodeWsData(data) {
  if (typeof data === 'string') return data;
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8');
  if (ArrayBuffer.isView(data)) {
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('utf8');
  }
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    return await data.text();
  }
  return String(data);
}

async function runSingleLiveDrill(userIdx, pcmBuffer, uploadSampleBytes) {
  const result = {
    userIdx,
    ok: false,
    sessionId: null,
    startMs: null,
    wsOpenMs: null,
    setupMs: null,
    ttfaMs: null,
    toolCalls: 0,
    toolLatenciesMs: [],
    audioPutOk: false,
    audioPutStatus: 0,
    audioPutMs: null,
    endMs: null,
    endStatus: 0,
    score: null,
    aiAudioChunks: 0,
    userChunksSent: 0,
    captionChars: 0,
    wsCloseCode: null,
    wsCloseReason: '',
    errors: [],
  };

  const drillStartedAt = performance.now();

  // 1. POST /api/session/start
  const startT0 = performance.now();
  let session;
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (JUDGE_CODE) headers['X-Judge-Code'] = JUDGE_CODE;
    const res = await fetch(`${API_BASE_URL}/api/session/start`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        problemId: PROBLEM_ID,
        platform: 'web',
        ...(JUDGE_CODE ? { judgeCode: JUDGE_CODE } : {}),
      }),
    });
    result.startMs = Math.round(performance.now() - startT0);
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      result.errors.push(`start HTTP ${res.status}: ${txt.slice(0, 180)}`);
      return result;
    }
    session = await res.json();
    result.sessionId = session.sessionId;
  } catch (err) {
    result.startMs = Math.round(performance.now() - startT0);
    result.errors.push(`start network error: ${err?.message || err}`);
    return result;
  }

  // 2. Connect Gemini Live WebSocket + exact setup + opening kick-off turn
  const transcript = [];
  const appendTranscript = (role, chunk) => {
    const cleaned = String(chunk || '').replace(/\s+/g, ' ').trim();
    if (!cleaned) return;
    const last = transcript[transcript.length - 1];
    if (last && last.role === role) {
      last.text = `${last.text} ${cleaned}`.replace(/\s+/g, ' ').trim();
    } else {
      transcript.push({ role, text: cleaned, timestampMs: Date.now() });
    }
  };

  let ws;
  let wsClosedUnexpectedly = false;
  let openingDone = false;
  let resolveOpeningDone = null;
  const openingDonePromise = new Promise((resolve) => {
    resolveOpeningDone = resolve;
  });

  let streamFinished = false;
  let aiRespondedAfterStream = false;
  let resolvePostStreamDone = null;
  const postStreamDonePromise = new Promise((resolve) => {
    resolvePostStreamDone = resolve;
  });

  const inFlightToolPromises = new Set();
  const wsT0 = performance.now();
  let setupCompleteAt = null;
  let kickOffSentAt = null;

  const setupCompletePromise = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error('Timed out waiting for Gemini Live setupComplete (15s)'));
    }, 15000);

    ws = new WebSocket(session.wsUrl);

    ws.addEventListener('open', () => {
      result.wsOpenMs = Math.round(performance.now() - wsT0);
      const setupPayload = {
        setup: {
          model: `models/${session.liveModel}`,
          generationConfig: {
            responseModalities: ['AUDIO'],
          },
          systemInstruction: {
            parts: [{ text: session.systemInstruction }],
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          contextWindowCompression: {
            slidingWindow: {},
          },
          sessionResumption: {},
          tools: [
            {
              functionDeclarations: session.toolDeclarations,
            },
          ],
        },
      };
      ws.send(JSON.stringify(setupPayload));
    });

    ws.addEventListener('message', async (ev) => {
      try {
        const text = await decodeWsData(ev.data);
        const msg = JSON.parse(text);

        if (msg.setupComplete && !setupCompleteAt) {
          setupCompleteAt = performance.now();
          result.setupMs = Math.round(setupCompleteAt - wsT0);
          clearTimeout(timeout);

          // Send hidden opening kick-off turn (mirrors web/src/lib/geminiLive.ts)
          kickOffSentAt = performance.now();
          ws.send(
            JSON.stringify({
              clientContent: {
                turns: [
                  {
                    role: 'user',
                    parts: [
                      {
                        text: 'Start the interview now. Greet me briefly in 1 sentence and state the problem clearly.',
                      },
                    ],
                  },
                ],
                turnComplete: true,
              },
            })
          );
          resolve();
          return;
        }

        if (msg.serverContent) {
          const sc = msg.serverContent;

          if (sc.inputTranscription?.text) {
            appendTranscript('user', sc.inputTranscription.text);
          }
          if (sc.outputTranscription?.text) {
            result.captionChars += sc.outputTranscription.text.length;
            appendTranscript('model', sc.outputTranscription.text);
          }

          const parts = sc.modelTurn?.parts || [];
          for (const part of parts) {
            if (part.inlineData?.data) {
              result.aiAudioChunks += 1;
              if (result.ttfaMs === null && kickOffSentAt !== null) {
                result.ttfaMs = Math.round(performance.now() - kickOffSentAt);
              }
              if (streamFinished) {
                aiRespondedAfterStream = true;
              }
            }
          }

          if (sc.turnComplete) {
            if (!openingDone) {
              openingDone = true;
              resolveOpeningDone();
            } else if (streamFinished && aiRespondedAfterStream) {
              resolvePostStreamDone();
            }
          }
        }

        // 4. Non-blocking live tool call handling (scheduling: "WHEN_IDLE" inside functionResponses[i])
        if (msg.toolCall?.functionCalls?.length) {
          for (const call of msg.toolCall.functionCalls) {
            result.toolCalls += 1;
            const toolT0 = performance.now();
            const p = (async () => {
              try {
                const res = await fetch(`${API_BASE_URL}/api/tool`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    sessionId: session.sessionId,
                    problemId: PROBLEM_ID,
                    toolName: call.name,
                    args: call.args || {},
                  }),
                });
                const toolLatency = Math.round(performance.now() - toolT0);
                result.toolLatenciesMs.push(toolLatency);

                let responsePayload;
                if (res.ok) {
                  const verdict = await res.json();
                  responsePayload = { output: verdict };
                } else {
                  const errTxt = await res.text().catch(() => '');
                  result.errors.push(`tool HTTP ${res.status}: ${errTxt.slice(0, 140)}`);
                  responsePayload = { status: 'unavailable' };
                }

                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(
                    JSON.stringify({
                      toolResponse: {
                        functionResponses: [
                          {
                            id: call.id,
                            name: call.name,
                            response: responsePayload,
                            scheduling: 'WHEN_IDLE',
                          },
                        ],
                      },
                    })
                  );
                }
              } catch (err) {
                result.errors.push(`tool error: ${err?.message || err}`);
              }
            })();
            inFlightToolPromises.add(p);
            p.finally(() => inFlightToolPromises.delete(p));
          }
        }
      } catch (err) {
        result.errors.push(`ws parse error: ${err?.message || err}`);
      }
    });

    ws.addEventListener('error', () => {
      result.errors.push('ws error event fired');
    });

    ws.addEventListener('close', (ev) => {
      result.wsCloseCode = ev.code;
      result.wsCloseReason = ev.reason || '';
      if (!setupCompleteAt) {
        clearTimeout(timeout);
        reject(new Error(`WS closed before setupComplete (${ev.code}: ${ev.reason || 'no reason'})`));
      } else if (ev.code !== 1000) {
        wsClosedUnexpectedly = true;
        result.errors.push(`WS unexpected close ${ev.code}: ${ev.reason || 'no reason'}`);
        resolveOpeningDone();
        resolvePostStreamDone();
      }
    });
  });

  try {
    await setupCompletePromise;
  } catch (err) {
    result.errors.push(err?.message || String(err));
    return result;
  }

  // Wait for Gemini opening greeting to finish (or max OPENING_WAIT_MAX_MS / 3s fallback)
  await Promise.race([openingDonePromise, sleep(OPENING_WAIT_MAX_MS)]);
  if (!wsClosedUnexpectedly && ws.readyState === WebSocket.OPEN) {
    // Brief natural pause before user begins speaking
    await sleep(350);

    // 3. Stream real 16 kHz PCM from palindrome_ramble.wav in realistic 100ms chunks
    const streamStartTs = performance.now();
    let chunkIndex = 0;
    for (let offset = 0; offset < pcmBuffer.length; offset += CHUNK_BYTES) {
      if (ws.readyState !== WebSocket.OPEN) break;
      const slice = pcmBuffer.subarray(offset, Math.min(pcmBuffer.length, offset + CHUNK_BYTES));
      ws.send(
        JSON.stringify({
          realtimeInput: {
            audio: {
              mimeType: 'audio/pcm;rate=16000',
              data: slice.toString('base64'),
            },
          },
        })
      );
      result.userChunksSent += 1;
      chunkIndex += 1;

      const nextTargetMs = streamStartTs + chunkIndex * CHUNK_MS;
      const waitMs = nextTargetMs - performance.now();
      if (waitMs > 1) {
        await sleep(waitMs);
      }
    }

    // Stream short silence tail so Gemini's VAD cleanly finalizes the user's turn
    const silenceChunkB64 = Buffer.alloc(CHUNK_BYTES).toString('base64');
    for (let i = 0; i < SILENCE_TAIL_CHUNKS; i++) {
      if (ws.readyState !== WebSocket.OPEN) break;
      ws.send(
        JSON.stringify({
          realtimeInput: {
            audio: {
              mimeType: 'audio/pcm;rate=16000',
              data: silenceChunkB64,
            },
          },
        })
      );
      result.userChunksSent += 1;
      await sleep(CHUNK_MS);
    }

    streamFinished = true;

    // 5. Collect Gemini's response audio & captions for up to 12 seconds (or until turnComplete)
    await Promise.race([postStreamDonePromise, sleep(POST_STREAM_WAIT_MS)]);
    if (inFlightToolPromises.size > 0) {
      await Promise.race([Promise.allSettled([...inFlightToolPromises]), sleep(3000)]);
    }
  }

  // 6. Close WebSocket cleanly (1000), then fire Supabase audio PUT + gzipped /api/session/end concurrently
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.close(1000, 'session_ended');
      result.wsCloseCode = 1000;
    } catch {
      // ignore
    }
  }

  const durationSec = Math.max(1, Math.round((performance.now() - drillStartedAt) / 1000));

  const uploadPromise = (async () => {
    const t0 = performance.now();
    try {
      const headers = {
        'Content-Type': 'audio/webm',
        'x-upsert': 'true',
      };
      if (session.uploadToken) {
        headers['x-signature'] = session.uploadToken;
      }
      const res = await fetch(session.uploadUrl, {
        method: 'PUT',
        headers,
        body: uploadSampleBytes,
      });
      result.audioPutMs = Math.round(performance.now() - t0);
      result.audioPutStatus = res.status;
      result.audioPutOk = res.ok;
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        result.errors.push(`audio PUT HTTP ${res.status}: ${txt.slice(0, 140)}`);
      }
    } catch (err) {
      result.audioPutMs = Math.round(performance.now() - t0);
      result.errors.push(`audio PUT error: ${err?.message || err}`);
    }
  })();

  const gradePromise = (async () => {
    const t0 = performance.now();
    try {
      const bodyPayload = {
        sessionId: session.sessionId,
        problemId: PROBLEM_ID,
        durationSec,
        transcript,
        audioUploaded: true,
        clientTelemetry: {
          connectLatencyMs: result.wsOpenMs || 0,
          bargeInCount: 0,
          toolCallCount: result.toolCalls,
          hintsTriggered: 0,
          audioChunksSent: result.userChunksSent,
          audioChunksReceived: result.aiAudioChunks,
        },
      };
      const gzipped = zlib.gzipSync(Buffer.from(JSON.stringify(bodyPayload), 'utf8'));
      const res = await fetch(`${API_BASE_URL}/api/session/end`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Encoding': 'gzip',
        },
        body: gzipped,
      });
      result.endMs = Math.round(performance.now() - t0);
      result.endStatus = res.status;
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        result.errors.push(`session/end HTTP ${res.status}: ${txt.slice(0, 160)}`);
        return;
      }
      const scorecard = await res.json();
      result.score = scorecard.overallScore;
    } catch (err) {
      result.endMs = Math.round(performance.now() - t0);
      result.errors.push(`session/end error: ${err?.message || err}`);
    }
  })();

  await Promise.all([uploadPromise, gradePromise]);

  result.ok =
    !wsClosedUnexpectedly &&
    result.ttfaMs !== null &&
    result.aiAudioChunks > 0 &&
    result.audioPutOk &&
    result.endStatus === 200 &&
    result.score !== null;

  return result;
}

function summarizeWave(waveLabel, concurrency, results, wallMs) {
  const completed = results.filter((r) => r.ok).length;
  const startLat = results.map((r) => r.startMs).filter((v) => v !== null);
  const wsOpenLat = results.map((r) => r.wsOpenMs).filter((v) => v !== null);
  const ttfaLat = results.map((r) => r.ttfaMs).filter((v) => v !== null);
  const toolLat = results.flatMap((r) => r.toolLatenciesMs);
  const putLat = results.map((r) => r.audioPutMs).filter((v) => v !== null);
  const endLat = results.map((r) => r.endMs).filter((v) => v !== null);

  return {
    waveLabel,
    concurrency,
    completed,
    wallSec: (wallMs / 1000).toFixed(1),
    metrics: [
      { label: 'POST /api/session/start', vals: startLat },
      { label: 'WS Open', vals: wsOpenLat },
      { label: 'WS TTFA (First AI Audio)', vals: ttfaLat },
      { label: 'Live Tool Call (/api/tool)', vals: toolLat },
      { label: 'Supabase Audio PUT', vals: putLat },
      { label: 'POST /api/session/end (gzip)', vals: endLat },
    ],
    results,
  };
}

function printWaveReport(wave) {
  console.log(`### ${wave.waveLabel} (N = ${wave.concurrency} Parallel Live Drills)`);
  console.log(
    `- **Success Rate:** \`${wave.completed} / ${wave.concurrency}\` completed end-to-end (Wall time: \`${wave.wallSec}s\`)`
  );
  console.log(
    `- **Total Live Tool Calls:** \`${wave.results.reduce((a, r) => a + r.toolCalls, 0)}\` | **Graded Scores:** \`[${wave.results.map((r) => (r.score !== null ? r.score : 'ERR')).join(', ')}]\``
  );
  console.log('');
  console.log('| Metric | Samples | p50 | p95 | Max |');
  console.log('|---|---:|---:|---:|---:|');
  for (const m of wave.metrics) {
    console.log(
      `| ${m.label} | ${m.vals.length} | ${fmtMs(percentile(m.vals, 50))} | ${fmtMs(percentile(m.vals, 95))} | ${fmtMs(m.vals.length ? Math.round(Math.max(...m.vals)) : null)} |`
    );
  }
  console.log('');
  console.log('| User | Status | WS Close | Start | TTFA | Tools | AI Chunks | Captions | Audio PUT | Grade | Score |');
  console.log('|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const r of wave.results) {
    console.log(
      `| #${r.userIdx + 1} | ${r.ok ? 'PASS' : 'FAIL'} | ${r.wsCloseCode ?? '—'} | ${fmtMs(r.startMs)} | ${fmtMs(r.ttfaMs)} | ${r.toolCalls} | ${r.aiAudioChunks} | ${r.captionChars} ch | ${r.audioPutStatus} (${fmtMs(r.audioPutMs)}) | ${r.endStatus} (${fmtMs(r.endMs)}) | ${r.score !== null ? `${r.score}/10` : '—'} |`
    );
  }

  const allErrors = wave.results.flatMap((r) =>
    r.errors.map((e) => `User #${r.userIdx + 1}: ${e}`)
  );
  if (allErrors.length > 0) {
    console.log('');
    console.log('**Errors / Throttling Observed:**');
    for (const err of allErrors) {
      console.log(`- \`${err}\``);
    }
  } else {
    console.log('');
    console.log('**Errors / Throttling Observed:** None');
  }
  console.log('');
}

async function main() {
  const cliArgs = process.argv
    .slice(2)
    .map((a) => Number.parseInt(a, 10))
    .filter((n) => Number.isInteger(n) && n > 0);
  const waves = cliArgs.length > 0 ? cliArgs : [3, 5];

  const rawWav = await fs.readFile(WAV_PATH);
  const { pcm, sampleRate, channels, bitsPerSample } = extractWavPcm(rawWav);
  const durationSec = (pcm.length / (sampleRate * channels * (bitsPerSample / 8))).toFixed(2);

  // Representative ~96 KB binary recording payload matching a ~45s 16kbps Opus WebM upload
  const uploadSampleBytes = rawWav.subarray(0, Math.min(rawWav.length, 96 * 1024));

  console.log(`Target Worker: ${API_BASE_URL}`);
  console.log(`Audio Fixture: ${path.basename(WAV_PATH)} (${sampleRate}Hz, ${channels}ch, ${bitsPerSample}-bit, ${durationSec}s, ${pcm.length} PCM bytes)`);
  console.log(`Planned Waves: [${waves.join(', ')}]`);
  console.log('');

  let anyFailures = false;
  for (let w = 0; w < waves.length; w++) {
    const n = waves[w];
    const waveT0 = performance.now();
    const results = await Promise.all(
      Array.from({ length: n }, (_, idx) => runSingleLiveDrill(idx, pcm, uploadSampleBytes))
    );
    const waveWallMs = performance.now() - waveT0;
    const summary = summarizeWave(`Wave ${w + 1}`, n, results, waveWallMs);
    printWaveReport(summary);
    if (summary.completed < summary.concurrency) {
      anyFailures = true;
    }

    if (w < waves.length - 1) {
      await sleep(WAVE_PAUSE_MS);
    }
  }

  if (anyFailures) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('live_concurrency_test failed:', err);
  process.exit(1);
});
