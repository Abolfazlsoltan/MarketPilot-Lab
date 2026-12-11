"use strict";
(() => {
  const $ = id => document.getElementById(id);
  const history = [];
  let enabled = false;
  let busy = false;
  const nativeApp = Boolean(window.Capacitor?.isNativePlatform?.()) ||
    (location.protocol === "https:" && location.hostname === "localhost");

  function setStatus(label, availability, ready) {
    const badge = $("assistantStatus");
    badge.textContent = label;
    badge.classList.toggle("assistant-ready", Boolean(ready));
    badge.classList.toggle("assistant-offline", !ready);
    $("assistantAvailability").textContent = availability;
  }

  function addMessage(role, text, pending = false) {
    const host = $("assistantMessages");
    const article = document.createElement("article");
    article.className = "assistant-message " + role + (pending ? " pending" : "");
    const title = document.createElement("b");
    title.textContent = role === "user" ? "شما" : "MarketPilot AI";
    const body = document.createElement("p");
    body.textContent = String(text || "");
    article.append(title, body);
    host.appendChild(article);
    host.scrollTop = host.scrollHeight;
    return body;
  }

  function setControls(ready) {
    $("assistantInput").disabled = !ready;
    $("assistantSend").disabled = !ready;
    document.querySelectorAll("[data-ai-prompt]").forEach(button => {
      button.disabled = !ready;
    });
  }

  async function checkStatus() {
    if (nativeApp) {
      enabled = false;
      setControls(false);
      setStatus("سرور لازم است", "نسخه Android فعلاً به سرور گفتگو متصل نیست. برای امنیت، کلید AI داخل APK قرار داده نمی‌شود.", false);
      return;
    }
    try {
      const response = await fetch("/api/assistant/status", {
        headers: { "Accept": "application/json" }
      });
      if (!response.ok) throw new Error("وضعیت سرویس دریافت نشد.");
      const data = await response.json();
      enabled = data.enabled === true;
      if (enabled) {
        const provider = data.provider ? " · " + data.provider : "";
        const model = data.model ? " / " + data.model : "";
        setStatus("متصل", "دستیار آماده است" + provider + model, true);
      } else {
        setStatus("نیازمند پیکربندی", "مدیر سرور باید ارائه‌دهنده، مدل و کلید را در متغیرهای محیطی backend تنظیم کند.", false);
      }
      setControls(enabled);
    } catch (_) {
      enabled = false;
      setControls(false);
      setStatus("سرویس در دسترس نیست", "اتصال به سرور دستیار برقرار نشد.", false);
    }
  }

  async function sendMessage(value) {
    const question = String(value || "").trim();
    if (!question || question.length < 2 || question.length > 600 || busy || !enabled) return;
    $("assistantInput").value = "";
    addMessage("user", question);
    busy = true;
    $("assistantSend").disabled = true;
    const pending = addMessage("assistant", "در حال بررسی داده‌های عمومی و آماده‌سازی پاسخ…", true);
    try {
      const response = await fetch("/api/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({
          question,
          symbol: $("assistantSymbol").value,
          timeframe: $("assistantTimeframe").value,
          history: history.slice(-8)
        })
      });
      let data = {};
      try { data = await response.json(); } catch (_) {}
      if (!response.ok) throw new Error(data.detail || "پاسخ دستیار دریافت نشد.");
      const answer = String(data.answer || "پاسخی دریافت نشد.");
      const quality = data.data_quality || {};
      const warnings = Array.isArray(quality.warnings)
        ? quality.warnings.filter(item => typeof item === "string" && item.trim())
        : [];
      const qualityNotice = warnings.length
        ? "کیفیت داده: " + warnings.join(" ") +
          (quality.decision_ready === false ? " برای انتخاب سناریویی، داده کافی نیست." : "")
        : "";
      pending.textContent = [qualityNotice, answer].filter(Boolean).join("\\n\\n");
      history.push({ role: "user", content: question });
      history.push({ role: "assistant", content: answer.slice(0, 900) });
      while (history.length > 8) history.shift();
      setStatus("متصل", "منبع: " + (data.source || "داده عمومی") + " · " +
        new Date(data.fetched_at || Date.now()).toLocaleTimeString("fa-IR"), true);
    } catch (error) {
      pending.textContent = error.message || "خطا در دریافت پاسخ.";
      pending.parentElement.classList.add("assistant-error");
    } finally {
      busy = false;
      $("assistantSend").disabled = !enabled;
    }
  }

  $("assistantForm").addEventListener("submit", event => {
    event.preventDefault();
    sendMessage($("assistantInput").value);
  });
  $("assistantInput").addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendMessage($("assistantInput").value);
    }
  });
  document.querySelectorAll("[data-ai-prompt]").forEach(button => {
    button.addEventListener("click", () => sendMessage(button.dataset.aiPrompt));
  });
  $("assistantClear").addEventListener("click", () => {
    history.length = 0;
    $("assistantMessages").replaceChildren();
    addMessage("assistant", "گفت‌وگوی تازه شروع شد. می‌توانی درباره شاخص‌ها، داده‌های فعلی یا سناریوهای مشروط سؤال کنی.");
  });

  checkStatus();
})();
