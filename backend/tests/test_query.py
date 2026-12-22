"""一句话查账：模型只返回查询条件，条件不合理就不采用。"""

import logging

import pytest

from test_api import CODE, make, reply  # noqa: F401  make 是 pytest 夹具

BODY = {"text": "上个月和同事聚会多少钱", "today": "2026-12-22", "timezone": "Asia/Shanghai"}
GOOD = {"understood": True, "metric": "合计", "type": "支出", "category": None, "keyword": "同事", "period": "上月"}


def ask(client, body=BODY):
    return client.post("/api/query", json=body, headers=CODE)


def test_returns_conditions_only(make):  # noqa: F811
    client, sent = make(reply(GOOD))
    data = ask(client).json()
    assert data["query"]["keyword"] == "同事" and data["query"]["period"] == "上月"
    assert data["model"] == "glm-4.7-flash"
    # 发给模型的只有说明和问题本身
    assert [m["role"] for m in sent[0]["messages"]] == ["system", "user"]
    assert sent[0]["messages"][1]["content"] == BODY["text"]
    assert "2026-12-22，星期二" in sent[0]["messages"][0]["content"]


@pytest.mark.parametrize("bad", [
    {"metric": "删除全部"},
    {"category": "吃喝"},
    {"period": "近几天"},  # 缺天数
    {"period": "指定日期", "date_from": "2026-12-01"},  # 缺结束日期
    {"period": "指定日期", "date_from": "2026-12-09", "date_to": "2026-12-01"},  # 前后颠倒
    {"min_amount": 100, "max_amount": 50},
    {"min_amount": -1},
])
def test_unreasonable_conditions_are_retried(make, bad):  # noqa: F811
    client, sent = make(reply(GOOD | bad), reply(GOOD))
    assert ask(client).status_code == 200
    assert len(sent) == 2 and "格式不对" in sent[1]["messages"][-1]["content"]


def test_not_understood(make):  # noqa: F811
    client, _ = make(reply({"understood": False}))
    response = ask(client)
    assert response.status_code == 422 and "没看懂" in response.json()["detail"]


def test_blank_keyword_becomes_null(make):  # noqa: F811
    client, _ = make(reply(GOOD | {"keyword": "  "}))
    assert ask(client).json()["query"]["keyword"] is None


def test_needs_access_code(make):  # noqa: F811
    client, sent = make()
    assert client.post("/api/query", json=BODY).status_code == 401
    assert sent == []


def test_question_is_not_logged(make, caplog):  # noqa: F811
    caplog.set_level(logging.DEBUG)
    client, _ = make(reply(GOOD))
    ask(client)
    assert "同事" not in caplog.text
