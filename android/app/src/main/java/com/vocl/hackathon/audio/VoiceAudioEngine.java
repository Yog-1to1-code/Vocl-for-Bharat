package com.vocl.hackathon.audio;

import android.annotation.SuppressLint;
import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.AudioTrack;
import android.media.MediaRecorder;
import android.media.audiofx.AcousticEchoCanceler;
import android.media.audiofx.NoiseSuppressor;
import android.os.Build;

import java.util.Arrays;
import java.util.List;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Full-duplex Pocket Mode audio engine:
 * - AudioRecord at 16 kHz PCM_16BIT with hardware AcousticEchoCanceler & NoiseSuppressor.
 * - AudioTrack at 24 kHz PCM_16BIT with instant flushPlayback() on barge-in interrupted events.
 * - AudioManager.MODE_IN_COMMUNICATION routing for Bluetooth headsets, earphones, and speaker.
 */
public class VoiceAudioEngine {

    public interface CaptureListener {
        void onPcm16kChunk(byte[] pcmBytes, float amplitude);
    }

    public interface PlaybackAmplitudeListener {
        void onPlaybackAmplitude(float amplitude);
    }

    public interface AudioFocusLossListener {
        void onAudioFocusLost();
    }

    private static final int CAPTURE_SAMPLE_RATE = 16000;
    private static final int PLAYBACK_SAMPLE_RATE = 24000;
    private static final int FRAME_BYTES_40MS = 640 * 2; // 640 samples * 2 bytes
    private static final int PLAYBACK_FRAME_BYTES_40MS = 960 * 2; // 960 samples @ 24kHz * 2 bytes

    private final AudioManager audioManager;
    private final CaptureListener captureListener;
    private final PlaybackAmplitudeListener playbackAmplitudeListener;
    private final AudioFocusLossListener audioFocusLossListener;

    private AudioFocusRequest audioFocusRequest;
    private int previousAudioMode = AudioManager.MODE_NORMAL;
    private boolean previousSpeakerphone = false;

    private AudioRecord audioRecord;
    private AudioTrack audioTrack;
    private AcousticEchoCanceler aec;
    private NoiseSuppressor noiseSuppressor;
    private Thread captureThread;
    private Thread playbackThread;

    private static final class PlaybackChunk {
        final long generation;
        final byte[] pcmBytes;

        PlaybackChunk(long generation, byte[] pcmBytes) {
            this.generation = generation;
            this.pcmBytes = pcmBytes;
        }
    }

    private final AtomicBoolean running = new AtomicBoolean(false);
    private final AtomicBoolean muted = new AtomicBoolean(false);
    private final Object playbackLock = new Object();
    private final LinkedBlockingQueue<PlaybackChunk> playbackQueue = new LinkedBlockingQueue<>();
    private final AtomicLong playbackGeneration = new AtomicLong(0);

    public VoiceAudioEngine(
            Context context,
            CaptureListener captureListener,
            PlaybackAmplitudeListener playbackAmplitudeListener,
            AudioFocusLossListener audioFocusLossListener
    ) {
        this.audioManager = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        this.captureListener = captureListener;
        this.playbackAmplitudeListener = playbackAmplitudeListener;
        this.audioFocusLossListener = audioFocusLossListener;
    }

    @SuppressLint("MissingPermission")
    public void start() {
        if (!running.compareAndSet(false, true)) return;

        configureAudioRouting();

        int minCaptureBuf = Math.max(
                AudioRecord.getMinBufferSize(
                        CAPTURE_SAMPLE_RATE,
                        AudioFormat.CHANNEL_IN_MONO,
                        AudioFormat.ENCODING_PCM_16BIT
                ),
                FRAME_BYTES_40MS * 4
        );

        audioRecord = new AudioRecord(
                MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                CAPTURE_SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                minCaptureBuf
        );

        int audioSessionId = audioRecord.getAudioSessionId();
        if (AcousticEchoCanceler.isAvailable()) {
            aec = AcousticEchoCanceler.create(audioSessionId);
            if (aec != null) aec.setEnabled(true);
        }
        if (NoiseSuppressor.isAvailable()) {
            noiseSuppressor = NoiseSuppressor.create(audioSessionId);
            if (noiseSuppressor != null) noiseSuppressor.setEnabled(true);
        }

        int minPlayBuf = Math.max(
                AudioTrack.getMinBufferSize(
                        PLAYBACK_SAMPLE_RATE,
                        AudioFormat.CHANNEL_OUT_MONO,
                        AudioFormat.ENCODING_PCM_16BIT
                ),
                4800
        );

        audioTrack = new AudioTrack.Builder()
                .setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build())
                .setAudioFormat(new AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(PLAYBACK_SAMPLE_RATE)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build())
                .setBufferSizeInBytes(minPlayBuf * 2)
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build();
        playbackQueue.clear();
        playbackGeneration.incrementAndGet();
        audioTrack.play();

