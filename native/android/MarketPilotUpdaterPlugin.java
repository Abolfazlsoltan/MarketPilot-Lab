package com.marketpilot.lab;

import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import org.json.JSONArray;
import java.math.BigDecimal;
import java.security.Key;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.LinkedHashMap;
import java.util.UUID;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.Mac;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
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

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        String address = call.getString("url", "").trim();
        try {
            java.net.URI parsed = new java.net.URI(address);
            String host = parsed.getHost();
            if (!"https".equalsIgnoreCase(parsed.getScheme())
                || host == null
                || parsed.getUserInfo() != null
                || (parsed.getPort() != -1 && parsed.getPort() != 443)
                || !isAllowedProviderHost(host.toLowerCase(Locale.ROOT))) {
                call.reject("نشانی سرویس خارجی معتبر یا مجاز نیست.");
                return;
            }

            Uri target = Uri.parse(parsed.toASCIIString());
            getActivity().runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_VIEW, target);
                    intent.addCategory(Intent.CATEGORY_BROWSABLE);
                    getActivity().startActivity(intent);
                    JSObject result = new JSObject();
                    result.put("status", "opened");
                    call.resolve(result);
                } catch (Exception error) {
                    call.reject("بازکردن مرورگر برای سرویس انتخاب‌شده ممکن نشد.");
                }
            });
        } catch (Exception error) {
            call.reject("نشانی سرویس خارجی معتبر نیست.");
        }
    }

    private boolean isAllowedProviderHost(String host) {
        String[] allowedRoots = {
            "binance.com", "coinbase.com", "kraken.com", "bitpanda.com",
            "truelayer.com", "gocardless.com", "paypal.com", "stripe.com",
            "supabase.co", "google.com"
        };
        for (String root : allowedRoots) {
            if (host.equals(root) || host.endsWith("." + root)) return true;
        }
        return false;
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


    // Binance access is intentionally read-only. Secrets never enter browser storage
    // and are encrypted with an app-scoped AES key held by Android Keystore.
    private static final String BINANCE_PREFS = "marketpilot.binance.secure.v1";
    private static final String BINANCE_PREF_KEY = "credentials";
    private static final String BINANCE_KEYSTORE_ALIAS = "marketpilot.binance.credentials.aes.v1";
    private static final int MAX_BINANCE_RESPONSE_BYTES = 1024 * 1024;

    @PluginMethod
    public void hasBinanceCredentials(PluginCall call) {
        executor.execute(() -> {
            try {
                boolean saved = getContext()
                    .getSharedPreferences(BINANCE_PREFS, 0)
                    .contains(BINANCE_PREF_KEY);
                JSObject result = new JSObject();
                result.put("connected", saved);
                call.resolve(result);
            } catch (Exception error) {
                call.reject("وضعیت اتصال ذخیره‌شده خوانده نشد.");
            }
        });
    }

    @PluginMethod
    public void saveBinanceCredentials(PluginCall call) {
        String apiKey = call.getString("apiKey", "").trim();
        String apiSecret = call.getString("apiSecret", "").trim();
        if (apiKey.length() < 16 || apiKey.length() > 256
            || apiSecret.length() < 16 || apiSecret.length() > 256
            || containsWhitespace(apiKey) || containsWhitespace(apiSecret)) {
            call.reject("کلید API یا Secret معتبر نیست. هر دو را بدون فاصله وارد کن.");
            return;
        }

        executor.execute(() -> {
            try {
                // Verify permissions with Binance before keeping the secret on-device.
                JSONObject permissions = signedBinanceGet(
                    "/sapi/v1/account/apiRestrictions", apiKey, apiSecret
                );
                validateBinanceReadOnlyPermissions(permissions);
                JSONObject account = signedBinanceGet(
                    "/api/v3/account", apiKey, apiSecret
                );
                if (account.optJSONArray("balances") == null) {
                    throw new IllegalStateException("Binance پاسخ معتبر حساب را برنگرداند؛ کلید ذخیره نشد.");
                }

                JSONObject credentials = new JSONObject();
                credentials.put("apiKey", apiKey);
                credentials.put("apiSecret", apiSecret);
                String encrypted = encryptBinanceCredentials(credentials);
                boolean saved = getContext()
                    .getSharedPreferences(BINANCE_PREFS, 0)
                    .edit()
                    .putString(BINANCE_PREF_KEY, encrypted)
                    .commit();
                if (!saved) {
                    throw new IllegalStateException("ذخیره امن کلیدها روی دستگاه انجام نشد.");
                }
                JSObject result = new JSObject();
                result.put("saved", true);
                result.put("readOnlyVerified", true);
                call.resolve(result);
            } catch (Exception error) {
                call.reject(safeBinanceError(error));
            }
        });
    }

    @PluginMethod
    public void clearBinanceCredentials(PluginCall call) {
        executor.execute(() -> {
            try {
                boolean cleared = getContext()
                    .getSharedPreferences(BINANCE_PREFS, 0)
                    .edit()
                    .remove(BINANCE_PREF_KEY)
                    .commit();
                KeyStore store = KeyStore.getInstance("AndroidKeyStore");
                store.load(null);
                if (store.containsAlias(BINANCE_KEYSTORE_ALIAS)) {
                    store.deleteEntry(BINANCE_KEYSTORE_ALIAS);
                }
                if (!cleared) {
                    throw new IllegalStateException("حذف اطلاعات ذخیره‌شده کامل نشد.");
                }
                JSObject result = new JSObject();
                result.put("cleared", true);
                call.resolve(result);
            } catch (Exception error) {
                call.reject(safeBinanceError(error));
            }
        });
    }

    @PluginMethod
    public void fetchBinanceBalance(PluginCall call) {
        executor.execute(() -> {
            try {
                JSONObject credentials = readBinanceCredentials();
                String apiKey = credentials.getString("apiKey");
                String apiSecret = credentials.getString("apiSecret");

                // Fail closed unless Binance confirms read access and all relevant
                // trade, transfer, and withdrawal capabilities are disabled.
                JSONObject permissions = signedBinanceGet(
                    "/sapi/v1/account/apiRestrictions", apiKey, apiSecret
                );
                validateBinanceReadOnlyPermissions(permissions);

                JSONObject account = signedBinanceGet(
                    "/api/v3/account", apiKey, apiSecret
                );
                JSONArray source = account.optJSONArray("balances");
                if (source == null) {
                    throw new IllegalStateException("Binance موجودی حساب را با قالب قابل‌شناسایی برنگرداند.");
                }

                List<JSONObject> visibleBalances = new ArrayList<>();
                for (int i = 0; i < source.length(); i++) {
                    JSONObject row = source.optJSONObject(i);
                    if (row == null) continue;
                    String asset = row.optString("asset", "").trim();
                    if (asset.isEmpty() || asset.length() > 24) continue;

                    BigDecimal free = decimalBalance(row.optString("free", "0"));
                    BigDecimal locked = decimalBalance(row.optString("locked", "0"));
                    BigDecimal total = free.add(locked);
                    if (total.signum() <= 0) continue;

                    JSONObject item = new JSONObject();
                    item.put("asset", asset);
                    item.put("free", normalizedDecimal(free));
                    item.put("locked", normalizedDecimal(locked));
                    item.put("total", normalizedDecimal(total));
                    visibleBalances.add(item);
                }

                Collections.sort(visibleBalances, (left, right) ->
                    left.optString("asset").compareTo(right.optString("asset"))
                );
                JSONArray balances = new JSONArray();
                for (JSONObject item : visibleBalances) balances.put(item);

                JSObject result = new JSObject();
                result.put("exchange", "Binance");
                result.put("accountType", "SPOT");
                result.put("readOnlyVerified", true);
                result.put("ipRestricted", permissions.optBoolean("ipRestrict", false));
                result.put("balances", balances);
                result.put("assetCount", balances.length());
                result.put("updatedAt", System.currentTimeMillis());
                call.resolve(result);
            } catch (Exception error) {
                call.reject(safeBinanceError(error));
            }
        });
    }


    // Spot Testnet uses its own credentials, Android Keystore alias, preferences and
    // fixed host. No Testnet request can be redirected to the production API host.
    private static final String BINANCE_TESTNET_BASE_URL = "https://testnet.binance.vision";
    private static final String BINANCE_TESTNET_PREFS = "marketpilot.binance.testnet.secure.v1";
    private static final String BINANCE_TESTNET_PREF_KEY = "credentials";
    private static final String BINANCE_TESTNET_KEYSTORE_ALIAS = "marketpilot.binance.testnet.credentials.aes.v1";

    @PluginMethod
    public void hasBinanceTestnetCredentials(PluginCall call) {
        executor.execute(() -> {
            try {
                boolean connected = getContext()
                    .getSharedPreferences(BINANCE_TESTNET_PREFS, 0)
                    .contains(BINANCE_TESTNET_PREF_KEY);
                JSObject result = new JSObject();
                result.put("connected", connected);
                result.put("environment", "SPOT_TESTNET");
                call.resolve(result);
            } catch (Exception error) {
                call.reject("وضعیت اتصال Testnet خوانده نشد.");
            }
        });
    }

    @PluginMethod
    public void saveBinanceTestnetCredentials(PluginCall call) {
        String apiKey = call.getString("apiKey", "").trim();
        String apiSecret = call.getString("apiSecret", "").trim();
        if (apiKey.length() < 16 || apiKey.length() > 256
            || apiSecret.length() < 16 || apiSecret.length() > 256
            || containsWhitespace(apiKey) || containsWhitespace(apiSecret)) {
            call.reject("کلید API یا Secret مربوط به Testnet معتبر نیست.");
            return;
        }

        executor.execute(() -> {
            try {
                // Verify only against the fixed Spot Testnet host before storing credentials.
                JSONObject account = binanceTestnetSignedRequest(
                    "GET", "/api/v3/account", new LinkedHashMap<>(), apiKey, apiSecret
                );
                if (!account.has("canTrade") || !account.optBoolean("canTrade", false)) {
                    throw new IllegalStateException(
                        "دسترسی معامله برای این کلید Spot Testnet فعال نیست. مجوز Trade را فقط در پرتال آزمایشی فعال کن."
                    );
                }
                if (account.optJSONArray("balances") == null) {
                    throw new IllegalStateException("پاسخ حساب Testnet معتبر نیست؛ کلید ذخیره نشد.");
                }

                JSONObject credentials = new JSONObject();
                credentials.put("apiKey", apiKey);
                credentials.put("apiSecret", apiSecret);
                String encrypted = encryptBinanceTestnetCredentials(credentials);
                boolean saved = getContext()
                    .getSharedPreferences(BINANCE_TESTNET_PREFS, 0)
                    .edit()
                    .putString(BINANCE_TESTNET_PREF_KEY, encrypted)
                    .commit();
                if (!saved) {
                    throw new IllegalStateException("ذخیره امن کلید Testnet روی دستگاه انجام نشد.");
                }

                JSObject result = new JSObject();
                result.put("saved", true);
                result.put("environment", "SPOT_TESTNET");
                result.put("canTrade", true);
                call.resolve(result);
            } catch (Exception error) {
                call.reject(safeBinanceTestnetError(error));
            }
        });
    }

    @PluginMethod
    public void clearBinanceTestnetCredentials(PluginCall call) {
        executor.execute(() -> {
            try {
                boolean cleared = getContext()
                    .getSharedPreferences(BINANCE_TESTNET_PREFS, 0)
                    .edit()
                    .remove(BINANCE_TESTNET_PREF_KEY)
                    .commit();
                KeyStore store = KeyStore.getInstance("AndroidKeyStore");
                store.load(null);
                if (store.containsAlias(BINANCE_TESTNET_KEYSTORE_ALIAS)) {
                    store.deleteEntry(BINANCE_TESTNET_KEYSTORE_ALIAS);
                }
                if (!cleared) {
                    throw new IllegalStateException("حذف کلید Testnet کامل نشد.");
                }
                JSObject result = new JSObject();
                result.put("cleared", true);
                call.resolve(result);
            } catch (Exception error) {
                call.reject("حذف اتصال Testnet ناموفق بود.");
            }
        });
    }

    @PluginMethod
    public void fetchBinanceTestnetAccount(PluginCall call) {
        executor.execute(() -> {
            try {
                JSONObject credentials = readBinanceTestnetCredentials();
                JSONObject account = binanceTestnetSignedRequest(
                    "GET", "/api/v3/account", new LinkedHashMap<>(),
                    credentials.getString("apiKey"), credentials.getString("apiSecret")
                );
                if (!account.optBoolean("canTrade", false)) {
                    throw new IllegalStateException("مجوز معامله در حساب Spot Testnet فعال نیست.");
                }

                JSONArray source = account.optJSONArray("balances");
                if (source == null) {
                    throw new IllegalStateException("موجودی حساب Testnet قابل خواندن نیست.");
                }
                List<JSONObject> visible = new ArrayList<>();
                for (int i = 0; i < source.length(); i++) {
                    JSONObject row = source.optJSONObject(i);
                    if (row == null) continue;
                    String asset = row.optString("asset", "").trim();
                    if (asset.isEmpty() || asset.length() > 24) continue;
                    BigDecimal free = decimalBalance(row.optString("free", "0"));
                    BigDecimal locked = decimalBalance(row.optString("locked", "0"));
                    BigDecimal total = free.add(locked);
                    if (total.signum() <= 0) continue;
                    JSONObject item = new JSONObject();
                    item.put("asset", asset);
                    item.put("free", normalizedDecimal(free));
                    item.put("locked", normalizedDecimal(locked));
                    item.put("total", normalizedDecimal(total));
                    visible.add(item);
                }
                Collections.sort(visible, (left, right) ->
                    left.optString("asset").compareTo(right.optString("asset"))
                );
                JSONArray balances = new JSONArray();
                for (JSONObject item : visible) balances.put(item);

                JSObject result = new JSObject();
                result.put("exchange", "Binance Spot Testnet");
                result.put("environment", "SPOT_TESTNET");
                result.put("canTrade", true);
                result.put("balances", balances);
                result.put("assetCount", balances.length());
                result.put("updatedAt", System.currentTimeMillis());
                call.resolve(result);
            } catch (Exception error) {
                call.reject(safeBinanceTestnetError(error));
            }
        });
    }

    @PluginMethod
    public void placeBinanceTestnetLimitOrder(PluginCall call) {
        String symbol = call.getString("symbol", "").trim().toUpperCase(Locale.ROOT);
        String side = call.getString("side", "").trim().toUpperCase(Locale.ROOT);
        String quantityText = call.getString("quantity", "").trim();
        String priceText = call.getString("price", "").trim();

        if (!symbol.matches("^[A-Z0-9]{5,20}$")
            || !("BUY".equals(side) || "SELL".equals(side))
            || !isPlainPositiveDecimal(quantityText)
            || !isPlainPositiveDecimal(priceText)) {
            call.reject("نماد، سمت، مقدار یا قیمت سفارش Limit معتبر نیست.");
            return;
        }

        executor.execute(() -> {
            try {
                JSONObject credentials = readBinanceTestnetCredentials();
                String apiKey = credentials.getString("apiKey");
                String apiSecret = credentials.getString("apiSecret");

                JSONObject account = binanceTestnetSignedRequest(
                    "GET", "/api/v3/account", new LinkedHashMap<>(), apiKey, apiSecret
                );
                if (!account.optBoolean("canTrade", false)) {
                    throw new IllegalStateException("مجوز معامله در حساب Spot Testnet فعال نیست.");
                }

                BigDecimal quantity = new BigDecimal(quantityText);
                BigDecimal price = new BigDecimal(priceText);
                JSONObject exchangeInfo = binanceTestnetPublicGet(
                    "/api/v3/exchangeInfo?symbol=" + symbol
                );
                JSONArray symbols = exchangeInfo.optJSONArray("symbols");
                JSONObject symbolInfo = symbols == null || symbols.length() != 1
                    ? null : symbols.optJSONObject(0);
                if (symbolInfo == null || !"TRADING".equals(symbolInfo.optString("status"))) {
                    throw new IllegalStateException("این نماد در Spot Testnet برای معامله فعال نیست.");
                }
                if (!"USDT".equals(symbolInfo.optString("quoteAsset", ""))) {
                    throw new IllegalStateException("در این مرحله فقط جفت‌های دارای مظنه USDT پشتیبانی می‌شوند.");
                }
                validateBinanceTestnetLimitOrder(symbolInfo, quantity, price);
                validateBinanceTestnetAvailableBalance(account, symbolInfo, side, quantity, price);

                String clientOrderId = "mp" + UUID.randomUUID().toString().replace("-", "");
                LinkedHashMap<String, String> parameters = new LinkedHashMap<>();
                parameters.put("symbol", symbol);
                parameters.put("side", side);
                parameters.put("type", "LIMIT");
                parameters.put("timeInForce", "GTC");
                parameters.put("quantity", quantity.stripTrailingZeros().toPlainString());
                parameters.put("price", price.stripTrailingZeros().toPlainString());
                parameters.put("newClientOrderId", clientOrderId);
                parameters.put("newOrderRespType", "RESULT");

                // Preflight on Testnet first. This endpoint validates the order but does not book it.
                binanceTestnetSignedRequest(
                    "POST", "/api/v3/order/test", parameters, apiKey, apiSecret
                );
                // Only this second fixed-host request places the virtual Spot Testnet order.
                JSONObject order = binanceTestnetSignedRequest(
                    "POST", "/api/v3/order", parameters, apiKey, apiSecret
                );
                call.resolve(testnetOrderResult(order));
            } catch (Exception error) {
                call.reject(safeBinanceTestnetError(error));
            }
        });
    }

    @PluginMethod
    public void queryBinanceTestnetOrder(PluginCall call) {
        String symbol = call.getString("symbol", "").trim().toUpperCase(Locale.ROOT);
        String orderId = call.getString("orderId", "").trim();
        if (!symbol.matches("^[A-Z0-9]{5,20}$") || !isPositiveInteger(orderId)) {
            call.reject("نماد یا شناسه سفارش Testnet معتبر نیست.");
            return;
        }
        executor.execute(() -> {
            try {
                JSONObject credentials = readBinanceTestnetCredentials();
                LinkedHashMap<String, String> parameters = new LinkedHashMap<>();
                parameters.put("symbol", symbol);
                parameters.put("orderId", orderId);
                JSONObject order = binanceTestnetSignedRequest(
                    "GET", "/api/v3/order", parameters,
                    credentials.getString("apiKey"), credentials.getString("apiSecret")
                );
                call.resolve(testnetOrderResult(order));
            } catch (Exception error) {
                call.reject(safeBinanceTestnetError(error));
            }
        });
    }

    @PluginMethod
    public void cancelBinanceTestnetOrder(PluginCall call) {
        String symbol = call.getString("symbol", "").trim().toUpperCase(Locale.ROOT);
        String orderId = call.getString("orderId", "").trim();
        if (!symbol.matches("^[A-Z0-9]{5,20}$") || !isPositiveInteger(orderId)) {
            call.reject("نماد یا شناسه سفارش Testnet معتبر نیست.");
            return;
        }
        executor.execute(() -> {
            try {
                JSONObject credentials = readBinanceTestnetCredentials();
                LinkedHashMap<String, String> parameters = new LinkedHashMap<>();
                parameters.put("symbol", symbol);
                parameters.put("orderId", orderId);
                JSONObject order = binanceTestnetSignedRequest(
                    "DELETE", "/api/v3/order", parameters,
                    credentials.getString("apiKey"), credentials.getString("apiSecret")
                );
                call.resolve(testnetOrderResult(order));
            } catch (Exception error) {
                call.reject(safeBinanceTestnetError(error));
            }
        });
    }

    private boolean isPlainPositiveDecimal(String value) {
        if (value == null || value.length() > 40
            || !value.matches("^(?:[0-9]+(?:\\.[0-9]+)?|\\.[0-9]+)$")) return false;
        try {
            return new BigDecimal(value).signum() > 0;
        } catch (NumberFormatException error) {
            return false;
        }
    }

    private boolean isPositiveInteger(String value) {
        if (value == null || value.isEmpty() || value.length() > 20
            || !value.matches("^[0-9]+$")) return false;
        try {
            return Long.parseLong(value) > 0;
        } catch (NumberFormatException error) {
            return false;
        }
    }

    private void validateBinanceTestnetLimitOrder(
        JSONObject symbolInfo, BigDecimal quantity, BigDecimal price
    ) throws Exception {
        JSONArray filters = symbolInfo.optJSONArray("filters");
        if (filters == null) throw new IllegalStateException("قوانین نماد از Testnet دریافت نشد.");
        BigDecimal minPrice = BigDecimal.ZERO;
        BigDecimal maxPrice = BigDecimal.ZERO;
        BigDecimal tickSize = BigDecimal.ZERO;
        BigDecimal minQty = BigDecimal.ZERO;
        BigDecimal maxQty = BigDecimal.ZERO;
        BigDecimal stepSize = BigDecimal.ZERO;
        BigDecimal minNotional = BigDecimal.ZERO;

        for (int i = 0; i < filters.length(); i++) {
            JSONObject filter = filters.optJSONObject(i);
            if (filter == null) continue;
            String type = filter.optString("filterType", "");
            if ("PRICE_FILTER".equals(type)) {
                minPrice = new BigDecimal(filter.optString("minPrice", "0"));
                maxPrice = new BigDecimal(filter.optString("maxPrice", "0"));
                tickSize = new BigDecimal(filter.optString("tickSize", "0"));
            } else if ("LOT_SIZE".equals(type)) {
                minQty = new BigDecimal(filter.optString("minQty", "0"));
                maxQty = new BigDecimal(filter.optString("maxQty", "0"));
                stepSize = new BigDecimal(filter.optString("stepSize", "0"));
            } else if ("MIN_NOTIONAL".equals(type) || "NOTIONAL".equals(type)) {
                minNotional = new BigDecimal(filter.optString("minNotional", "0"));
            }
        }

        if ((minPrice.signum() > 0 && price.compareTo(minPrice) < 0)
            || (maxPrice.signum() > 0 && price.compareTo(maxPrice) > 0)
            || (tickSize.signum() > 0 && price.remainder(tickSize).compareTo(BigDecimal.ZERO) != 0)) {
            throw new IllegalStateException("قیمت با حداقل، حداکثر یا گام قیمت نماد هماهنگ نیست.");
        }
        if ((minQty.signum() > 0 && quantity.compareTo(minQty) < 0)
            || (maxQty.signum() > 0 && quantity.compareTo(maxQty) > 0)
            || (stepSize.signum() > 0 && quantity.remainder(stepSize).compareTo(BigDecimal.ZERO) != 0)) {
            throw new IllegalStateException("مقدار با حداقل، حداکثر یا گام سفارش نماد هماهنگ نیست.");
        }
        if (minNotional.signum() > 0
            && price.multiply(quantity).compareTo(minNotional) < 0) {
            throw new IllegalStateException("ارزش سفارش از حداقل ارزش سفارش این نماد کمتر است.");
        }
    }

    private void validateBinanceTestnetAvailableBalance(
        JSONObject account, JSONObject symbolInfo, String side,
        BigDecimal quantity, BigDecimal price
    ) throws Exception {
        String requiredAsset = "BUY".equals(side)
            ? symbolInfo.optString("quoteAsset", "")
            : symbolInfo.optString("baseAsset", "");
        BigDecimal required = "BUY".equals(side) ? quantity.multiply(price) : quantity;
        JSONArray balances = account.optJSONArray("balances");
        BigDecimal available = BigDecimal.ZERO;
        if (balances != null) {
            for (int i = 0; i < balances.length(); i++) {
                JSONObject item = balances.optJSONObject(i);
                if (item != null && requiredAsset.equals(item.optString("asset", ""))) {
                    available = decimalBalance(item.optString("free", "0"));
                    break;
                }
            }
        }
        if (available.compareTo(required) < 0) {
            throw new IllegalStateException(
                "موجودی آزاد " + requiredAsset + " در حساب آزمایشی برای این سفارش کافی نیست."
            );
        }
    }

    private JSObject testnetOrderResult(JSONObject order) throws Exception {
        JSObject result = new JSObject();
        result.put("environment", "SPOT_TESTNET");
        result.put("symbol", order.optString("symbol", ""));
        result.put("orderId", String.valueOf(order.getLong("orderId")));
        result.put("clientOrderId", order.optString("clientOrderId", ""));
        result.put("side", order.optString("side", ""));
        result.put("type", order.optString("type", ""));
        result.put("timeInForce", order.optString("timeInForce", ""));
        result.put("price", order.optString("price", "0"));
        result.put("origQty", order.optString("origQty", "0"));
        result.put("executedQty", order.optString("executedQty", "0"));
        result.put("status", order.optString("status", "UNKNOWN"));
        result.put("transactTime", order.optLong("transactTime", order.optLong("time", 0)));
        return result;
    }

    private JSONObject readBinanceTestnetCredentials() throws Exception {
        String envelope = getContext()
            .getSharedPreferences(BINANCE_TESTNET_PREFS, 0)
            .getString(BINANCE_TESTNET_PREF_KEY, "");
        if (envelope == null || envelope.length() < 32 || envelope.length() > 4096) {
            throw new IllegalStateException("ابتدا اتصال Binance Spot Testnet را برقرار کن.");
        }
        String[] parts = envelope.split("\\.", 3);
        if (parts.length != 3 || !"1".equals(parts[0])) {
            throw new IllegalStateException("اطلاعات رمزگذاری‌شده Testnet معتبر نیست؛ دوباره متصل شو.");
        }
        byte[] iv = Base64.decode(parts[1], Base64.NO_WRAP);
        byte[] ciphertext = Base64.decode(parts[2], Base64.NO_WRAP);
        if (iv.length != 12 || ciphertext.length < 16 || ciphertext.length > 2048) {
            throw new IllegalStateException("اطلاعات رمزگذاری‌شده Testnet معتبر نیست.");
        }
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, getBinanceTestnetEncryptionKey(), new GCMParameterSpec(128, iv));
        byte[] clear = cipher.doFinal(ciphertext);
        JSONObject credentials = new JSONObject(new String(clear, StandardCharsets.UTF_8));
        String apiKey = credentials.optString("apiKey", "");
        String apiSecret = credentials.optString("apiSecret", "");
        if (apiKey.length() < 16 || apiSecret.length() < 16) {
            throw new IllegalStateException("کلیدهای ذخیره‌شده Testnet کامل نیستند؛ دوباره متصل شو.");
        }
        return credentials;
    }

    private SecretKey getBinanceTestnetEncryptionKey() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        Key existing = store.getKey(BINANCE_TESTNET_KEYSTORE_ALIAS, null);
        if (existing instanceof SecretKey) return (SecretKey) existing;
        KeyGenerator generator = KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore"
        );
        KeyGenParameterSpec specification = new KeyGenParameterSpec.Builder(
            BINANCE_TESTNET_KEYSTORE_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)
            .build();
        generator.init(specification);
        return generator.generateKey();
    }

    private String encryptBinanceTestnetCredentials(JSONObject credentials) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, getBinanceTestnetEncryptionKey());
        byte[] iv = cipher.getIV();
        byte[] clear = credentials.toString().getBytes(StandardCharsets.UTF_8);
        byte[] ciphertext = cipher.doFinal(clear);
        return "1."
            + Base64.encodeToString(iv, Base64.NO_WRAP)
            + "."
            + Base64.encodeToString(ciphertext, Base64.NO_WRAP);
    }

    private JSONObject binanceTestnetSignedRequest(
        String method, String path, LinkedHashMap<String, String> parameters,
        String apiKey, String apiSecret
    ) throws Exception {
        JSONObject serverTime = binanceTestnetHttp("GET", "/api/v3/time", "", null);
        LinkedHashMap<String, String> signed = new LinkedHashMap<>(parameters);
        signed.put("recvWindow", "5000");
        signed.put("timestamp", String.valueOf(serverTime.getLong("serverTime")));
        String payload = encodeBinanceTestnetParameters(signed);
        String signature = binanceHmac(apiSecret, payload);
        String signedPayload = payload + "&signature=" + signature;
        return binanceTestnetHttp(method, path, signedPayload, apiKey);
    }

    private JSONObject binanceTestnetPublicGet(String pathAndQuery) throws Exception {
        return binanceTestnetHttp("GET", pathAndQuery, "", null);
    }

    private String encodeBinanceTestnetParameters(LinkedHashMap<String, String> parameters)
        throws Exception {
        StringBuilder payload = new StringBuilder();
        for (java.util.Map.Entry<String, String> entry : parameters.entrySet()) {
            if (payload.length() > 0) payload.append('&');
            payload.append(java.net.URLEncoder.encode(entry.getKey(), "UTF-8"));
            payload.append('=');
            payload.append(java.net.URLEncoder.encode(entry.getValue(), "UTF-8"));
        }
        return payload.toString();
    }

    private JSONObject binanceTestnetHttp(
        String method, String path, String payload, String apiKey
    ) throws Exception {
        if (!("GET".equals(method) || "POST".equals(method) || "DELETE".equals(method))
            || path == null || !path.startsWith("/api/")
            || path.startsWith("/sapi/") || path.contains("..")
            || path.startsWith("//")) {
            throw new SecurityException("مسیر درخواست Spot Testnet مجاز نیست.");
        }
        String target = BINANCE_TESTNET_BASE_URL + path;
        boolean bodyRequest = "POST".equals(method);
        if (!bodyRequest && payload != null && !payload.isEmpty()) {
            target += (path.contains("?") ? "&" : "?") + payload;
        }
        HttpURLConnection connection = null;
        try {
            URL url = new URL(target);
            if (!"https".equalsIgnoreCase(url.getProtocol())
                || !"testnet.binance.vision".equalsIgnoreCase(url.getHost())
                || url.getPort() != -1) {
                throw new SecurityException("میزبان درخواست Spot Testnet معتبر نیست.");
            }
            connection = (HttpURLConnection) url.openConnection();
            connection.setRequestMethod(method);
            connection.setConnectTimeout(12000);
            connection.setReadTimeout(15000);
            connection.setUseCaches(false);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("User-Agent", "MarketPilot-Android-Testnet");
            if (apiKey != null) connection.setRequestProperty("X-MBX-APIKEY", apiKey);
            if (bodyRequest) {
                connection.setDoOutput(true);
                connection.setRequestProperty(
                    "Content-Type", "application/x-www-form-urlencoded; charset=UTF-8"
                );
                byte[] body = (payload == null ? "" : payload).getBytes(StandardCharsets.UTF_8);
                if (body.length > 8192) throw new IllegalArgumentException("پارامترهای سفارش بیش از حد طولانی هستند.");
                try (OutputStream output = connection.getOutputStream()) {
                    output.write(body);
                    output.flush();
                }
            }
            int status = connection.getResponseCode();
            InputStream stream = status >= 200 && status < 300
                ? connection.getInputStream() : connection.getErrorStream();
            String body = stream == null ? "" : readLimitedText(stream, MAX_BINANCE_RESPONSE_BYTES);
            if (status < 200 || status >= 300) {
                throw binanceTestnetHttpError(status, body);
            }
            return body.trim().isEmpty() ? new JSONObject() : new JSONObject(body);
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private Exception binanceTestnetHttpError(int status, String body) {
        int code = 0;
        try {
            code = new JSONObject(body).optInt("code", 0);
        } catch (Exception ignored) {
            // Do not surface or log a raw exchange response.
        }
        if (code == -1021) {
            return new IllegalStateException("ساعت گوشی با زمان Testnet هماهنگ نیست؛ زمان خودکار اندروید را فعال کن.");
        }
        if (code == -1013) {
            return new IllegalStateException("سفارش با فیلترهای نماد در Spot Testnet سازگار نیست؛ مقدار و قیمت را بررسی کن.");
        }
        if (code == -2010) {
            return new IllegalStateException("Spot Testnet سفارش را نپذیرفت؛ موجودی آزمایشی یا قیمت را بررسی کن.");
        }
        if (code == -2011 || code == -2013) {
            return new IllegalStateException("سفارش در Spot Testnet پیدا نشد یا دیگر قابل لغو نیست.");
        }
        if (status == 401 || status == 403 || code == -2014 || code == -2015) {
            return new IllegalStateException("Spot Testnet کلید را نپذیرفت؛ کلید آزمایشی و مجوزهای آن را بررسی کن.");
        }
        if (status == 429 || status == 418) {
            return new IllegalStateException("محدودیت درخواست Spot Testnet فعال شده است؛ کمی بعد دوباره تلاش کن.");
        }
        return new IllegalStateException("درخواست Spot Testnet پذیرفته نشد (HTTP " + status + ").");
    }

    private String safeBinanceTestnetError(Exception error) {
        String message = error.getMessage();
        if (message != null && message.chars().anyMatch(character -> character > 127)) {
            return message;
        }
        if (error instanceof java.net.SocketTimeoutException) {
            return "زمان اتصال به Spot Testnet تمام شد؛ دوباره تلاش کن.";
        }
        if (error instanceof java.net.UnknownHostException) {
            return "دسترسی به Spot Testnet برقرار نشد؛ اتصال اینترنت را بررسی کن.";
        }
        return "درخواست امن Spot Testnet ناموفق بود؛ اتصال و تنظیمات کلید آزمایشی را بررسی کن.";
    }

    private boolean containsWhitespace(String value) {
        for (int i = 0; i < value.length(); i++) {
            if (Character.isWhitespace(value.charAt(i))) return true;
        }
        return false;
    }

    private SecretKey getBinanceEncryptionKey() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        Key existing = store.getKey(BINANCE_KEYSTORE_ALIAS, null);
        if (existing instanceof SecretKey) return (SecretKey) existing;

        KeyGenerator generator = KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore"
        );
        KeyGenParameterSpec specification = new KeyGenParameterSpec.Builder(
            BINANCE_KEYSTORE_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)
            .build();
        generator.init(specification);
        return generator.generateKey();
    }

    private String encryptBinanceCredentials(JSONObject credentials) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, getBinanceEncryptionKey());
        byte[] iv = cipher.getIV();
        byte[] clear = credentials.toString().getBytes(StandardCharsets.UTF_8);
        byte[] ciphertext = cipher.doFinal(clear);
        return "1."
            + Base64.encodeToString(iv, Base64.NO_WRAP)
            + "."
            + Base64.encodeToString(ciphertext, Base64.NO_WRAP);
    }

    private JSONObject readBinanceCredentials() throws Exception {
        String envelope = getContext()
            .getSharedPreferences(BINANCE_PREFS, 0)
            .getString(BINANCE_PREF_KEY, "");
        if (envelope == null || envelope.length() < 32 || envelope.length() > 4096) {
            throw new IllegalStateException("ابتدا حساب Binance را در تنظیمات متصل کن.");
        }
        String[] parts = envelope.split("\\.", 3);
        if (parts.length != 3 || !"1".equals(parts[0])) {
            throw new IllegalStateException("اطلاعات رمزگذاری‌شده کلید معتبر نیست؛ دوباره متصل شو.");
        }

        byte[] iv = Base64.decode(parts[1], Base64.NO_WRAP);
        byte[] ciphertext = Base64.decode(parts[2], Base64.NO_WRAP);
        if (iv.length != 12 || ciphertext.length < 17 || ciphertext.length > 2048) {
            throw new IllegalStateException("ساختار کلید رمزگذاری‌شده معتبر نیست.");
        }

        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(
            Cipher.DECRYPT_MODE,
            getBinanceEncryptionKey(),
            new GCMParameterSpec(128, iv)
        );
        byte[] clear = cipher.doFinal(ciphertext);
        JSONObject credentials = new JSONObject(new String(clear, StandardCharsets.UTF_8));
        String apiKey = credentials.optString("apiKey", "");
        String apiSecret = credentials.optString("apiSecret", "");
        if (apiKey.length() < 16 || apiSecret.length() < 16) {
            throw new IllegalStateException("کلید ذخیره‌شده کامل نیست؛ دوباره متصل شو.");
        }
        return credentials;
    }

    private JSONObject signedBinanceGet(
        String path, String apiKey, String apiSecret
    ) throws Exception {
        JSONObject serverClock = binanceGet("/api/v3/time", null);
        long timestamp = serverClock.getLong("serverTime");
        String payload = "recvWindow=5000&timestamp=" + timestamp;
        String signature = binanceHmac(apiSecret, payload);
        return binanceGet(path + "?" + payload + "&signature=" + signature, apiKey);
    }

    private String binanceHmac(String secret, String payload) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(
            secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"
        ));
        byte[] bytes = mac.doFinal(payload.getBytes(StandardCharsets.US_ASCII));
        StringBuilder output = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) {
            output.append(String.format(Locale.ROOT, "%02x", value & 0xff));
        }
        return output.toString();
    }

    private JSONObject binanceGet(String pathAndQuery, String apiKey) throws Exception {
        HttpURLConnection connection = null;
        try {
            URL url = new URL("https://api.binance.com" + pathAndQuery);
            if (!"https".equalsIgnoreCase(url.getProtocol())
                || !"api.binance.com".equalsIgnoreCase(url.getHost())) {
                throw new SecurityException("مقصد اتصال Binance معتبر نیست.");
            }
            connection = (HttpURLConnection) url.openConnection();
            connection.setRequestMethod("GET");
            connection.setConnectTimeout(12000);
            connection.setReadTimeout(15000);
            connection.setUseCaches(false);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("User-Agent", "MarketPilot-Android");
            if (apiKey != null) connection.setRequestProperty("X-MBX-APIKEY", apiKey);

            int status = connection.getResponseCode();
            InputStream stream = status >= 200 && status < 300
                ? connection.getInputStream()
                : connection.getErrorStream();
            String body = stream == null ? "" : readLimitedText(
                stream, MAX_BINANCE_RESPONSE_BYTES
            );
            if (status != HttpURLConnection.HTTP_OK) {
                throw binanceHttpError(status, body);
            }
            return new JSONObject(body);
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private String readLimitedText(InputStream input, int maxBytes) throws Exception {
        try (InputStream source = input;
             ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int count;
            int total = 0;
            while ((count = source.read(buffer)) != -1) {
                total += count;
                if (total > maxBytes) {
                    throw new IllegalStateException("پاسخ Binance بیش از حد بزرگ است.");
                }
                output.write(buffer, 0, count);
            }
            return output.toString(StandardCharsets.UTF_8.name());
        }
    }

    private Exception binanceHttpError(int status, String body) {
        int code = 0;
        try {
            code = new JSONObject(body).optInt("code", 0);
        } catch (Exception ignored) {
            // Do not surface or log a raw exchange response.
        }
        if (status == 401 || status == 403 || code == -2014 || code == -2015) {
            return new IllegalStateException(
                "Binance کلید را نپذیرفت. کلید، مجوز Read و محدودیت‌های IP را بررسی کن."
            );
        }
        if (code == -1021) {
            return new IllegalStateException(
                "ساعت دستگاه با Binance هماهنگ نیست؛ زمان خودکار گوشی را فعال کن."
            );
        }
        if (status == 429 || status == 418) {
            return new IllegalStateException(
                "محدودیت درخواست Binance فعال شده است؛ کمی بعد دوباره تلاش کن."
            );
        }
        return new IllegalStateException(
            "Binance درخواست خواندن حساب را نپذیرفت (HTTP " + status + ")."
        );
    }

    private void validateBinanceReadOnlyPermissions(JSONObject permissions) throws Exception {
        if (!permissions.has("enableReading")
            || !permissions.optBoolean("enableReading", false)) {
            throw new IllegalStateException("مجوز خواندن اطلاعات برای این کلید فعال نیست.");
        }

        String[] prohibited = {
            "enableWithdrawals",
            "enableInternalTransfer",
            "enableMargin",
            "enableFutures",
            "permitsUniversalTransfer",
            "enableVanillaOptions",
            "enableSpotAndMarginTrading",
            "enablePortfolioMarginTrading",
            "enableFixApiTrade"
        };
        for (String permission : prohibited) {
            if (!permissions.has(permission)) {
                throw new IllegalStateException(
                    "Binance نتوانست مجوزهای کلید را کامل تأیید کند؛ اتصال برای امنیت متوقف شد."
                );
            }
            if (permissions.optBoolean(permission, false)) {
                throw new IllegalStateException(
                    "این کلید فقط‌خواندنی نیست. مجوز معامله، برداشت و انتقال را در Binance خاموش کن."
                );
            }
        }
    }

    private BigDecimal decimalBalance(String value) throws Exception {
        try {
            BigDecimal amount = new BigDecimal(value == null || value.isEmpty() ? "0" : value);
            if (amount.signum() < 0) throw new NumberFormatException("negative");
            return amount;
        } catch (NumberFormatException error) {
            throw new IllegalStateException("مقدار موجودی دریافتی از Binance معتبر نیست.");
        }
    }

    private String normalizedDecimal(BigDecimal amount) {
        return amount.stripTrailingZeros().toPlainString();
    }

    private String safeBinanceError(Exception error) {
        String message = error.getMessage();
        if (message != null && message.chars().anyMatch(character -> character > 127)) {
            return message;
        }
        if (error instanceof java.net.SocketTimeoutException) {
            return "زمان اتصال به Binance تمام شد؛ دوباره تلاش کن.";
        }
        if (error instanceof java.net.UnknownHostException) {
            return "اینترنت یا دسترسی به Binance در دسترس نیست.";
        }
        return "اتصال امن به Binance انجام نشد. اتصال اینترنت و تنظیمات API را بررسی کن.";
    }

}
