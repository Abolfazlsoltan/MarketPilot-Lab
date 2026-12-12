import { registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';

const NativeUpdater = registerPlugin('MarketPilotUpdater');
const byId = (id) => document.getElementById(id);

const isAndroidNative = () => {
  const capacitor = window.Capacitor;
  return Boolean(
    capacitor?.isNativePlatform?.() &&
    capacitor?.getPlatform?.() === 'android'
  );
};

if (isAndroidNative()) {
  // Credentials are passed directly to the native plugin. JavaScript never stores them.
  window.MarketPilotExchange = Object.freeze({
    hasCredentials: () => NativeUpdater.hasBinanceCredentials(),
    saveCredentials: (credentials) => NativeUpdater.saveBinanceCredentials(credentials),
    fetchBalance: () => NativeUpdater.fetchBinanceBalance(),
    clearCredentials: () => NativeUpdater.clearBinanceCredentials(),
  });
  // Spot Testnet credentials and orders use a separate native-only API and keystore.
  window.MarketPilotTestnet = Object.freeze({
    hasCredentials: () => NativeUpdater.hasBinanceTestnetCredentials(),
    saveCredentials: (credentials) => NativeUpdater.saveBinanceTestnetCredentials(credentials),
    fetchAccount: () => NativeUpdater.fetchBinanceTestnetAccount(),
    clearCredentials: () => NativeUpdater.clearBinanceTestnetCredentials(),
    placeLimitOrder: (order) => NativeUpdater.placeBinanceTestnetLimitOrder(order),
    queryOrder: (order) => NativeUpdater.queryBinanceTestnetOrder(order),
    cancelOrder: (order) => NativeUpdater.cancelBinanceTestnetOrder(order),
  });
  window.MarketPilotExternal = Object.freeze({
    openUrl: (url) => NativeUpdater.openExternalUrl({ url }),
  });
  App.addListener('appUrlOpen', ({ url }) => {
    if (typeof url === 'string' && url.startsWith('com.marketpilot.lab://auth/callback')) {
      window.MarketPilotPendingAuthUrl = url;
      window.dispatchEvent(new CustomEvent('marketpilot-auth-url', { detail: url }));
    }
  });
  App.getLaunchUrl().then((launch) => {
    const url = launch && launch.url;
    if (typeof url === 'string' && url.startsWith('com.marketpilot.lab://auth/callback')) {
      window.MarketPilotPendingAuthUrl = url;
      window.dispatchEvent(new CustomEvent('marketpilot-auth-url', { detail: url }));
    }
  }).catch(() => {});
  window.dispatchEvent(new Event('marketpilot-exchange-ready'));
}

if (isAndroidNative()) {
  const card = byId('updateCard');
  const checkButton = byId('updateBtn');
  const installButton = byId('installUpdateBtn');
  const statusText = byId('updateStatus');
  const notesText = byId('updateNotes');
  const currentVersionText = byId('currentVersion');
  let availableUpdate = null;

  card.hidden = false;

  const setStatus = (message) => {
    statusText.textContent = message;
  };

  checkButton.addEventListener('click', async () => {
    checkButton.disabled = true;
    checkButton.textContent = 'در حال بررسی…';
    installButton.hidden = true;
    notesText.hidden = true;
    availableUpdate = null;
    setStatus('در حال بررسی نسخه منتشرشده…');

    try {
      const result = await NativeUpdater.checkForUpdate();
      currentVersionText.textContent = result.currentVersion || 'نامشخص';

      if (!result.hasUpdate) {
        setStatus('نسخه نصب‌شده به‌روز است.');
        return;
      }

      availableUpdate = result;
      setStatus("نسخه " + result.latestVersion + " آماده دریافت است.");
      if (result.releaseNotes) {
        notesText.textContent = "تغییرات این نسخه: " + result.releaseNotes;
        notesText.hidden = false;
      }
      installButton.hidden = false;
    } catch (error) {
      const message = String(error?.message || error || 'خطای نامشخص');
      setStatus("بررسی نسخه جدید انجام نشد: " + message);
    } finally {
      checkButton.disabled = false;
      checkButton.textContent = 'بررسی دوباره';
    }
  });

  installButton.addEventListener('click', async () => {
    if (!availableUpdate?.sha256) {
      setStatus('ابتدا نسخه‌های جدید را دوباره بررسی کن.');
      return;
    }

    const accepted = window.confirm(
      "نسخه " + availableUpdate.latestVersion + " دریافت و برای نصب آماده می‌شود.\n\nدر مرحله آخر، اندروید تأیید نصب را نمایش می‌دهد."
    );
    if (!accepted) return;

    installButton.disabled = true;
    checkButton.disabled = true;
    installButton.textContent = 'در حال آماده‌سازی…';
    setStatus('در حال دریافت فایل و بررسی صحت آن…');

    try {
      const result = await NativeUpdater.downloadAndInstall({
        sha256: availableUpdate.sha256,
      });

      if (result.status === 'permission_required') {
        setStatus('صفحه اجازه نصب باز شد. اجازه نصب از این برنامه را در تنظیمات اندروید فعال کن، به MarketPilot برگرد و دوباره نصب را بزن.');
      } else if (result.status === 'installer_opened') {
        setStatus('فایل دریافت و بررسی شد. تأیید نهایی نصب را در پنجره اندروید انجام بده.');
      } else {
        setStatus('وضعیت نصب مشخص نشد؛ دوباره نسخه را بررسی کن.');
      }
    } catch (error) {
      const message = String(error?.message || error || 'خطای نامشخص');
      setStatus("دریافت یا آماده‌سازی نصب ناموفق بود: " + message);
    } finally {
      installButton.disabled = false;
      checkButton.disabled = false;
      installButton.textContent = 'تلاش دوباره برای نصب';
    }
  });

  // Check the published release automatically after the app starts.
  // Android still requires the user to confirm installation.
  window.setTimeout(() => {
    if (!document.hidden) checkButton.click();
  }, 1200);
}
