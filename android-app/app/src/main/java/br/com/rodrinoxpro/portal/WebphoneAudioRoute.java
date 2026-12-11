package br.com.rodrinoxpro.portal;

import android.app.Activity;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;

final class WebphoneAudioRoute {
    private final Activity activity;
    private final AudioManager audio;
    private boolean active;
    private int previousMode;
    private int previousVolumeStream;
    private boolean previousSpeakerphone;
    private int appliedRoute;

    WebphoneAudioRoute(Activity activity) {
        this.activity = activity;
        audio = activity.getSystemService(AudioManager.class);
    }

    void select(int route) {
        if (audio == null) return;
        if (route == 0) {
            release();
            return;
        }
        try {
            if (audio.getMode() == AudioManager.MODE_IN_CALL) return;
            if (!active) {
                previousMode = audio.getMode();
                previousVolumeStream = activity.getVolumeControlStream();
                if (Build.VERSION.SDK_INT < 31) previousSpeakerphone = audio.isSpeakerphoneOn();
                active = true;
                activity.setVolumeControlStream(AudioManager.STREAM_VOICE_CALL);
            }
            if (audio.getMode() != AudioManager.MODE_IN_COMMUNICATION) {
                audio.setMode(AudioManager.MODE_IN_COMMUNICATION);
                appliedRoute = 0;
            }
            boolean speaker = route == 2;
            if (Build.VERSION.SDK_INT >= 31) {
                AudioDeviceInfo current = audio.getCommunicationDevice();
                int deviceType = speaker ? AudioDeviceInfo.TYPE_BUILTIN_SPEAKER : AudioDeviceInfo.TYPE_BUILTIN_EARPIECE;
                if (appliedRoute == route && current != null && current.getType() == deviceType) return;
                for (AudioDeviceInfo device : audio.getAvailableCommunicationDevices()) {
                    if (device.getType() == deviceType) {
                        if (audio.setCommunicationDevice(device)) appliedRoute = route;
                        return;
                    }
                }
                if (appliedRoute != route) {
                    audio.clearCommunicationDevice();
                    appliedRoute = route;
                }
            } else if (appliedRoute != route || audio.isSpeakerphoneOn() != speaker) {
                audio.setSpeakerphoneOn(speaker);
                appliedRoute = route;
            }
        } catch (SecurityException | IllegalArgumentException ignored) {
            // Android can change the available devices before selection completes.
        }
    }

    void release() {
        if (!active) return;
        active = false;
        appliedRoute = 0;
        try {
            if (Build.VERSION.SDK_INT >= 31) audio.clearCommunicationDevice();
            else if (audio.getMode() != AudioManager.MODE_IN_CALL) audio.setSpeakerphoneOn(previousSpeakerphone);
            if (audio.getMode() == AudioManager.MODE_IN_COMMUNICATION && previousMode != AudioManager.MODE_IN_CALL) {
                audio.setMode(previousMode);
            }
        } catch (SecurityException ignored) {
            // Android keeps its default route if the app can no longer change it.
        } finally {
            activity.setVolumeControlStream(previousVolumeStream);
        }
    }
}
