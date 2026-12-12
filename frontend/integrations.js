"use strict";
(function (root) {
  const allowedRoots = [
    "binance.com", "coinbase.com", "kraken.com", "bitpanda.com",
    "truelayer.com", "gocardless.com", "paypal.com", "stripe.com"
  ];

  const groups = [
    {
      id: "exchanges",
      title: "صرافی‌های رمزارز",
      note: "برای مشاهده حساب شخصی یا ساخت کلید API",
      providers: [
        {
          id: "binance", name: "Binance", type: "API فقط‌خواندنی",
          url: "https://www.binance.com/en/my/settings/api-management",
          docs: "https://www.binance.com/en/support/faq/detail/360002502072",
          description: "در صفحه رسمی، کلید API بساز و فقط Read را فعال کن. اتصال موجودی Spot در APK اندروید پیاده‌سازی شده؛ سفارش واقعی پشتیبانی نمی‌شود.",
          footnote: "مجوز Trade، Transfer و Withdraw را فعال نکن."
        },
        {
          id: "coinbase", name: "Coinbase Advanced", type: "کلید View",
          url: "https://portal.cdp.coinbase.com/",
          docs: "https://docs.cdp.coinbase.com/advanced-trade/docs/auth",
          description: "از بخش Access → API keys یک کلید با سطح View بساز. برای کلیدهای حساب شخصی، OAuth لازم نیست؛ OAuth مربوط به اپ‌های چندکاربره است.",
          footnote: "Trade و Transfer را فعال نکن؛ IP allowlist را در صورت امکان تنظیم کن."
        },
        {
          id: "kraken", name: "Kraken Pro", type: "کلید API",
          url: "https://pro.kraken.com/",
          docs: "https://support.kraken.com/articles/how-to-create-an-api-key-on-kraken-pro",
          description: "پس از ورود به Kraken Pro از Settings → API یک کلید بساز و فقط مجوزهای Query موردنیاز را انتخاب کن.",
          footnote: "مجوز سفارش‌گذاری، برداشت و Funding لازم نیست."
        },
        {
          id: "bitpanda", name: "Bitpanda", type: "کلید Read",
          url: "https://app.bitpanda.com/my-account/apikey",
          docs: "https://docs.public.bitpanda.com/api-key-generation",
          description: "در تنظیمات API حساب، کلید v2 بساز و فقط Balances و Transaction را انتخاب کن؛ گزینه Trade برای این اتصال لازم نیست.",
          footnote: "کلید کامل فقط یک‌بار نمایش داده می‌شود و حداکثر یک‌سال اعتبار دارد."
        }
      ]
    },
    {
      id: "banks",
      title: "بانک و Open Banking",
      note: "ورود بانکی باید در صفحه امن بانک/ارائه‌دهنده انجام شود",
      providers: [
        {
          id: "truelayer", name: "TrueLayer", type: "اتصال بانکی با رضایت",
          url: "https://console.truelayer.com/",
          docs: "https://docs.truelayer.com/docs/connect-an-account",
          description: "برای انتخاب بانک و هدایت کاربر به بانک از Auth Dialog خود TrueLayer استفاده می‌شود. ابتدا باید اپ توسعه‌دهنده، Client ID، Redirect URI و دسترسی محیط موردنظر را تنظیم کنی.",
          footnote: "اتصال واقعی تا زمان تنظیم callback و تأیید/دسترسی لازم فعال نیست؛ Client Secret نباید در مرورگر قرار گیرد."
        },
        {
          id: "gocardless", name: "GoCardless Bank Account Data", type: "دسترسی توسعه‌دهنده",
          url: "https://docs.gocardless.com/docs/bank-account-data",
          docs: "https://docs.gocardless.com/docs/bank-account-data/quickstart-guide",
          description: "برای دسترسی به داده حساب بانکی در منطقه EEA، ابتدا شرایط سرویس و دسترسی پورتال Bank Account Data را بررسی و درخواست دسترسی ارائه‌دهنده را تکمیل کن.",
          footnote: "طبق شرایط سرویس، دسترسی به پورتال و واجدشرایط‌بودن باید از GoCardless تأیید شود."
        }
      ]
    },
    {
      id: "payments",
      title: "درگاه پرداخت و تسویه",
      note: "مناسب حساب تجاری/پلتفرم تأییدشده، نه اتصال حساب بانکی شخصی",
      providers: [
        {
          id: "paypal", name: "PayPal Developer", type: "حساب تجاری",
          url: "https://developer.paypal.com/dashboard/applications",
          docs: "https://developer.paypal.com/api/get-started/",
          description: "برای ساخت اپ Sandbox و دریافت Client ID به پنل توسعه‌دهنده برو. انتشار زنده به حساب Business و رعایت فرایندهای تأیید PayPal نیاز دارد.",
          footnote: "این کار به‌تنهایی واریز یا برداشت سرمایه معاملاتی را فعال نمی‌کند."
        },
        {
          id: "stripe", name: "Stripe", type: "پذیرش پرداخت",
          url: "https://dashboard.stripe.com/",
          docs: "https://docs.stripe.com/connect",
          description: "برای راه‌اندازی پرداخت یا Connect ابتدا حساب و نوع کسب‌وکار را در Stripe بررسی کن و شرایط استفاده از محصول انتخابی را بپذیر.",
          footnote: "قابلیت‌های پلتفرمی و تسویه ممکن است به کشور، نوع کسب‌وکار و تأیید Stripe وابسته باشد."
        }
      ]
    }
  ];

  function isSafeProviderUrl(value) {
    try {
      const parsed = new URL(value);
      if (parsed.protocol !== "https:" || parsed.username || parsed.password) return false;
      const host = parsed.hostname.toLowerCase();
      return allowedRoots.some((base) => host === base || host.endsWith("." + base));
    } catch (_) {
      return false;
    }
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[char]));
  }

  function setStatus(message, tone) {
    const status = root.document && root.document.getElementById("integrationStatus");
    if (!status) return;
    status.textContent = message;
    status.dataset.tone = tone || "neutral";
  }

  function render() {
    const host = root.document && root.document.getElementById("integrationDirectory");
    if (!host) return;
    host.innerHTML = groups.map((group) => {
      const cards = group.providers.map((provider) => [
        '<article class="integration-card" data-integration-card="' + escapeHtml(provider.id) + '">',
        '<div class="integration-card-top"><strong class="integration-card-name">' + escapeHtml(provider.name) + '</strong>',
        '<span class="integration-card-type">' + escapeHtml(provider.type) + '</span></div>',
        '<p>' + escapeHtml(provider.description) + '</p>',
        '<div class="integration-card-actions">',
        '<button type="button" class="integration-open" data-integration-open="' + escapeHtml(provider.id) + '">رفتن به سایت رسمی ↗</button>',
        '<a class="integration-doc" href="' + escapeHtml(provider.docs) + '" target="_blank" rel="noopener noreferrer">راهنمای رسمی سرویس</a>',
        '</div><small class="integration-card-footnote">' + escapeHtml(provider.footnote) + '</small></article>'
      ].join("")).join("");
      return [
        '<section class="integration-group" aria-labelledby="integration-' + escapeHtml(group.id) + '">',
        '<h4 class="integration-group-title" id="integration-' + escapeHtml(group.id) + '">',
        '<span>' + escapeHtml(group.title) + '</span><small>' + escapeHtml(group.note) + '</small></h4>',
        '<div class="integration-grid">' + cards + '</div></section>'
      ].join("");
    }).join("");

    host.querySelectorAll("[data-integration-open]").forEach((button) => {
      button.addEventListener("click", () => {
        const id = button.getAttribute("data-integration-open");
        const provider = groups.flatMap((group) => group.providers).find((item) => item.id === id);
        if (!provider || !isSafeProviderUrl(provider.url)) {
          setStatus("نشانی رسمی این سرویس معتبر نیست؛ برای امنیت بازشدن آن متوقف شد.", "warning");
          return;
        }

        const native = Boolean(root.Capacitor && root.Capacitor.isNativePlatform && root.Capacitor.isNativePlatform());
        if (native && root.MarketPilotExternal && typeof root.MarketPilotExternal.openUrl === "function") {
          try {
            const result = root.MarketPilotExternal.openUrl(provider.url);
            if (result && typeof result.then === "function") {
              result.then(() => setStatus(
                "صفحه رسمی " + provider.name + " باز شد. پس از ورود و تکمیل شرایط، به MarketPilot برگرد. هنوز اتصال حساب تأیید نشده است.",
                "success"
              )).catch(() => setStatus("مرورگر برای " + provider.name + " باز نشد. اتصال اینترنت و مرورگر دستگاه را بررسی کن.", "warning"));
            } else {
              setStatus("درخواست بازکردن صفحه رسمی " + provider.name + " ارسال شد؛ پس از تکمیل شرایط به MarketPilot برگرد.", "success");
            }
          } catch (_) {
            setStatus("بازکردن صفحه رسمی " + provider.name + " ناموفق بود.", "warning");
          }
          return;
        }

        const opened = root.open(provider.url, "_blank");
        if (!opened) {
          setStatus("مرورگر اجازه بازکردن زبانه جدید را نداد؛ در حال انتقال به صفحه رسمی " + provider.name + ".", "warning");
          root.location.assign(provider.url);
          return;
        }
        try { opened.opener = null; } catch (_) {}
        setStatus(
          "صفحه رسمی " + provider.name + " باز شد. پس از ورود و تکمیل شرایط، به این زبانه برگرد. بازشدن سایت به‌معنی اتصال حساب نیست.",
          "success"
        );
      });
    });
  }

  const api = Object.freeze({ groups, allowedRoots, isSafeProviderUrl, render });
  root.MarketPilotIntegrations = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root.document) {
    if (root.document.readyState === "loading") root.document.addEventListener("DOMContentLoaded", render, { once: true });
    else render();
  }
})(typeof window !== "undefined" ? window : globalThis);
