"""所有测试都用模拟的大模型返回，不联网、不需要 Key。"""

import json
import logging

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

GOOD = {"items": [{"amount": 80, "type": "支出", "category": "餐饮", "date": "2026-12-21", "note": "火锅"}]}
BODY = {"text": "昨天吃火锅 80", "today": "2026-12-22", "timezone": "Asia/Shanghai"}
CODE = {"X-Access-Code": "test-code"}


def reply(content, status=200):
    if not isinstance(content, str):
        content = json.dumps(content, ensure_ascii=False)
    return httpx.Response(status, json={"choices": [{"message": {"content": content}}]})


@pytest.fixture
def make(tmp_path):
    """传入一组模拟返回，得到 (测试客户端, 发给模型的请求列表)"""

    def _make(*responses, **overrides):
        queue, sent = list(responses), []

        def handler(request: httpx.Request) -> httpx.Response:
            sent.append(json.loads(request.content))
            result = queue.pop(0)
            if isinstance(result, Exception):
                raise result
            return result

        options = {"api_key": "test-key", "access_code": "test-code", "usage_file": tmp_path / "usage.json"}
        settings = Settings(**(options | overrides))
        app = create_app(settings, httpx.MockTransport(handler), retry_wait=0)
        return TestClient(app), sent

    return _make


def test_success(make):
    client, sent = make(reply(GOOD))
    response = client.post("/api/parse", json=BODY, headers=CODE)
    assert response.status_code == 200
    assert response.json()["items"] == GOOD["items"]
    assert response.json()["model"] == "glm-4.7-flash"
    assert "2026-12-22，星期二" in sent[0]["messages"][0]["content"]
    assert sent[0]["thinking"] == {"type": "disabled"}


def test_code_fence_is_accepted(make):
    client, _ = make(reply(f"```json\n{json.dumps(GOOD, ensure_ascii=False)}\n```"))
    assert client.post("/api/parse", json=BODY, headers=CODE).status_code == 200


def test_missing_amount_stays_null(make):
    items = [GOOD["items"][0] | {"amount": None}]
    client, _ = make(reply({"items": items}))
    assert client.post("/api/parse", json=BODY, headers=CODE).json()["items"][0]["amount"] is None


@pytest.mark.parametrize("bad", [
    "不是 JSON",
    {"items": [GOOD["items"][0] | {"category": "吃喝"}]},
    {"items": [GOOD["items"][0] | {"amount": -5}]},
    {"items": [GOOD["items"][0] | {"date": "昨天"}]},
])
def test_bad_format_retries_once_with_error(make, bad):
    client, sent = make(reply(bad), reply(GOOD))
    assert client.post("/api/parse", json=BODY, headers=CODE).status_code == 200
    assert len(sent) == 2
    assert "格式不对" in sent[1]["messages"][-1]["content"]


def test_bad_format_twice_fails(make):
    client, sent = make(reply("x"), reply("x"))
    response = client.post("/api/parse", json=BODY, headers=CODE)
    assert response.status_code == 502 and len(sent) == 2


def test_rate_limited_then_ok(make):
    client, sent = make(reply("", 429), reply(GOOD))
    assert client.post("/api/parse", json=BODY, headers=CODE).status_code == 200
    assert [s["model"] for s in sent] == ["glm-4.7-flash"] * 2


def test_falls_back_to_second_model(make):
    client, sent = make(reply("", 429), httpx.ConnectTimeout("x"), reply(GOOD))
    response = client.post("/api/parse", json=BODY, headers=CODE)
    assert response.json()["model"] == "glm-4-flash-250414"
    assert "thinking" not in sent[2]


def test_all_models_busy(make):
    client, _ = make(*[reply("", 429)] * 3)
    response = client.post("/api/parse", json=BODY, headers=CODE)
    assert response.status_code == 503 and "繁忙" in response.json()["detail"]


def test_fallback_can_be_disabled_for_evaluation(make):
    client, sent = make(*[reply("", 429)] * 2)
    client.post("/api/parse", json=BODY | {"allow_fallback": False}, headers=CODE)
    assert len(sent) == 2


def test_wrong_or_missing_code(make):
    client, sent = make()
    assert client.post("/api/parse", json=BODY).status_code == 401
    assert client.post("/api/parse", json=BODY, headers={"X-Access-Code": "nope"}).status_code == 401
    assert client.post("/api/check", headers=CODE).status_code == 200
    assert sent == []


def test_chinese_code(make):
    client, _ = make(access_code="旺旺%1")
    headers = {"X-Access-Code": "%E6%97%BA%E6%97%BA%251"}
    assert client.post("/api/check", headers=headers).status_code == 200


def test_without_configured_code_everything_is_refused(make):
    client, _ = make(access_code="")
    assert client.post("/api/parse", json=BODY, headers={"X-Access-Code": ""}).status_code == 503


def test_rate_limit_also_covers_wrong_codes(make):
    client, _ = make(rate_per_minute=2)
    assert [client.post("/api/check").status_code for _ in range(3)] == [401, 401, 429]


def test_daily_limit_survives_restart(make):
    client, _ = make(reply(GOOD), daily_limit=1)
    assert client.post("/api/parse", json=BODY, headers=CODE).status_code == 200
    restarted, sent = make(reply(GOOD), daily_limit=1)
    assert restarted.post("/api/parse", json=BODY, headers=CODE).status_code == 429
    assert sent == []


def test_health_never_exposes_secrets(make):
    client, _ = make()
    assert client.get("/api/health").json() == {"ok": True, "configured": True}


def test_too_long_input_is_not_echoed(make):
    client, _ = make()
    response = client.post("/api/parse", json=BODY | {"text": "秘密" * 200}, headers=CODE)
    assert response.status_code == 422 and "秘密" not in response.text


def test_logs_contain_no_private_content(make, caplog):
    caplog.set_level(logging.DEBUG)
    client, _ = make(reply("x"), reply("x"))
    client.post("/api/parse", json=BODY, headers=CODE)
    for secret in ("火锅", "test-key", "test-code"):
        assert secret not in caplog.text


def test_paid_model_is_refused():
    with pytest.raises(ValueError, match="免费白名单"):
        Settings(model="glm-5.4")


def test_settings_repr_hides_secrets():
    assert "abc" not in repr(Settings(api_key="abc", access_code="abc"))
