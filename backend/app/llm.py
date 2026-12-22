"""调用大模型，把一句话变成通过校验的账单列表或查询条件。

失败处理顺序：
  返回格式不对 → 把错误告诉模型，重试 1 次
  限流或超时   → 等待后重试 1 次 → 换备用模型 → 报错，由前端转为手动记账
"""

import asyncio
import re
from collections.abc import Callable
from datetime import date
from typing import TypeVar

import httpx
from pydantic import BaseModel, ValidationError

from .config import BACKEND_DIR, Settings
from .schemas import Item, ModelOutput, QueryOutput

Output = TypeVar("Output", bound=BaseModel)

WEEKDAYS = "一二三四五六日"
TIMEOUT_SECONDS = 25


class LLMError(Exception):
    """可以直接展示给用户的错误，信息里不包含用户输入和密钥。"""

    def __init__(self, message: str, status: int = 502) -> None:
        super().__init__(message)
        self.status = status


class ModelBusy(Exception):
    """限流、超时或服务端故障，值得重试或换模型。"""


def load_prompt(name: str) -> str:
    return (BACKEND_DIR / "prompts" / f"{name}.md").read_text(encoding="utf-8")


def build_messages(text: str, today: date, timezone: str, prompt: str) -> list[dict]:
    context = f"今天是 {today.isoformat()}，星期{WEEKDAYS[today.weekday()]}，时区 {timezone}。"
    return [
        {"role": "system", "content": f"{load_prompt(prompt)}\n\n{context}"},
        {"role": "user", "content": text},
    ]


def extract_json(content: str) -> str:
    """有些模型会用 ```json 包住结果，去掉外壳再校验。"""
    match = re.search(r"\{.*\}", content, re.DOTALL)
    return match.group(0) if match else content


def describe_errors(error: ValidationError) -> str:
    details = error.errors(include_input=False, include_url=False)
    return "；".join(f"{'.'.join(map(str, e['loc'])) or 'JSON'}: {e['msg']}" for e in details[:5])


class LLMClient:
    def __init__(
        self,
        settings: Settings,
        take_quota: Callable[[], bool],
        transport: httpx.AsyncBaseTransport | None = None,
        retry_wait: float = 2.0,
    ) -> None:
        self.settings = settings
        self.take_quota = take_quota
        self.transport = transport  # 测试时替换成模拟数据
        self.retry_wait = retry_wait

    async def parse(
        self, text: str, today: date, timezone: str, version: str, allow_fallback: bool = True
    ) -> tuple[list[Item], str]:
        messages = build_messages(text, today, timezone, f"parse_{version}")
        output, model = await self._complete(messages, ModelOutput, allow_fallback)
        return output.items, model

    async def query(self, text: str, today: date, timezone: str) -> tuple[QueryOutput, str]:
        messages = build_messages(text, today, timezone, "query_v1")
        output, model = await self._complete(messages, QueryOutput)
        if not output.understood:
            raise LLMError("没看懂这个问题，换个说法试试", 422)
        return output, model

    async def _complete(
        self, messages: list[dict], schema: type[Output], allow_fallback: bool = True
    ) -> tuple[Output, str]:
        attempts = [(self.settings.model, 0.0), (self.settings.model, self.retry_wait)]
        if allow_fallback and self.settings.fallback_model:
            attempts.append((self.settings.fallback_model, 0.0))

        for model, wait in attempts:
            await asyncio.sleep(wait)
            try:
                return await self._ask(model, messages, schema), model
            except ModelBusy:
                continue
        raise LLMError("大模型现在繁忙", 503)

    async def _ask(self, model: str, messages: list[dict], schema: type[Output]) -> Output:
        content = await self._chat(model, messages)
        try:
            return schema.model_validate_json(extract_json(content))
        except ValidationError as error:
            retry = messages + [
                {"role": "assistant", "content": content},
                {"role": "user", "content": f"格式不对：{describe_errors(error)}。请只输出修正后的 JSON。"},
            ]
        try:
            return schema.model_validate_json(extract_json(await self._chat(model, retry)))
        except ValidationError:
            raise LLMError("大模型返回的格式不对") from None

    async def _chat(self, model: str, messages: list[dict]) -> str:
        if not self.take_quota():
            raise LLMError("今天的大模型调用次数已用完", 429)

        body: dict = {"model": model, "messages": messages, "temperature": 0.1, "max_tokens": 1500}
        if self.settings.json_mode:
            body["response_format"] = {"type": "json_object"}
        # 接口文档写明 thinking 只有 GLM-4.5 及以上支持，备用的 GLM-4-Flash 不传
        if self.settings.disable_thinking and model == self.settings.model:
            body["thinking"] = {"type": "disabled"}

        try:
            async with httpx.AsyncClient(transport=self.transport, timeout=TIMEOUT_SECONDS) as client:
                response = await client.post(
                    f"{self.settings.base_url}/chat/completions",
                    headers={"Authorization": f"Bearer {self.settings.api_key}"},
                    json=body,
                )
        except httpx.HTTPError as error:
            raise ModelBusy from error

        if response.status_code == 429 or response.status_code >= 500:
            raise ModelBusy
        if response.status_code in (401, 403):
            raise LLMError("API Key 无效，请检查 backend/.env")
        if response.status_code != 200:
            raise LLMError(f"大模型接口返回错误 {response.status_code}")
        try:
            return response.json()["choices"][0]["message"]["content"] or ""
        except (ValueError, KeyError, IndexError, TypeError):
            raise LLMError("大模型返回的内容无法读取") from None
