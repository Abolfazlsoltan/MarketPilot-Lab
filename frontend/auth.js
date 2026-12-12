"use strict";
(function (root) {
  const CONFIG_KEY = "marketpilot.auth.config.v1";
  const ACTIVE_USER_KEY = "marketpilot.activeUser.v1";
  const GUEST_SESSION_KEY = "marketpilot.guest.session.v1";
  const ONBOARDING_PREFIX = "marketpilot.onboarding.complete.v1.";
  const NATIVE_REDIRECT = "com.marketpilot.lab://auth/callback";
  let client = null;
  let currentUser = null;
  let authMode = "signin";
  let guestMode = false;
  let onboardingStep = 0;
  let onboardingSelection = "live";
  let initialized = false;
  let pendingAuthUrl = "";

  const $ = (id) => root.document && root.document.getElementById(id);
  const isNative = () => Boolean(root.Capacitor && root.Capacitor.isNativePlatform && root.Capacitor.isNativePlatform());

  function readConfig() {
    try {
      const stored = root.localStorage.getItem(CONFIG_KEY);
      const value = stored ? JSON.parse(stored) : (root.MARKETPILOT_AUTH_CONFIG || {});
      return {
        supabaseUrl: String(value.supabaseUrl || "").trim().replace(/\/+$/, ""),
        publishableKey: String(value.publishableKey || value.anonKey || "").trim(),
        nativeRedirectUrl: String(value.nativeRedirectUrl || NATIVE_REDIRECT).trim()
      };
    } catch (_) {
      return { supabaseUrl: "", publishableKey: "", nativeRedirectUrl: NATIVE_REDIRECT };
    }
  }

  function validConfig(config) {
    try {
      const url = new URL(config.supabaseUrl);
      return url.protocol === "https:" &&
        Boolean(config.publishableKey) &&
        (url.hostname.endsWith(".supabase.co") || url.hostname.endsWith(".supabase.com"));
    } catch (_) {
      return false;
    }
  }

  function setFeedback(message, tone) {
    const node = $("authFeedback");
    if (node) { node.textContent = message || ""; node.dataset.tone = tone || "neutral"; }
  }

  function setConfigFeedback(message, tone) {
    const node = $("authConfigFeedback");
    if (node) { node.textContent = message || ""; node.dataset.tone = tone || "neutral"; }
  }

  function setBusy(busy, label) {
    const submit = $("authSubmit");
    const google = $("googleAuthBtn");
    const forgot = $("forgotPasswordBtn");
    if (submit) {
      submit.disabled = Boolean(busy || !client);
      submit.textContent = busy ? (label || "در حال انجام…") : (authMode === "signup" ? "ساخت حساب" : "ورود به حساب");
    }
    if (google) google.disabled = Boolean(busy || !client);
    if (forgot) forgot.disabled = Boolean(busy || !client);
  }

  function showGate(message) {
    if ($("authGate")) $("authGate").hidden = false;
    if ($("applicationShell")) $("applicationShell").hidden = true;
    if (message) setFeedback(message, "warning");
    root.document.body.classList.add("auth-required");
  }

  function getIdentity(account, guest) {
    const meta = account && account.user_metadata ? account.user_metadata : {};
    const email = account && account.email ? account.email : "";
    return {
      id: account && account.id ? account.id : "guest",
      email,
      name: String(meta.full_name || meta.name || meta.first_name || email.split("@")[0] || "کاربر مهمان"),
      guest: Boolean(guest),
      provider: account && account.app_metadata ? (account.app_metadata.provider || "email") : "local"
    };
  }

  function bindIdentity(identity) {
    const details = { ...identity };
    root.dispatchEvent(new CustomEvent("marketpilot-user", { detail: details }));
    const name = $("sidebarAccountName");
    const email = $("sidebarAccountEmail");
    if (name) name.textContent = details.name;
    if (email) email.textContent = details.email || "حساب محلی این دستگاه";
    const avatar = $("accountBtn");
    if (avatar) avatar.textContent = details.name.slice(0, 1) || "م";
  }

  function openWorkspace(account, guest) {
    const identity = getIdentity(account, guest);
    const storageId = guest ? "guest" : "supabase:" + identity.id;
    let previous = "";
    try { previous = root.localStorage.getItem(ACTIVE_USER_KEY) || ""; } catch (_) {}
    if (previous !== storageId) {
      try { root.localStorage.setItem(ACTIVE_USER_KEY, storageId); } catch (_) {}
      if (guest) {
        try { root.sessionStorage.setItem(GUEST_SESSION_KEY, "1"); } catch (_) {}
      } else {
        try { root.sessionStorage.removeItem(GUEST_SESSION_KEY); } catch (_) {}
      }
      if (root.document.body.dataset.marketpilotAppBooted === "1") {
        root.location.reload(); return;
      }
    }
    if (guest) {
      try { root.sessionStorage.setItem(GUEST_SESSION_KEY, "1"); } catch (_) {}
    } else {
      try { root.sessionStorage.removeItem(GUEST_SESSION_KEY); } catch (_) {}
    }
    root.document.body.dataset.marketpilotStorageReady = "1";
    if ($("authGate")) $("authGate").hidden = true;
    if ($("applicationShell")) $("applicationShell").hidden = false;
    root.document.body.classList.remove("auth-required");
    currentUser = account || null;
    guestMode = Boolean(guest);
    bindIdentity(identity);
    const signOut = $("signOutBtn");
    const signOutSettings = $("signOutSettingsBtn");
    if (signOut) signOut.hidden = guestMode;
    if (signOutSettings) signOutSettings.hidden = guestMode;
    if (!guestMode) maybeStartOnboarding(storageId);
    root.MarketPilotAuthState = Object.freeze({
      authenticated: !guestMode,
      guest: guestMode,
      userId: identity.id,
      email: identity.email,
      name: identity.name,
      provider: identity.provider
    });
    root.dispatchEvent(new CustomEvent("marketpilot-auth-ready", { detail: root.MarketPilotAuthState }));
  }

  function showAuthConfigState() {
    const notice = $("authConfigNotice");
    const config = readConfig();
    if (notice) notice.hidden = validConfig(config) && Boolean(client);
    setBusy(false);
    if (!client) {
      setBusy(false);
      if (notice) notice.hidden = false;
    }
  }

  async function handleAuthCallback(url) {
    if (!url || !String(url).startsWith(NATIVE_REDIRECT)) return;
    if (!client) { pendingAuthUrl = String(url); return; }
    pendingAuthUrl = "";
    try {
      const { error } = await client.auth.exchangeCodeForSession(String(url));
      if (error) throw error;
    } catch (_) {
      showGate("بازگشت از Google کامل نشد؛ دوباره ورود را آغاز کن.");
    }
  }

  root.addEventListener("marketpilot-auth-url", (event) => {
    const url = event && event.detail ? String(event.detail) : "";
    if (!url) return;
    pendingAuthUrl = url;
    if (client) handleAuthCallback(url);
  });

  function initClient() {
    const config = readConfig();
    if (!validConfig(config)) { client = null; showAuthConfigState(); return false; }
    if (!root.supabase || typeof root.supabase.createClient !== "function") {
      client = null;
      showAuthConfigState();
      setFeedback("کتابخانه ورود بارگذاری نشد؛ اتصال اینترنت را بررسی و صفحه را تازه کن.", "error");
      return false;
    }
    try {
      client = root.supabase.createClient(config.supabaseUrl, config.publishableKey, {
        auth: {
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: true,
          flowType: "pkce"
        }
      });
      client.auth.onAuthStateChange((event, session) => {
        if (event === "PASSWORD_RECOVERY") {
          if ($("passwordRecoveryDialog") && !$("passwordRecoveryDialog").open) $("passwordRecoveryDialog").showModal();
          return;
        }
        if (event === "SIGNED_OUT") {
          currentUser = null;
          if (!guestMode) showGate("از حساب خارج شدی.");
          return;
        }
        if (session && session.user) {
          openWorkspace(session.user, false);
        }
      });
      showAuthConfigState();
      if (pendingAuthUrl) handleAuthCallback(pendingAuthUrl);
      return true;
    } catch (error) {
      client = null;
      showAuthConfigState();
      setFeedback("تنظیمات اتصال احراز هویت معتبر نیست.", "error");
      return false;
    }
  }

  async function initialize() {
    if (initialized) return;
    initialized = true;
    showGate();
    bindAuthUi();
    const ready = initClient();
    if (!ready) {
      let localGuest = false;
      try { localGuest = root.sessionStorage.getItem(GUEST_SESSION_KEY) === "1"; } catch (_) {}
      if (localGuest) openWorkspace(null, true);
      return;
    }
    try {
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      if (data && data.session && data.session.user) {
        openWorkspace(data.session.user, false);
      } else {
        let localGuest = false;
        try { localGuest = root.sessionStorage.getItem(GUEST_SESSION_KEY) === "1"; } catch (_) {}
        if (localGuest) openWorkspace(null, true);
        else showGate();
      }
    } catch (error) {
      showGate("بررسی نشست ورود ناموفق بود. دوباره تلاش کن.");
    }
  }

  function selectAuthMode(mode) {
    authMode = mode === "signup" ? "signup" : "signin";
    root.document.querySelectorAll("[data-auth-mode]").forEach((button) => {
      const active = button.dataset.authMode === authMode;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
    });
    if ($("authNameField")) $("authNameField").hidden = authMode !== "signup";
    if ($("authPassword")) $("authPassword").autocomplete = authMode === "signup" ? "new-password" : "current-password";
    setBusy(false);
    setFeedback("");
  }

  async function submitEmail(event) {
    event.preventDefault();
    if (!client) {
      setFeedback("ابتدا اتصال احراز هویت را راه‌اندازی کن.", "warning");
      return;
    }
    const email = $("authEmail").value.trim();
    const password = $("authPassword").value;
    if (!email || password.length < 8) {
      setFeedback("ایمیل و رمز عبور حداقل ۸ نویسه‌ای را وارد کن.", "warning");
      return;
    }
    setBusy(true, authMode === "signup" ? "در حال ساخت حساب…" : "در حال ورود…");
    setFeedback("");
    try {
      let result;
      if (authMode === "signup") {
        const name = $("authName").value.trim();
        result = await client.auth.signUp({
          email,
          password,
          options: {
            data: name ? { full_name: name } : {},
            emailRedirectTo: isNative() ? NATIVE_REDIRECT : root.location.origin + root.location.pathname
          }
        });
        if (result.error) throw result.error;
        if (result.data && result.data.session) {
          openWorkspace(result.data.session.user, false);
        } else {
          setFeedback("حساب ساخته شد. لینک تأیید را از ایمیل باز کن؛ سپس به برنامه برگرد و وارد شو.", "success");
        }
      } else {
        result = await client.auth.signInWithPassword({ email, password });
        if (result.error) throw result.error;
        openWorkspace(result.data.user, false);
      }
    } catch (error) {
      setFeedback(error && error.message ? error.message : "ورود انجام نشد؛ اطلاعات را بررسی کن.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function signInGoogle() {
    if (!client) { setFeedback("ابتدا اتصال احراز هویت را راه‌اندازی کن.", "warning"); return; }
    setBusy(true, "در حال اتصال به Google…");
    setFeedback("");
    try {
      const native = isNative();
      const config = readConfig();
      const { data, error } = await client.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: native ? config.nativeRedirectUrl : root.location.origin + root.location.pathname,
          skipBrowserRedirect: native
        }
      });
      if (error) throw error;
      if (native) {
        if (!data || !data.url || !root.MarketPilotExternal || typeof root.MarketPilotExternal.openUrl !== "function") {
          throw new Error("مرورگر امن اندروید آماده نیست؛ برنامه را به‌روزرسانی کن.");
        }
        await root.MarketPilotExternal.openUrl(data.url);
      }
    } catch (error) {
      setFeedback(error && error.message ? error.message : "ورود با Google شروع نشد.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function updateRecoveredPassword() {
    if (!client) return;
    const password = $("recoveryNewPassword").value;
    if (!password || password.length < 8) {
      $("recoveryFeedback").textContent = "رمز جدید باید حداقل ۸ نویسه باشد.";
      return;
    }
    const button = $("saveRecoveredPasswordBtn");
    if (button) button.disabled = true;
    try {
      const { error } = await client.auth.updateUser({ password });
      if (error) throw error;
      $("recoveryNewPassword").value = "";
      $("passwordRecoveryDialog").close();
      setFeedback("رمز عبور با موفقیت تغییر کرد.", "success");
    } catch (error) {
      $("recoveryFeedback").textContent = error && error.message ? error.message : "تغییر رمز انجام نشد.";
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function resetPassword() {
    if (!client) return;
    const email = $("authEmail").value.trim();
    if (!email) { setFeedback("ابتدا ایمیل حساب را وارد کن.", "warning"); return; }
    setBusy(true, "در حال ارسال لینک…");
    try {
      const { error } = await client.auth.resetPasswordForEmail(email, {
        redirectTo: isNative() ? NATIVE_REDIRECT : root.location.origin + root.location.pathname
      });
      if (error) throw error;
      setFeedback("لینک بازیابی رمز عبور به ایمیل ارسال شد.", "success");
    } catch (error) {
      setFeedback(error && error.message ? error.message : "ارسال لینک بازیابی انجام نشد.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (guestMode) {
      root.localStorage.removeItem(ACTIVE_USER_KEY);
      guestMode = false;
      root.location.reload();
      return;
    }
    if (!client) return;
    try {
      const { error } = await client.auth.signOut();
      if (error) throw error;
      root.localStorage.removeItem(ACTIVE_USER_KEY);
      root.sessionStorage.removeItem(GUEST_SESSION_KEY);
      root.location.reload();
    } catch (_) {
      setFeedback("خروج از حساب کامل نشد. دوباره تلاش کن.", "error");
    }
  }

  function openConfigDialog() {
    const config = readConfig();
    if ($("supabaseProjectUrl")) $("supabaseProjectUrl").value = config.supabaseUrl;
    if ($("supabasePublishableKey")) $("supabasePublishableKey").value = config.publishableKey;
    setConfigFeedback("");
    $("authConfigDialog").showModal();
  }

  function saveConfig() {
    const supabaseUrl = $("supabaseProjectUrl").value.trim();
    const publishableKey = $("supabasePublishableKey").value.trim();
    const config = { supabaseUrl, publishableKey, nativeRedirectUrl: NATIVE_REDIRECT };
    if (!validConfig(config)) {
      setConfigFeedback("آدرس پروژه Supabase و کلید عمومی معتبر را وارد کن.", "error");
      return;
    }
    try {
      root.localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
      $("authConfigDialog").close();
      client = null;
      initClient();
      setFeedback("تنظیمات ذخیره شد. اکنون ورود ایمیل و Google آماده پیکربندی نهایی ارائه‌دهنده است.", "success");
    } catch (_) {
      setConfigFeedback("ذخیره تنظیمات در این مرورگر ممکن نشد.", "error");
    }
  }

  function maybeStartOnboarding(storageId) {
    const key = ONBOARDING_PREFIX + storageId;
    if (root.localStorage.getItem(key) === "1") return;
    onboardingStep = 0;
    onboardingSelection = "live";
    renderOnboarding();
    if ($("onboardingOverlay")) $("onboardingOverlay").hidden = false;
  }

  function renderOnboarding() {
    const total = 3;
    const title = $("onboardingTitle");
    const description = $("onboardingDescription");
    const content = $("onboardingContent");
    const progress = $("onboardingProgress");
    const number = $("onboardingStepNumber");
    const back = $("onboardingBackBtn");
    const next = $("onboardingNextBtn");
    if (!title || !description || !content) return;
    if (progress) progress.style.width = ((onboardingStep + 1) / total * 100) + "%";
    if (number) number.textContent = "گام " + (onboardingStep + 1) + " از " + total;
    if (back) back.hidden = onboardingStep === 0;
    if (next) next.textContent = onboardingStep === total - 1 ? "ورود به داشبورد" : "ادامه";
    if (onboardingStep === 0) {
      title.textContent = "به فضای کاری خودت خوش آمدی";
      description.textContent = "MarketPilot را ساده و مرحله‌ای آماده می‌کنیم. همه تنظیمات بعداً قابل تغییرند.";
      content.innerHTML = '<div class="onboarding-feature"><span class="onboarding-feature-icon">⌂</span><div><b>یک داشبورد خلوت</b><small>قیمت‌ها، وضعیت حساب و کارهای مهم در یک نگاه.</small></div></div><div class="onboarding-feature"><span class="onboarding-feature-icon">⌘</span><div><b>اتصال امن سرویس‌ها</b><small>اتصال‌ها فقط از سایت رسمی و با تأیید خودت انجام می‌شوند.</small></div></div><div class="onboarding-feature"><span class="onboarding-feature-icon">▣</span><div><b>حساب تمرینی جدا</b><small>می‌توانی قبل از هر اتصال واقعی، با موجودی مجازی تمرین کنی.</small></div></div>';
    } else if (onboardingStep === 1) {
      title.textContent = "از کدام محیط شروع کنیم؟";
      description.textContent = "بعداً هم می‌توانی حالت را از تنظیمات تغییر بدهی.";
      content.innerHTML = '<div class="onboarding-choice ' + (onboardingSelection === "live" ? "selected" : "") + '" data-onboarding-mode="live"><b>مشاهده بازار</b><small>قیمت و تحلیل زنده، بدون معامله.</small></div><div class="onboarding-choice ' + (onboardingSelection === "paper" ? "selected" : "") + '" data-onboarding-mode="paper"><b>حساب تمرینی</b><small>سرمایه مجازی و معامله شبیه‌سازی‌شده.</small></div>';
      content.querySelectorAll("[data-onboarding-mode]").forEach((item) => item.addEventListener("click", () => {
        onboardingSelection = item.dataset.onboardingMode;
        renderOnboarding();
      }));
    } else {
      title.textContent = "اتصال‌ها را هر زمان خواستی انجام بده";
      description.textContent = "از منوی «اتصال سرویس‌ها» صرافی یا ارائه‌دهنده بانکی را انتخاب کن. ابتدا در سایت رسمی وارد می‌شوی و مجوزها را خودت تأیید می‌کنی.";
      content.innerHTML = '<div class="onboarding-connection-preview"><span>Binance</span><span>Coinbase</span><span>بانک</span></div><p class="helper">اتصال‌هایی که هنوز تأیید یا پیکربندی نشده‌اند، متصل نمایش داده نمی‌شوند.</p>';
    }
  }

  function finishOnboarding() {
    const storageId = guestMode ? "guest" : "supabase:" + (currentUser && currentUser.id || "unknown");
    root.localStorage.setItem(ONBOARDING_PREFIX + storageId, "1");
    if ($("onboardingOverlay")) $("onboardingOverlay").hidden = true;
    if (root.MarketMode) root.MarketMode.save(root.localStorage, "marketpilot.mode.v1", onboardingSelection);
    root.dispatchEvent(new CustomEvent("marketpilot-onboarding-complete", { detail: { mode: onboardingSelection } }));
  }

  function bindAuthUi() {
    root.document.querySelectorAll("[data-auth-mode]").forEach((button) =>
      button.addEventListener("click", () => selectAuthMode(button.dataset.authMode))
    );
    if ($("authForm")) $("authForm").addEventListener("submit", submitEmail);
    if ($("googleAuthBtn")) $("googleAuthBtn").addEventListener("click", signInGoogle);
    if ($("forgotPasswordBtn")) $("forgotPasswordBtn").addEventListener("click", resetPassword);
    if ($("openAuthConfigBtn")) $("openAuthConfigBtn").addEventListener("click", openConfigDialog);
    if ($("authManageBtn")) $("authManageBtn").addEventListener("click", openConfigDialog);
    if ($("saveAuthConfigBtn")) $("saveAuthConfigBtn").addEventListener("click", saveConfig);
    if ($("saveRecoveredPasswordBtn")) $("saveRecoveredPasswordBtn").addEventListener("click", updateRecoveredPassword);
    if ($("signOutBtn")) $("signOutBtn").addEventListener("click", signOut);
    if ($("signOutSettingsBtn")) $("signOutSettingsBtn").addEventListener("click", signOut);
    if ($("guestAccessBtn")) $("guestAccessBtn").addEventListener("click", () => openWorkspace(null, true));
    if ($("onboardingNextBtn")) $("onboardingNextBtn").addEventListener("click", () => {
      if (onboardingStep < 2) { onboardingStep += 1; renderOnboarding(); }
      else finishOnboarding();
    });
    if ($("onboardingBackBtn")) $("onboardingBackBtn").addEventListener("click", () => {
      onboardingStep = Math.max(0, onboardingStep - 1); renderOnboarding();
    });
    if ($("skipOnboardingBtn")) $("skipOnboardingBtn").addEventListener("click", finishOnboarding);


  }

  function continueGuest() {
    openWorkspace(null, true);
  }

  root.MarketPilotAuth = Object.freeze({
    initialize,
    getClient: () => client,
    signOut,
    openConfigDialog,
    continueGuest,
    isAuthenticated: () => Boolean(currentUser),
    getUser: () => currentUser
  });

  if (root.document) {
    if (root.document.readyState === "loading") root.document.addEventListener("DOMContentLoaded", initialize, { once: true });
    else initialize();
  }
})(typeof window !== "undefined" ? window : globalThis);
