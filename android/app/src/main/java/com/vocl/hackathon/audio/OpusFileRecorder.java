package com.vocl.hackathon.audio;

import android.content.Context;
import android.media.MediaRecorder;
import android.os.Build;

import java.io.File;

/**
 * Local Opus (.ogg, 24 kbps) recorder uploaded directly to Supabase Storage on session end.
 * Falls back gracefully if the device HAL disallows concurrent MediaRecorder + AudioRecord.
 */
public class OpusFileRecorder {

    private final Context context;
    private MediaRecorder recorder;
    private File outputFile;
    private String mimeType = "audio/ogg";

    public OpusFileRecorder(Context context) {
        this.context = context.getApplicationContext();
    }

    public String getMimeType() {
        return mimeType;
    }

    @SuppressWarnings("deprecation")
    public void start(String sessionId) {
        boolean useOpusOgg = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q;
        String ext = useOpusOgg ? "ogg" : "m4a";
        mimeType = useOpusOgg ? "audio/ogg" : "audio/mp4";
        File target = new File(context.getCacheDir(), "vocl_" + sessionId + "." + ext);

        try {
            MediaRecorder mr = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)
                    ? new MediaRecorder(context)
                    : new MediaRecorder();

            mr.setAudioSource(MediaRecorder.AudioSource.VOICE_COMMUNICATION);
            if (useOpusOgg) {
                mr.setOutputFormat(MediaRecorder.OutputFormat.OGG);
                mr.setAudioEncoder(MediaRecorder.AudioEncoder.OPUS);
            } else {
                mr.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
                mr.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            }
            mr.setAudioSamplingRate(16000);
            mr.setAudioChannels(1);
            mr.setAudioEncodingBitRate(24000);
            mr.setOutputFile(target.getAbsolutePath());
            mr.prepare();
            mr.start();

            recorder = mr;
            outputFile = target;
        } catch (Exception ignored) {
            //noinspection ResultOfMethodCallIgnored
            target.delete();
            recorder = null;
            outputFile = null;
        }
    }

    public File stop() {
        MediaRecorder mr = recorder;
        recorder = null;
        File file = outputFile;
        outputFile = null;

        if (mr != null) {
            try { mr.stop(); } catch (Exception ignored) {}
            try { mr.reset(); } catch (Exception ignored) {}
            try { mr.release(); } catch (Exception ignored) {}
        }

        if (file != null && file.exists() && file.length() > 0L) {
            return file;
        }
        return null;
    }
}
