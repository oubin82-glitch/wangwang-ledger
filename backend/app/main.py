"""后端只做一件事：替前端调用大模型。不保存账单，也不记录用户输入。"""

import time
from urllib.parse import unquote

import httpx
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from .config import BACKEND_DIR, Settings, load_settings
from .limits import DailyLimit, RateLimiter, code_matches
from .llm import LLMClient, LLMError
from .schemas import ParseRequest, ParseResponse, QueryResponse, TextRequest


def create_app(
    settings: Settings | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
    retry_wait: float = 2.0,
) -> FastAPI:
    settings = settings or load_settings()
    app = FastAPI(title="旺旺记账本", docs_url=None, redoc_url=None, openapi_url=None)
    rate = RateLimiter(settings.rate_per_minute)
    daily = DailyLimit(settings.daily_limit, settings.usage_file)
    llm = LLMClient(settings, daily.take, transport, retry_wait)

    def check_access(request: Request, code: str) -> None:
        # 先限流再验口令，防止有人反复试口令
        if not rate.allow(request.client.host if request.client else "unknown"):
            raise HTTPException(429, "操作太频繁，请稍后再试")
        if not settings.access_code:
            raise HTTPException(503, "后端还没有设置访问口令")
        if not code_matches(settings.access_code, unquote(code)):
            raise HTTPException(401, "访问口令不对")

    @app.exception_handler(RequestValidationError)
    async def bad_request(_: Request, __: RequestValidationError) -> JSONResponse:
        # 默认的错误信息会带上用户输入，这里换成固定文案
        return JSONResponse({"detail": "输入内容不符合要求（最多 200 字）"}, status_code=422)

    @app.get("/api/health")
    async def health() -> dict:
        return {"ok": True, "configured": bool(settings.api_key and settings.access_code)}

    @app.post("/api/check")
    async def check(request: Request, x_access_code: str = Header(default="", max_length=100)) -> dict:
        check_access(request, x_access_code)
        return {"ok": True, "configured": bool(settings.api_key)}

    @app.post("/api/parse")
    async def parse(
        body: ParseRequest, request: Request, x_access_code: str = Header(default="", max_length=100)
    ) -> ParseResponse:
        check_access(request, x_access_code)
        if not settings.api_key:
            raise HTTPException(503, "后端还没有填写 API Key")
        started = time.perf_counter()
        try:
            items, model = await llm.parse(
                body.text, body.today, body.timezone, body.prompt_version, body.allow_fallback
            )
        except LLMError as error:
            raise HTTPException(error.status, str(error)) from None
        elapsed = round((time.perf_counter() - started) * 1000)
        return ParseResponse(
            items=items, model=model, prompt_version=body.prompt_version, elapsed_ms=elapsed
        )

    @app.post("/api/query")
    async def query(
        body: TextRequest, request: Request, x_access_code: str = Header(default="", max_length=100)
    ) -> QueryResponse:
        """只把问题转成查询条件。后端拿不到账单，金额由前端计算。"""
        check_access(request, x_access_code)
        if not settings.api_key:
            raise HTTPException(503, "后端还没有填写 API Key")
        try:
            conditions, model = await llm.query(body.text, body.today, body.timezone)
        except LLMError as error:
            raise HTTPException(error.status, str(error)) from None
        return QueryResponse(query=conditions, model=model)

    # 前端构建好之后由后端一起提供，本地只需要启动一个程序
    dist = BACKEND_DIR.parent / "frontend" / "dist"
    if dist.is_dir():
        app.mount("/", StaticFiles(directory=dist, html=True), name="frontend")
    return app
