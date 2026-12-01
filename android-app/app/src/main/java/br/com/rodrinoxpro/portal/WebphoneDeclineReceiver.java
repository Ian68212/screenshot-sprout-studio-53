package br.com.rodrinoxpro.portal;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public final class WebphoneDeclineReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        String key = intent.getStringExtra(PortalNotifications.ANSWER_KEY);
        if (PortalNotifications.isRingingKey(key)) MainActivity.declineCurrentRamal();
    }
}
