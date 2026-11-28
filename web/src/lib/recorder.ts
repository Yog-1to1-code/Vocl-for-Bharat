/**
 * Client-side Opus (.webm) session recorder at ~24 kbps.
 * Uploads directly to Supabase Storage via the pre-signed upload URL (zero Worker bandwidth).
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
        audioBitsPerSecond: 24000,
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

    try {
      const headers: Record<string, string> = {
        'Content-Type': blob.type || 'audio/webm',
        'x-upsert': 'true',
      };
      if (uploadToken) {
        headers['x-signature'] = uploadToken;
      }

      const res = await fetch(uploadUrl, {
        method: 'PUT',
        headers,
        body: blob,
      });

      if (!res.ok) {
        console.warn(`Direct audio upload failed with HTTP ${res.status}`);
        return false;
      }
      return true;
    } catch (err) {
      console.warn('Direct audio upload error:', err);
      return false;
    }
  }
}
