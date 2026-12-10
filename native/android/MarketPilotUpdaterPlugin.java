package com.marketpilot.lab;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "MarketPilotUpdater")
public class MarketPilotUpdaterPlugin extends Plugin {
    private static final String APP_ID = "com.marketpilot.lab";
    private static final String MANIFEST_URL =
        "https://github.com/Abolfazlsoltan/MarketPilot-Lab/releases/latest/download/MarketPilot-update.json";
    private static final String APK_URL =
        "https://github.com/Abolfazlsoltan/MarketPilot-Lab/releases/latest/download/MarketPilot.apk";
    private static final String APK_NAME = "MarketPilot.apk";
    private static final long MAX_APK_BYTES = 150L * 1024L * 1024L;
    private static final Pattern SHA256_PATTERN = Pattern.compile("^[a-fA-F0-9]{64}$");
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void checkForUpdate(PluginCall call) {
        executor.execute(() -> {
            try {
                JSONObject manifest = fetchManifest();
                PackageInfo installed = getContext().getPackageManager()
                    .getPackageInfo(getContext().getPackageName(), 0);
                long currentCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? installed.getLongVersionCode()
                    : installed.versionCode;
                int latestCode = manifest.getInt("version_code");

                JSObject result = new JSObject();
                result.put("hasUpdate", latestCode > currentCode);
                result.put("currentVersion", installed.versionName == null ? "" : installed.versionName);
                result.put("latestVersion", manifest.getString("version_name"));
                result.put("versionCode", latestCode);
                result.put("sha256", manifest.getString("sha256").toLowerCase(Locale.ROOT));
                result.put("releaseNotes", manifest.optString("release_notes", ""));
                call.resolve(result);
            } catch (Exception error) {
                call.reject("بررسی نسخه منتشرشده انجام نشد: " + safeMessage(error), error);
            }
        });
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String requestedSha = call.getString("sha256", "").toLowerCase(Locale.ROOT);
        if (!SHA256_PATTERN.matcher(requestedSha).matches()) {
            call.reject("شناسه صحت فایل معتبر نیست.");
            return;
        }

        executor.execute(() -> {
            try {
                JSONObject manifest = fetchManifest();
                validateManifest(manifest);
                String manifestSha = manifest.getString("sha256").toLowerCase(Locale.ROOT);
                if (!MessageDigest.isEqual(
                    requestedSha.getBytes(StandardCharsets.US_ASCII),
                    manifestSha.getBytes(StandardCharsets.US_ASCII)
                )) {
                    throw new IllegalStateException("اطلاعات نسخه تغییر کرده است؛ دوباره بررسی نسخه را اجرا کن.");
                }

                PackageInfo installed = getContext().getPackageManager()
                    .getPackageInfo(getContext().getPackageName(), 0);
                long currentCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? installed.getLongVersionCode()
                    : installed.versionCode;
                if (manifest.getInt("version_code") <= currentCode) {
                    throw new IllegalStateException("نسخه جدیدتری برای نصب وجود ندارد.");
                }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    && !getContext().getPackageManager().canRequestPackageInstalls()) {
                    getActivity().runOnUiThread(() -> {
                        try {
                            Intent settings = new Intent(
                                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:" + getContext().getPackageName())
                            );
                            getActivity().startActivity(settings);
                            JSObject result = new JSObject();
                            result.put("status", "permission_required");
                            call.resolve(result);
                        } catch (Exception error) {
                            call.reject("باز کردن تنظیمات اجازه نصب ممکن نشد: " + safeMessage(error), error);
                        }
                    });
                    return;
                }

                File apkFile = downloadAndVerify(manifestSha);
                getActivity().runOnUiThread(() -> {
                    try {
                        Uri apkUri = FileProvider.getUriForFile(
                            getContext(),
                            getContext().getPackageName() + ".fileprovider",
                            apkFile
                        );
                        Intent installIntent = new Intent(Intent.ACTION_VIEW);
                        installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                        installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        getActivity().startActivity(installIntent);

                        JSObject result = new JSObject();
                        result.put("status", "installer_opened");
                        call.resolve(result);
                    } catch (Exception error) {
                        call.reject("باز کردن نصب‌کننده اندروید ممکن نشد: " + safeMessage(error), error);
                    }
                });
            } catch (Exception error) {
                call.reject("آماده‌سازی نسخه جدید ناموفق بود: " + safeMessage(error), error);
            }
        });
    }

    private JSONObject fetchManifest() throws Exception {
        JSONObject manifest = new JSONObject(readText(MANIFEST_URL, 1024 * 1024));
        validateManifest(manifest);
        return manifest;
    }

    private void validateManifest(JSONObject manifest) throws Exception {
        if (!APP_ID.equals(manifest.optString("app_id"))) {
            throw new IllegalStateException("شناسه برنامه در فایل نسخه معتبر نیست.");
        }
        if (!APK_NAME.equals(manifest.optString("apk_name"))) {
            throw new IllegalStateException("نام فایل نسخه منتشرشده معتبر نیست.");
        }
        if (manifest.optInt("version_code", 0) <= 0 || manifest.optString("version_name", "").isEmpty()) {
            throw new IllegalStateException("شماره نسخه در فایل انتشار معتبر نیست.");
        }
        if (!SHA256_PATTERN.matcher(manifest.optString("sha256", "")).matches()) {
            throw new IllegalStateException("چکیده امنیتی فایل منتشرشده معتبر نیست.");
        }
    }

    private String readText(String address, int maxBytes) throws Exception {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(address).openConnection();
            connection.setRequestMethod("GET");
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(25000);
            connection.setInstanceFollowRedirects(true);
            connection.setRequestProperty("User-Agent", "MarketPilot-Android");
            connection.setRequestProperty("Accept", "application/json");
            int status = connection.getResponseCode();
            if (status != HttpURLConnection.HTTP_OK) {
                throw new IllegalStateException("سرویس انتشار پاسخ " + status + " برگرداند.");
            }
            validateFinalHost(connection.getURL());
            try (InputStream input = connection.getInputStream();
                 ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int count;
                int total = 0;
                while ((count = input.read(buffer)) != -1) {
                    total += count;
                    if (total > maxBytes) throw new IllegalStateException("فایل اطلاعات نسخه بیش از حد بزرگ است.");
                    output.write(buffer, 0, count);
                }
                return output.toString(StandardCharsets.UTF_8.name());
            }
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private File downloadAndVerify(String expectedSha) throws Exception {
        HttpURLConnection connection = null;
        File updateDirectory = new File(getContext().getCacheDir(), "marketpilot-updates");
        if (!updateDirectory.exists() && !updateDirectory.mkdirs()) {
            throw new IllegalStateException("فضای موقت دریافت فایل ساخته نشد.");
        }
        File apkFile = new File(updateDirectory, APK_NAME);
        if (apkFile.exists() && !apkFile.delete()) {
            throw new IllegalStateException("فایل موقت قبلی پاک نشد.");
        }

        try {
            connection = (HttpURLConnection) new URL(APK_URL).openConnection();
            connection.setRequestMethod("GET");
            connection.setConnectTimeout(20000);
            connection.setReadTimeout(60000);
            connection.setInstanceFollowRedirects(true);
            connection.setRequestProperty("User-Agent", "MarketPilot-Android");
            connection.setRequestProperty("Accept", "application/octet-stream");
            int status = connection.getResponseCode();
            if (status != HttpURLConnection.HTTP_OK) {
                throw new IllegalStateException("دریافت فایل نسخه با پاسخ " + status + " متوقف شد.");
            }
            validateFinalHost(connection.getURL());
            long declaredSize = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
                ? connection.getContentLengthLong()
                : connection.getContentLength();
            if (declaredSize > MAX_APK_BYTES) {
                throw new IllegalStateException("حجم فایل نصب از حد مجاز بیشتر است.");
            }

            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (InputStream input = connection.getInputStream();
                 OutputStream output = new FileOutputStream(apkFile)) {
                byte[] buffer = new byte[32768];
                int count;
                long total = 0;
                while ((count = input.read(buffer)) != -1) {
                    total += count;
                    if (total > MAX_APK_BYTES) {
                        throw new IllegalStateException("حجم فایل نصب از حد مجاز بیشتر است.");
                    }
                    digest.update(buffer, 0, count);
                    output.write(buffer, 0, count);
                }
                output.flush();
            }

            String actualSha = toHex(digest.digest());
            if (!MessageDigest.isEqual(
                expectedSha.toLowerCase(Locale.ROOT).getBytes(StandardCharsets.US_ASCII),
                actualSha.getBytes(StandardCharsets.US_ASCII)
            )) {
                apkFile.delete();
                throw new SecurityException("صحت فایل APK تأیید نشد؛ نصب متوقف شد.");
            }
            return apkFile;
        } catch (Exception error) {
            if (apkFile.exists()) apkFile.delete();
            throw error;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private void validateFinalHost(URL url) throws Exception {
        String protocol = url.getProtocol().toLowerCase(Locale.ROOT);
        String host = url.getHost().toLowerCase(Locale.ROOT);
        boolean allowedHost = host.equals("github.com") || host.equals("release-assets.githubusercontent.com") || host.equals("objects.githubusercontent.com") || host.endsWith(".githubusercontent.com");
        if (!"https".equals(protocol) || !allowedHost) {
            throw new SecurityException("میزبان دریافت فایل معتبر نیست.");
        }
    }

    private String toHex(byte[] bytes) {
        StringBuilder builder = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) builder.append(String.format(Locale.ROOT, "%02x", value));
        return builder.toString();
    }

    private String safeMessage(Exception error) {
        String message = error.getMessage();
        return message == null || message.trim().isEmpty() ? "خطای ارتباط یا فایل" : message;
    }
}
