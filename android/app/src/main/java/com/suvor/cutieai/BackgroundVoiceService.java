package com.suvor.cutieai;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.media.*;
import android.os.*;
import android.util.Base64;

import androidx.core.app.NotificationCompat;

import org.json.JSONObject;

import java.util.concurrent.TimeUnit;

import okhttp3.*;

public class BackgroundVoiceService extends Service {

    public static final String ACTION_START =
        "com.suvor.cutieai.START_VOICE";
    public static final String ACTION_STOP =
        "com.suvor.cutieai.STOP_VOICE";

    private static final String CHANNEL = "cutie_live_voice";
    private static final int NOTIFICATION_ID = 701;

    private OkHttpClient client;
    private WebSocket socket;
    private AudioRecord recorder;
    private AudioTrack player;
    private Thread recordingThread;
    private volatile boolean running = false;

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {

        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopVoice();
            return START_NOT_STICKY;
        }

        if (running) return START_STICKY;

        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(
                    NOTIFICATION_ID,
                    buildNotification(),
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                );
            } else {
                startForeground(NOTIFICATION_ID, buildNotification());
            }

            String userId = intent == null ? "" :
                intent.getStringExtra("userId");
            String url = intent == null ? "" :
                intent.getStringExtra("url");

            if (url.isEmpty()) {
                stopSelf();
                return START_NOT_STICKY;
            }

            startConnection(url, userId);

        } catch (Exception e) {
            stopVoice();
        }

        return START_NOT_STICKY;
    }

    private void startConnection(String url, String userId) {
        client = new OkHttpClient.Builder()
            .readTimeout(0, TimeUnit.MILLISECONDS)
            .build();

        HttpUrl httpUrl = HttpUrl.parse(url);
        if (httpUrl == null) {
            stopVoice();
            return;
        }

        HttpUrl liveUrl = httpUrl.newBuilder()
            .addQueryParameter("userId", userId)
            .build();

        Request request = new Request.Builder()
            .url(liveUrl)
            .build();

        socket = client.newWebSocket(request, new WebSocketListener() {
            @Override
            public void onOpen(WebSocket webSocket, Response response) {
                startAudio();
            }

            @Override
            public void onMessage(WebSocket webSocket, String message) {
                try {
                    JSONObject data = new JSONObject(message);
                    if ("audio".equals(data.optString("type"))) {
                        byte[] audio = Base64.decode(
                            data.getString("data"), Base64.DEFAULT
                        );
                        playAudio(audio);
                    }
                } catch (Exception e) {
                    android.util.Log.e("CutieVoice", "Audio error", e);
                }
            }

            @Override
            public void onFailure(WebSocket ws, Throwable error,
                                  Response response) {
                stopVoice();
            }
        });
    }

    private void startAudio() {
        int min = AudioRecord.getMinBufferSize(
            16000,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        );

        if (min <= 0) {
            stopVoice();
            return;
        }

        recorder = new AudioRecord(
            MediaRecorder.AudioSource.MIC,
            16000,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
            Math.max(min, 8192)
        );

        int outMin = AudioTrack.getMinBufferSize(
            24000,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        );

        player = new AudioTrack.Builder()
            .setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build())
            .setAudioFormat(new AudioFormat.Builder()
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setSampleRate(24000)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .build())
            .setBufferSizeInBytes(Math.max(outMin, 8192))
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build();

        running = true;
        recorder.startRecording();
        player.play();

        recordingThread = new Thread(() -> {
            byte[] buffer = new byte[4096];

            while (running && socket != null) {
                int count = recorder.read(buffer, 0, buffer.length);

                if (count > 0) {
                    byte[] chunk = new byte[count];
                    System.arraycopy(buffer, 0, chunk, 0, count);

                    try {
                        JSONObject packet = new JSONObject();
                        packet.put("type", "audio");
                        packet.put("data",
                            Base64.encodeToString(chunk, Base64.NO_WRAP));
                        socket.send(packet.toString());
                    } catch (Exception e) {
                        android.util.Log.e("CutieVoice", "Send error", e);
                    }
                }
            }
        }, "CutieVoiceMic");

        recordingThread.start();
    }

    private void playAudio(byte[] audio) {
        if (player != null &&
            player.getPlayState() == AudioTrack.PLAYSTATE_PLAYING) {
            player.write(audio, 0, audio.length);
        }
    }

    private Notification buildNotification() {
        Intent stopIntent = new Intent(this, BackgroundVoiceService.class);
        stopIntent.setAction(ACTION_STOP);

        PendingIntent stopPending = PendingIntent.getService(
            this, 702, stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT |
            (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0)
        );

        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("Cutie AI Live Voice")
            .setContentText("Background voice is active")
            .setOngoing(true)
            .addAction(android.R.drawable.ic_media_pause,
                "Stop Voice", stopPending)
            .build();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL, "Cutie Live Voice",
                NotificationManager.IMPORTANCE_LOW
            );
            getSystemService(NotificationManager.class)
                .createNotificationChannel(channel);
        }
    }

    private void stopVoice() {
        running = false;

        try {
            if (recorder != null) {
                recorder.stop();
                recorder.release();
                recorder = null;
            }
        } catch (Exception ignored) {}

        try {
            if (player != null) {
                player.stop();
                player.release();
                player = null;
            }
        } catch (Exception ignored) {}

        if (socket != null) {
            socket.close(1000, "Voice stopped");
            socket = null;
        }

        if (client != null) {
            client.dispatcher().executorService().shutdown();
            client = null;
        }

        stopForeground(true);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        stopVoice();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
