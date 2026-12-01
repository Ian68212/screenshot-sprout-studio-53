package br.com.rodrinoxpro.portal;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class WebphoneDiagnostics {
    private static final Pattern INVITE_RESPONSE = Pattern.compile("(?m)^SIP/2\\.0 ([3-6][0-9]{2})(?: |\\r?$)");
    private static final Pattern INVITE_SEQUENCE = Pattern.compile("(?mi)^CSeq:[ \\t]*\\d+[ \\t]+INVITE[ \\t]*\\r?$");
    private static final Pattern OUTGOING_INVITE = Pattern.compile("(?m)^INVITE sip:");

    private boolean outgoing;
    private boolean established;
    private boolean canceled;
    private boolean sent;
    private String cause;
    private String sipStatus;

    void reset() {
        outgoing = false;
        established = false;
        canceled = false;
        sent = false;
        cause = null;
        sipStatus = null;
    }

    void beginOutgoingCall() {
        reset();
        outgoing = true;
    }

    boolean observe(String message) {
        if (!outgoing) return false;
        if (message.endsWith("Inviter.cancel")) canceled = true;
        if (message.endsWith("Session foi estabelecida.")) established = true;
        if (message.contains("Sending WebSocket message:") && OUTGOING_INVITE.matcher(message).find()) {
            sent = true;
            sipStatus = null;
        }
        if (message.contains("Received WebSocket") && INVITE_SEQUENCE.matcher(message).find()) {
            Matcher response = INVITE_RESPONSE.matcher(message);
            if (response.find()) sipStatus = response.group(1);
        }
        if (message.contains("getDescription failed")) {
            if (message.contains("NotAllowedError") || message.contains("PermissionDeniedError")) {
                cause = "O Webphone não conseguiu acessar o microfone do Android.";
            } else if (message.contains("NotFoundError") || message.contains("NotReadableError")
                || message.contains("TrackStartError") || message.contains("AbortError")) {
                cause = "O Android não conseguiu iniciar a captura do microfone.";
            } else {
                cause = "O Webphone não conseguiu preparar o áudio da chamada (WebRTC).";
            }
            return true;
        }
        return message.trim().equals("Session foi finalizada.");
    }

    String takeFailure() {
        String failure = null;
        if (outgoing && !canceled && !established) {
            if (cause != null) failure = cause;
            else if (sipStatus != null) failure = "A telefonia respondeu com o código SIP " + sipStatus + ".";
            else if (sent) failure = "O Webphone enviou a solicitação de chamada, mas não registrou uma resposta final de falha.";
            else failure = "O Webphone encerrou a tentativa antes de registrar o envio da chamada.";
        }
        reset();
        return failure;
    }
}
