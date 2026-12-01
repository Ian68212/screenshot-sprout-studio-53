package br.com.rodrinoxpro.portal;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import androidx.annotation.NonNull;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import android.app.Notification;
import android.content.Context;
import java.util.Map;

public class RodrinoxMessagingService extends FirebaseMessagingService {
    private static final String MESSAGES = "rodrinox_mensagens";
    private static final String CALLS = "rodrinox_chamadas";

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        // Token must be linked to the authenticated portal user via a secure server endpoint.
        // Do not send to a public unauthenticated URL or log tokens.
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage message) {
        Map<String, String> data = message.getData();
        boolean call = "call".equals(data.get("type"));
        String title = data.get("title");
        String body = data.get("body");
        if (title == null || title.isEmpty()) title = call ? "Chamada Rodrinox Pro" : "Nova mensagem Rodrinox Pro";
        if (body == null || body.isEmpty()) body = call ? "Abra o aplicativo para atender." : "Você recebeu uma nova mensagem.";
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        String channel = call ? CALLS : MESSAGES;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel nc = new NotificationChannel(channel, call ? "Chamadas" : "Mensagens",
                call ? NotificationManager.IMPORTANCE_HIGH : NotificationManager.IMPORTANCE_DEFAULT);
            manager.createNotificationChannel(nc);
        }
        Intent intent = new Intent(this, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        String orderId = "central_pedidos".equals(data.get("type")) ? data.get("pedidoId") : null;
        int requestId = 0;
        if (orderId != null && orderId.matches("[1-9][0-9]{0,15}")) {
            intent.putExtra("pedidoId", orderId);
            intent.setData(android.net.Uri.parse("https://rodrinoxpro.com.br/colaborador/?pedido=" + orderId));
            requestId = orderId.hashCode();
        }
        PendingIntent pending = PendingIntent.getActivity(this, requestId, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, channel) : new Notification.Builder(this);
        builder.setContentTitle(title).setContentText(body)
            .setSmallIcon(android.R.drawable.ic_dialog_email)
            .setAutoCancel(true).setContentIntent(pending);
        if (Build.VERSION.SDK_INT < 26) builder.setDefaults(Notification.DEFAULT_ALL);
        if (requestId == 0) manager.notify((int)(System.currentTimeMillis() % Integer.MAX_VALUE), builder.build());
        else manager.notify("pedido:" + orderId, requestId, builder.build());
    }
}