        playbackThread = new Thread(() -> {
            while (running.get() && !Thread.currentThread().isInterrupted()) {
                PlaybackChunk chunk;
                try {
                    chunk = playbackQueue.take();
                } catch (InterruptedException e) {
                    break;
                }
                if (!running.get() || chunk.generation != playbackGeneration.get()) {
                    continue;
                }
                AudioTrack track = audioTrack;
                if (track == null) break;
                int offset = 0;
                while (offset < chunk.pcmBytes.length
                        && running.get()
                        && chunk.generation == playbackGeneration.get()) {
                    int len = Math.min(PLAYBACK_FRAME_BYTES_40MS, chunk.pcmBytes.length - offset);
                    if (playbackAmplitudeListener != null) {
                        playbackAmplitudeListener.onPlaybackAmplitude(
                                computeRmsAmplitudeSlice(chunk.pcmBytes, offset, len));
                    }
                    int written = track.write(chunk.pcmBytes, offset, len, AudioTrack.WRITE_BLOCKING);
                    if (written <= 0) {
                        break;
                    }
                    offset += written;
                }
            }
        }, "Vocl-AudioTrack");
        playbackThread.start();

        audioRecord.startRecording();
        captureThread = new Thread(() -> {
            byte[] frame = new byte[FRAME_BYTES_40MS];
            while (running.get() && !Thread.currentThread().isInterrupted()) {
                AudioRecord rec = audioRecord;
                if (rec == null) break;
                int read = rec.read(frame, 0, frame.length);
                if (read > 0 && !muted.get()) {
                    byte[] copy = (read == frame.length)
                            ? Arrays.copyOf(frame, frame.length)
                            : Arrays.copyOf(frame, read);
                    float level = computeRmsAmplitude(copy);
                    if (captureListener != null) {
                        captureListener.onPcm16kChunk(copy, level);
                    }
                }
            }
        }, "Vocl-AudioRecord");
        captureThread.start();
    }

    public void setMuted(boolean isMuted) {
        muted.set(isMuted);
    }

    public void enqueuePcm24k(byte[] pcmBytes) {
        if (!running.get() || pcmBytes == null || pcmBytes.length == 0) return;
        playbackQueue.offer(new PlaybackChunk(playbackGeneration.get(), pcmBytes));
    }

    public void flushPlayback() {
        playbackGeneration.incrementAndGet();
        playbackQueue.clear();
        synchronized (playbackLock) {
            if (audioTrack != null) {
                try {
                    audioTrack.pause();
                    audioTrack.flush();
                    audioTrack.play();
                } catch (Exception ignored) {}
            }
        }
        if (playbackAmplitudeListener != null) {
            playbackAmplitudeListener.onPlaybackAmplitude(0f);
        }
    }

    public void stop() {
        if (!running.compareAndSet(true, false)) return;

        playbackGeneration.incrementAndGet();
        playbackQueue.clear();

        if (captureThread != null) {
            captureThread.interrupt();
            captureThread = null;
        }
        Thread playThread = playbackThread;
        playbackThread = null;
        if (playThread != null) {
            playThread.interrupt();
        }

        try {
            if (aec != null) {
                aec.release();
                aec = null;
            }
            if (noiseSuppressor != null) {
                noiseSuppressor.release();
                noiseSuppressor = null;
            }
        } catch (Exception ignored) {}

        try {
            if (audioRecord != null) {
                audioRecord.stop();
                audioRecord.release();
                audioRecord = null;
            }
        } catch (Exception ignored) {}

        synchronized (playbackLock) {
            try {
                if (audioTrack != null) {
                    audioTrack.pause();
                    audioTrack.flush();
                }
            } catch (Exception ignored) {}
        }

        if (playThread != null) {
            try {
                playThread.join(250);
            } catch (InterruptedException ignored) {}
        }

        synchronized (playbackLock) {
            try {
                if (audioTrack != null) {
                    audioTrack.stop();
                    audioTrack.release();
                    audioTrack = null;
                }
            } catch (Exception ignored) {}
        }

        restoreAudioRouting();
    }

    @SuppressWarnings("deprecation")
    private void configureAudioRouting() {
        if (audioManager == null) return;
        previousAudioMode = audioManager.getMode();
        previousSpeakerphone = audioManager.isSpeakerphoneOn();

        try {
            AudioAttributes focusAttrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build();
            audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(focusAttrs)
                    .setAcceptsDelayedFocusGain(false)
                    .setOnAudioFocusChangeListener(focusChange -> {
                        if ((focusChange == AudioManager.AUDIOFOCUS_LOSS
                                || focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT)
                                && audioFocusLossListener != null) {
                            audioFocusLossListener.onAudioFocusLost();
                        }
                    })
                    .build();
            audioManager.requestAudioFocus(audioFocusRequest);
        } catch (Exception ignored) {}

        audioManager.setMode(AudioManager.MODE_IN_COMMUNICATION);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            List<AudioDeviceInfo> devices = audioManager.getAvailableCommunicationDevices();
            int[] preferredTypes = new int[]{
                    AudioDeviceInfo.TYPE_BLE_HEADSET,
                    AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
                    AudioDeviceInfo.TYPE_WIRED_HEADSET,
                    AudioDeviceInfo.TYPE_USB_HEADSET
            };
            AudioDeviceInfo chosen = null;
            for (int type : preferredTypes) {
                for (AudioDeviceInfo dev : devices) {
                    if (dev.getType() == type) {
                        chosen = dev;
                        break;
                    }
                }
                if (chosen != null) break;
            }
            if (chosen == null) {
                for (AudioDeviceInfo dev : devices) {
                    if (dev.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) {
                        chosen = dev;
                        break;
                    }
                }
            }
            if (chosen != null) {
                audioManager.setCommunicationDevice(chosen);
            }
        } else {
            if (audioManager.isBluetoothScoAvailableOffCall()) {
                audioManager.startBluetoothSco();
                audioManager.setBluetoothScoOn(true);
                audioManager.setSpeakerphoneOn(false);
            } else {
                audioManager.setSpeakerphoneOn(true);
            }
        }
    }

    @SuppressWarnings("deprecation")
    private void restoreAudioRouting() {
        if (audioManager == null) return;
        try {
            if (audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
                audioFocusRequest = null;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                audioManager.clearCommunicationDevice();
            } else {
                audioManager.setBluetoothScoOn(false);
                audioManager.stopBluetoothSco();
                audioManager.setSpeakerphoneOn(previousSpeakerphone);
            }
            audioManager.setMode(previousAudioMode);
        } catch (Exception ignored) {}
    }

    private static float computeRmsAmplitude(byte[] pcm16Le) {
        return computeRmsAmplitudeSlice(pcm16Le, 0, pcm16Le.length);
    }

    private static float computeRmsAmplitudeSlice(byte[] pcm16Le, int offset, int length) {
        int end = Math.min(pcm16Le.length, offset + length);
        int usable = end - offset;
        if (usable < 2) return 0f;
        double sumSq = 0.0;
        int sampleCount = usable / 2;
        for (int i = offset; i + 1 < end; i += 2) {
            int lo = pcm16Le[i] & 0xFF;
            int hi = pcm16Le[i + 1];
            short raw = (short) ((hi << 8) | lo);
            double norm = raw / 32768.0;
            sumSq += norm * norm;
        }
        float rms = (float) Math.sqrt(sumSq / sampleCount);
        return Math.min(1f, rms * 4.2f);
    }
}
