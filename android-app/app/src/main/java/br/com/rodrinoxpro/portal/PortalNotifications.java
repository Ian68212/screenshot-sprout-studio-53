package br.com.rodrinoxpro.portal;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Person;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import java.util.List;
import java.util.UUID;
import org.json.JSONObject;

final class PortalNotifications {
    static final String PORTAL_SECTION = "br.com.rodrinoxpro.notificacao.SECAO";
    static final String ANSWER_KEY = "br.com.rodrinoxpro.notificacao.ATENDER";
    static final String SHOW_CALL = "br.com.rodrinoxpro.notificacao.CHAMADA";
    static final String CHAT = "chat";
    static final String MAIL = "email";
    static final String ATTENDANCE = "atendimento";
    static final String PHONE = "telefonia";
    static final int CALL_ID = 4100;
    static final String ACTIVE_CHANNEL = "rodrinox_ramal_ativo";
    private static final String CALL_CHANNEL = "rodrinox_chamadas_ramal";
    private static volatile String ringingKey;

    private PortalNotifications() {}

    static void channels(Context context) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(CHAT, "Chat interno", NotificationManager.IMPORTANCE_HIGH));
        manager.createNotificationChannel(new NotificationChannel(MAIL, "E-mail corporativo", NotificationManager.IMPORTANCE_DEFAULT));
        manager.createNotificationChannel(new NotificationChannel(ATTENDANCE, "Central de Atendimento", NotificationManager.IMPORTANCE_HIGH));
        manager.createNotificationChannel(new NotificationChannel(ACTIVE_CHANNEL, "Ramal disponível", NotificationManager.IMPORTANCE_LOW));
        NotificationChannel calls = new NotificationChannel(CALL_CHANNEL, "Ligações para o seu ramal", NotificationManager.IMPORTANCE_HIGH);
        AudioAttributes attributes = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
        calls.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), attributes);
        calls.enableVibration(true);
        calls.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        manager.createNotificationChannel(calls);
    }

    static boolean permitted(Context context) {
        return (Build.VERSION.SDK_INT < 33 || context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)
            && context.getSystemService(NotificationManager.class).areNotificationsEnabled();
    }

    private static Notification.Builder builder(Context context, String channel) {
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(context, channel) : new Notification.Builder(context);
        return builder.setSmallIcon(context.getApplicationInfo().icon).setVisibility(Notification.VISIBILITY_PRIVATE);
    }

    private static PendingIntent open(Context context, String section, String key, int code) {
        Intent intent = new Intent(context, MainActivity.class)
            .setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(PORTAL_SECTION, section);
        if (key != null) intent.putExtra(ANSWER_KEY, key);
        if (PHONE.equals(section) && code != 4104) intent.putExtra(SHOW_CALL, ringingKey);
        return PendingIntent.getActivity(context, code, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void message(Context context, String section, String title, String body) {
        if (!permitted(context)) return;
        channels(context);
        int id = 4200 + Math.abs(section.hashCode() % 300);
        Notification.Builder alert = builder(context, section).setContentTitle(title).setContentText(body)
            .setCategory(Notification.CATEGORY_MESSAGE).setAutoCancel(true).setContentIntent(open(context, section, null, id));
        if (Build.VERSION.SDK_INT < 26) alert.setDefaults(Notification.DEFAULT_ALL).setPriority(Notification.PRIORITY_HIGH);
        context.getSystemService(NotificationManager.class).notify(id, alert.build());
    }

    static void applyDialerState(Context context, JSONObject state, List<WebphoneDirectory.Extension> directory) {
        if (state.optBoolean("ringing")) {
            String caller = state.optString("caller");
            WebphoneDirectory.Extension collaborator = WebphoneDirectory.findCaller(
                directory, caller, state.optString("callerExtension"));
            incoming(context, caller, collaborator);
        } else endCall(context);
    }

    private static synchronized void incoming(Context context, String caller, WebphoneDirectory.Extension collaborator) {
        if (!permitted(context)) return;
        channels(context);
        if (ringingKey != null) return;
        ringingKey = UUID.randomUUID().toString();
        String label = caller.trim().isEmpty() ? "Ligação para seu ramal" : caller.trim();
        String description = "Chamada recebida";
        if (collaborator != null) {
            String extension = "Ramal " + collaborator.number;
            label = collaborator.name.isEmpty() ? extension : collaborator.name;
            if (!collaborator.name.isEmpty()) description += " · " + extension;
        }
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        PendingIntent show = open(context, PHONE, null, 4101);
        PendingIntent answer = open(context, PHONE, ringingKey, 4102);
        Intent rejectIntent = new Intent(context, WebphoneDeclineReceiver.class).putExtra(ANSWER_KEY, ringingKey);
        PendingIntent reject = PendingIntent.getBroadcast(context, 4103, rejectIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder alert = builder(context, CALL_CHANNEL).setCategory(Notification.CATEGORY_CALL)
            .setContentTitle(label).setContentText(description).setOngoing(true).setContentIntent(show);
        if (Build.VERSION.SDK_INT >= 31) {
            Person person = new Person.Builder().setName(label).setImportant(true).build();
            alert.setStyle(Notification.CallStyle.forIncomingCall(person, reject, answer));
        } else {
            alert.addAction(new Notification.Action.Builder(null, "Atender", answer).build());
            alert.addAction(new Notification.Action.Builder(null, "Recusar", reject).build());
        }
        if (Build.VERSION.SDK_INT >= 26) alert.setTimeoutAfter(40000);
        else alert.setPriority(Notification.PRIORITY_MAX).setDefaults(Notification.DEFAULT_VIBRATE)
            .setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE));
        if (Build.VERSION.SDK_INT < 34 || manager.canUseFullScreenIntent()) alert.setFullScreenIntent(show, true);
        Notification notification = alert.build();
        if (Build.VERSION.SDK_INT >= 26) notification.flags |= Notification.FLAG_INSISTENT;
        manager.notify(CALL_ID, notification);
    }

    static boolean isRingingKey(String key) {
        return key != null && key.equals(ringingKey);
    }

    static synchronized void endCall(Context context) {
        if (ringingKey == null) return;
        ringingKey = null;
        context.getSystemService(NotificationManager.class).cancel(CALL_ID);
    }

    static Notification activeLine(Context context, boolean lineOnline) {
        channels(context);
        String title = lineOnline ? "Ramal Rodrinoxpro disponível" : "Avisos da Rodrinoxpro ativos";
        String detail = lineOnline ? "Pronto para receber ligações internas e mensagens" : "Monitorando o Chat Interno";
        return builder(context, ACTIVE_CHANNEL).setContentTitle(title)
            .setContentText(detail).setOngoing(true)
            .setContentIntent(open(context, lineOnline ? PHONE : CHAT, null, 4104)).build();
    }

    static String section(String value) {
        if (CHAT.equals(value) || MAIL.equals(value) || ATTENDANCE.equals(value) || PHONE.equals(value)) return value;
        return null;
    }
}
