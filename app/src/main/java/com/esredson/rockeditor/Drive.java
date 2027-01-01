package com.esredson.rockeditor;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.IntentSender;

import com.google.android.gms.auth.api.identity.AuthorizationClient;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;
import com.google.android.gms.tasks.Tasks;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/**
 * Sends requests to the Google Drive API for the page. The page says what to ask (see
 * web/src/drive.js); this class adds the person's permission, which the page never sees, and talks
 * to Google Drive only.
 */
final class Drive {
    /** Opening any file the person chooses, inside the app, needs access to the whole Drive. */
    private static final String SCOPE = "https://www.googleapis.com/auth/drive";
    private static final String SERVER = "https://www.googleapis.com";
    private static final int MAX_BYTES = 5 * 1024 * 1024;

    private final Activity activity;
    private final int requestCode;
    private final AuthorizationClient google;
    private final LinkedBlockingQueue<Object> consent = new LinkedBlockingQueue<>();

    Drive(Activity activity, int requestCode) {
        this.activity = activity;
        this.requestCode = requestCode;
        google = Identity.getAuthorizationClient(activity);
    }

    private static final class Refused extends Exception {
        final String code;
        final String detail;

        Refused(String code, String detail) {
            this.code = code;
            this.detail = detail;
        }
    }

    /**
     * Takes {method, path, type, body, charset, raw, interactive}. Answers {status, body}, or with
     * "raw" {status, text, charset}, or {error, detail} when there is no answer from Google Drive.
     */
    JSONObject call(JSONObject request) throws JSONException {
        JSONObject reply = new JSONObject();
        try {
            String path = request.getString("path");
            if (!path.startsWith("/drive/v3/") && !path.startsWith("/upload/drive/v3/")) {
                throw new Refused("failed", "Not a Google Drive address");
            }
            String token = token(request.optBoolean("interactive"));
            if (!send(request, path, token, reply)) {
                forget(token); // it expired: ask for a new one, once
                reply = new JSONObject();
                if (!send(request, path, token(request.optBoolean("interactive")), reply)) {
                    throw new Refused("auth", "");
                }
            }
        } catch (Refused e) {
            reply = new JSONObject().put("error", e.code).put("detail", e.detail);
        } catch (IOException e) {
            reply = new JSONObject().put("error", "offline").put("detail", String.valueOf(e.getMessage()));
        }
        return reply;
    }

    /** False when Google no longer accepts the token. */
    private boolean send(JSONObject request, String path, String token, JSONObject reply)
            throws IOException, JSONException, Refused {
        HttpURLConnection http = (HttpURLConnection) new URL(SERVER + path).openConnection();
        try {
            http.setConnectTimeout(15000);
            http.setReadTimeout(30000);
            http.setRequestMethod(request.getString("method"));
            http.setRequestProperty("Authorization", "Bearer " + token);
            if (request.has("body")) {
                String body = request.getString("body");
                String charset = TextCodec.charsetFor(body, request.optString("charset", "UTF-8"));
                byte[] bytes = TextCodec.encode(body, charset);
                http.setDoOutput(true);
                http.setFixedLengthStreamingMode(bytes.length);
                http.setRequestProperty("Content-Type", request.optString("type", "application/json; charset=utf-8"));
                try (OutputStream out = http.getOutputStream()) {
                    out.write(bytes);
                }
                reply.put("charset", charset);
            }
            int status = http.getResponseCode();
            if (status == 401) return false;
            reply.put("status", status);
            byte[] answer = read(status < 400 ? http.getInputStream() : http.getErrorStream());
            if (request.optBoolean("raw") && status < 400) {
                if (!TextCodec.decode(answer, reply)) throw new Refused("binary", "");
            } else {
                reply.put("body", new String(answer, "UTF-8"));
            }
            return true;
        } finally {
            http.disconnect();
        }
    }

    private static byte[] read(InputStream in) throws IOException, Refused {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        if (in == null) return out.toByteArray();
        try {
            byte[] part = new byte[16384];
            for (int n; (n = in.read(part)) > 0; ) {
                out.write(part, 0, n);
                if (out.size() > MAX_BYTES) throw new Refused("size", "");
            }
        } finally {
            in.close();
        }
        return out.toByteArray();
    }

