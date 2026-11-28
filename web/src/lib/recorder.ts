/**
 * Client-side ultra-compressed Opus (.webm) session recorder at 16 kbps mono.
 * Records the mixed user + Gemini MediaStream and PUTs directly to Supabase Storage
 * with 2 automatic retries + backoff for weak networks.
 */
export class OpusSessionRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private mimeType = 'audio/webm;codecs=opus';

  start(stream: MediaStream): void {
    this.chunks = [];
    if (typeof MediaRecorder === 'undefined') {
      console.warn('MediaRecorder not supported in this browser');
      return;
    }

    const candidates = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/ogg;codecs=opus',
    ];
    const supported = candidates.find((t) => MediaRecorder.isTypeSupported(t));
    this.mimeType = supported ?? '';

    try {
      this.mediaRecorder = new MediaRecorder(stream, {
        ...(this.mimeType ? { mimeType: this.mimeType } : {}),
        audioBitsPerSecond: 16000,
      });

      this.mediaRecorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          this.chunks.push(event.data);
        }
      };

      this.mediaRecorder.start(2000);
    } catch (err) {
      console.warn('Failed to start OpusSessionRecorder:', err);
      this.mediaRecorder = null;
    }
  }

  pause(): void {
    if (this.mediaRecorder && this.mediaRecorder.state === 'recording') {
      try {
        this.mediaRecorder.pause();
      } catch {
        // Ignore pause errors on unsupported engines
      }
    }
  }

  resume(): void {
    if (this.mediaRecorder && this.mediaRecorder.state === 'paused') {
      try {
        this.mediaRecorder.resume();
      } catch {
        // Ignore resume errors on unsupported engines
      }
    }
  }

  async stop(): Promise<Blob | null> {
    const recorder = this.mediaRecorder;
    this.mediaRecorder = null;

    if (!recorder || recorder.state === 'inactive') {
      if (this.chunks.length === 0) return null;
      return new Blob(this.chunks, {
        type: this.mimeType || 'audio/webm',
      });
    }

    return new Promise<Blob | null>((resolve) => {
      recorder.onstop = () => {
        if (this.chunks.length === 0) {
          resolve(null);
          return;
        }
        resolve(
          new Blob(this.chunks, {
            type: this.mimeType || 'audio/webm',
          })
        );
      };
      try {
        recorder.stop();
      } catch {
        resolve(null);
      }
    });
  }

  async uploadDirectly(
    blob: Blob | null,
    uploadUrl: string,
    uploadToken?: string
  ): Promise<boolean> {
    if (!blob || blob.size === 0 || !uploadUrl) {
      return false;
    }

    const headers: Record<string, string> = {
      'Content-Type': blob.type || 'audio/webm',
      'x-upsert': 'true',
    };
    if (uploadToken) {
      headers['x-signature'] = uploadToken;
    }

    const maxAttempts = 3; // initial + 2 retries
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await fetch(uploadUrl, {
          method: 'PUT',
          headers,
          body: blob,
        });
        if (res.ok) {
          return true;
        }
        console.warn(
          `Direct audio upload attempt ${attempt}/${maxAttempts} failed with HTTP ${res.status}`
        );
      } catch (err) {
        console.warn(
          `Direct audio upload attempt ${attempt}/${maxAttempts} error:`,
          err
        );
      }

      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 600 * attempt));
      }
    }

    return false;
  }
}
