package br.com.rodrinoxpro.portal;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

public final class RodrinoxMessagingService extends FirebaseMessagingService {
    @Override public void onNewToken(String token) {
        InboxNotificationsWorker.refresh(this);
    }

    @Override public void onMessageReceived(RemoteMessage message) {
        Map<String, String> data = message.getData();
        String section = PortalNotifications.section(data.get("type"));
        if (section == null) section = PortalNotifications.CHAT;
        if (PortalNotifications.PHONE.equals(section)) return;
        String title = data.get("title");
        String text = data.get("body");
        InboxNotificationsWorker.markPush(this, section);
        PortalNotifications.message(this, section, title == null ? "Rodrinoxpro" : title,
            text == null ? "Você recebeu um novo aviso." : text);
    }
}
