package br.com.rodrinoxpro.portal;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.webkit.CookieManager;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.Signature;
import java.security.spec.ECGenParameterSpec;
import java.util.Objects;
import org.json.JSONException;
import org.json.JSONObject;

final class PortalDeviceSession {
    static final String USER_AGENT = "RodrinoxDevice/1";
    private static final String KEY_ALIAS = "rodrinox.portal.dispositivo.v1";

    private PortalDeviceSession() {}

    static synchronized String publicKey() {
        try {
            KeyStore keys = loadKeys();
            if (!keys.containsAlias(KEY_ALIAS)) {
                KeyPairGenerator generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore");
                generator.initialize(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_SIGN)
                    .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
                    .setDigests(KeyProperties.DIGEST_SHA256).build());
                generator.generateKeyPair();
            }
            return Base64.encodeToString(keys.getCertificate(KEY_ALIAS).getPublicKey().getEncoded(), Base64.NO_WRAP);
        } catch (GeneralSecurityException | IOException | RuntimeException unavailable) {
            return null;
        }
    }

    static synchronized boolean restore(String previousCookie) {
        try {
            CookieManager cookies = CookieManager.getInstance();
            if (!Objects.equals(previousCookie, cookies.getCookie(PortalRequest.API))) return false;
            KeyStore keys = loadKeys();
            KeyStore.Entry stored = keys.getEntry(KEY_ALIAS, null);
            if (!(stored instanceof KeyStore.PrivateKeyEntry)) return false;
            KeyStore.PrivateKeyEntry key = (KeyStore.PrivateKeyEntry) stored;
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(key.getCertificate().getPublicKey().getEncoded());
            StringBuilder identifier = new StringBuilder(64);
            for (byte value : digest) identifier.append(Character.forDigit((value >>> 4) & 15, 16))
                .append(Character.forDigit(value & 15, 16));
            JSONObject response = (JSONObject) PortalRequest.deviceSession("desafio",
                new JSONObject().put("id", identifier.toString()), null);
            String challenge = response.getString("desafio");
            if (!challenge.matches("[a-f0-9]{64}")) return false;

            Signature proof = Signature.getInstance("SHA256withECDSA");
            proof.initSign(key.getPrivateKey());
            proof.update(("rodrinoxpro:sessao-app:v1:" + identifier + ":" + challenge).getBytes(StandardCharsets.UTF_8));
            JSONObject body = new JSONObject().put("id", identifier.toString()).put("desafio", challenge)
                .put("assinatura", Base64.encodeToString(proof.sign(), Base64.NO_WRAP));
            String[] sessionCookie = new String[1];
            PortalRequest.deviceSession("renovar", body, sessionCookie);
            if (sessionCookie[0] == null || !Objects.equals(previousCookie, cookies.getCookie(PortalRequest.API))) return false;
            cookies.setCookie(PortalRequest.ORIGIN + "/colaborador/", sessionCookie[0]);
            cookies.flush();
            return true;
        } catch (GeneralSecurityException | IOException | JSONException | RuntimeException unavailable) {
            return false;
        }
    }

    private static KeyStore loadKeys() throws GeneralSecurityException, IOException {
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        return keys;
    }
}
