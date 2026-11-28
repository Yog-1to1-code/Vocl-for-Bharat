/**
 * AudioWorkletProcessor that downsamples microphone input from the browser's
 * native AudioContext sample rate to 16 kHz 16-bit little-endian PCM,
 * emitting ~40 ms frames (640 samples = 1280 bytes) plus normalized RMS level.
 */
class Pcm16kProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 16000;
    this.chunkSamples = 640; // 40ms @ 16kHz
    this.outBuffer = new Int16Array(this.chunkSamples);
    this.outIndex = 0;
    this.phase = 0;
    this.sumSquares = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0] || input[0].length === 0) {
      return true;
    }

    const channel = input[0];
    const ratio = sampleRate / this.targetRate;

    while (this.phase < channel.length) {
      const idx = Math.floor(this.phase);
      const frac = this.phase - idx;
      const s0 = channel[idx];
      const s1 = idx + 1 < channel.length ? channel[idx + 1] : s0;
      const sample = s0 + (s1 - s0) * frac;

      const clamped = Math.max(-1, Math.min(1, sample));
      this.sumSquares += clamped * clamped;
      this.outBuffer[this.outIndex++] =
        clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);

      if (this.outIndex >= this.chunkSamples) {
        const rms = Math.sqrt(this.sumSquares / this.chunkSamples);
        const pcmCopy = this.outBuffer.buffer.slice(0);
        this.port.postMessage(
          { pcmBuffer: pcmCopy, level: Math.min(1, rms * 4.5) },
          [pcmCopy]
        );
        this.outIndex = 0;
        this.sumSquares = 0;
      }

      this.phase += ratio;
    }

    this.phase -= channel.length;
    return true;
  }
}

registerProcessor('pcm-16k-processor', Pcm16kProcessor);
