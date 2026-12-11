import asyncio
import json
from urllib.request import Request

from app import assistant


def _clear_ai_env(monkeypatch):
    for key in ("AI_PROVIDER", "AI_BASE_URL", "AI_API_KEY", "AI_MODEL"):
        monkeypatch.delenv(key, raising=False)


def test_gemini_provider_uses_openai_compatible_endpoint(monkeypatch):
    _clear_ai_env(monkeypatch)
    monkeypatch.setenv("AI_API_KEY", "example-key")
    monkeypatch.setenv("AI_MODEL", "example-model")
    config = assistant.get_config()
    assert config.enabled is True
    assert config.provider == "gemini"
    assert config.base_url == "https://generativelanguage.googleapis.com/v1beta/openai"


def test_config_does_not_allow_plain_http_remote_provider(monkeypatch):
    _clear_ai_env(monkeypatch)
    monkeypatch.setenv("AI_PROVIDER", "custom")
    monkeypatch.setenv("AI_BASE_URL", "http://example.com/v1")
    monkeypatch.setenv("AI_API_KEY", "example-key")
    monkeypatch.setenv("AI_MODEL", "example-model")
    assert assistant.get_config().enabled is False


def test_config_allows_local_development_endpoint(monkeypatch):
    _clear_ai_env(monkeypatch)
    monkeypatch.setenv("AI_PROVIDER", "custom")
    monkeypatch.setenv("AI_BASE_URL", "http://127.0.0.1:11434/v1")
    monkeypatch.setenv("AI_API_KEY", "local-placeholder")
    monkeypatch.setenv("AI_MODEL", "local-model")
    assert assistant.get_config().enabled is True


def test_build_messages_limits_history_and_keeps_system_role():
    history = [{"role": "user", "content": f"message-{index}"} for index in range(12)]
    messages = assistant.build_messages("explain the market", history, {"symbol": "BTC/USDT"})
    assert messages[0]["role"] == "system"
    assert len(messages) == 10
    assert messages[1]["content"] == "message-4"
    assert messages[-1]["role"] == "user"
    assert "BTC/USDT" in messages[-1]["content"]


def test_provider_request_uses_bearer_key_and_extracts_reply(monkeypatch):
    config = assistant.AssistantConfig(
        provider="custom",
        base_url="https://ai.example/v1",
        api_key="private-test-key",
        model="test-model",
    )
    captured = {}

    class FakeResponse:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self, size):
            return json.dumps({"choices": [{"message": {"content": "تحلیل آزمایشی"}}]}).encode("utf-8")

    def fake_urlopen(request, timeout):
        captured["request"] = request
        captured["timeout"] = timeout
        return FakeResponse()

    monkeypatch.setattr(assistant.urllib.request, "urlopen", fake_urlopen)
    reply = asyncio.run(assistant.generate_reply(config, "توضیح بده", [], {"price": 100}))
    request = captured["request"]
    assert reply == "تحلیل آزمایشی"
    assert isinstance(request, Request)
    assert request.full_url == "https://ai.example/v1/chat/completions"
    assert request.get_header("Authorization") == "Bearer private-test-key"
    assert captured["timeout"] == 25.0
    body = json.loads(request.data.decode("utf-8"))
    assert body["model"] == "test-model"
    assert body["stream"] is False
    assert body["messages"][0]["role"] == "system"


def test_rate_limiter_enforces_window_and_recovers():
    limiter = assistant.SlidingWindowLimiter(limit=2, window_seconds=10)
    assert limiter.allow("client", now=100)
    assert limiter.allow("client", now=101)
    assert limiter.allow("client", now=102) is False
    assert limiter.allow("client", now=111) is True


def test_decision_mode_is_observation_only():
    assert "ادامه مشاهده" in assistant.SYSTEM_PROMPT
    assert "صبر تا تأیید بیشتر" in assistant.SYSTEM_PROMPT
    assert "داده ناکافی" in assistant.SYSTEM_PROMPT
    assert "پیشنهاد معامله نیست" in assistant.SYSTEM_PROMPT
    assert "decision_ready برابر false" in assistant.SYSTEM_PROMPT
    assert "هیچ مقدار null" in assistant.SYSTEM_PROMPT