    /* ---------- the person's permission ---------- */

    /**
     * A token for Google Drive. Google Play services remembers the permission, so this normally
     * shows nothing. Only an interactive call, one that follows a tap, may show Google's own
     * account and consent screens. One at a time, never on the main thread.
     */
    private synchronized String token(boolean interactive) throws Refused {
        List<Scope> scopes = Collections.singletonList(new Scope(SCOPE));
        AuthorizationRequest request = AuthorizationRequest.builder().setRequestedScopes(scopes).build();
        try {
            AuthorizationResult result = Tasks.await(google.authorize(request), 30, TimeUnit.SECONDS);
            if (result.hasResolution()) {
                if (!interactive) throw new Refused("auth", "");
                result = askPerson(result.getPendingIntent());
            }
            if (result.getAccessToken() == null || !result.getGrantedScopes().contains(SCOPE)) {
                throw new Refused("auth", "");
            }
            return result.getAccessToken();
        } catch (ExecutionException e) {
            Throwable cause = e.getCause();
            throw cause instanceof ApiException ? refusal((ApiException) cause)
                    : new Refused("setup", String.valueOf(cause));
        } catch (TimeoutException e) {
            throw new Refused("offline", "Google didn't answer");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new Refused("offline", "");
        }
    }

    private AuthorizationResult askPerson(final PendingIntent screen) throws Refused, InterruptedException {
        consent.clear();
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    activity.startIntentSenderForResult(screen.getIntentSender(), requestCode, null, 0, 0, 0);
                } catch (IntentSender.SendIntentException | RuntimeException e) {
                    consent.add(new Refused("auth", String.valueOf(e.getMessage())));
                }
            }
        });
        Object answer = consent.poll(5, TimeUnit.MINUTES);
        if (answer instanceof AuthorizationResult) return (AuthorizationResult) answer;
        throw answer instanceof Refused ? (Refused) answer : new Refused("auth", "");
    }

    /** The result of Google's consent screen. */
    void onConsent(Intent data) {
        try {
            consent.add(google.getAuthorizationResultFromIntent(data));
        } catch (ApiException e) {
            consent.add(refusal(e));
        } catch (RuntimeException e) {
            consent.add(new Refused("auth", ""));
        }
    }

    private static Refused refusal(ApiException e) {
        int code = e.getStatusCode();
        String detail = code + " " + e.getMessage();
        if (code == CommonStatusCodes.NETWORK_ERROR || code == CommonStatusCodes.TIMEOUT) return new Refused("offline", detail);
        if (code == CommonStatusCodes.CANCELED) return new Refused("auth", "");
        return new Refused("setup", detail); // most often an app that Google doesn't know yet
    }

    private void forget(String token) throws Refused {
        try {
            Tasks.await(google.clearToken(ClearTokenRequest.builder().setToken(token).build()), 15, TimeUnit.SECONDS);
        } catch (ExecutionException | TimeoutException e) {
            throw new Refused("auth", "");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new Refused("offline", "");
        }
    }

    /** Takes the permission back at Google, so that the next use asks for an account again. */
    JSONObject disconnect() throws JSONException {
        try {
            String token = token(false);
            HttpURLConnection http = (HttpURLConnection) new URL("https://oauth2.googleapis.com/revoke").openConnection();
            try {
                http.setConnectTimeout(15000);
                http.setReadTimeout(30000);
                http.setRequestMethod("POST");
                http.setDoOutput(true);
                http.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
                try (OutputStream out = http.getOutputStream()) {
                    out.write(("token=" + URLEncoder.encode(token, "UTF-8")).getBytes("UTF-8"));
                }
                if (http.getResponseCode() >= 400) return new JSONObject().put("error", "failed");
            } finally {
                http.disconnect();
            }
            forget(token);
            return new JSONObject();
        } catch (Refused e) {
            return e.code.equals("auth") ? new JSONObject() : new JSONObject().put("error", e.code);
        } catch (IOException e) {
            return new JSONObject().put("error", "offline");
        }
    }
}
