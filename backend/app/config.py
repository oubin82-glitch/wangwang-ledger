"""所有配置都从环境变量或 backend/.env 读取，代码里不写密钥和厂商信息。"""

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class Settings:
    # repr=False：即使不小心把配置打印出来，也看不到密钥
    api_key: str = field(default="", repr=False)
    access_code: str = field(default="", repr=False)
    base_url: str = "https://open.bigmodel.cn/api/paas/v4"
    model: str = "glm-4.7-flash"
    fallback_model: str = "glm-4-flash-250414"
    free_models: tuple[str, ...] = ("glm-4.7-flash", "glm-4-flash-250414")
    disable_thinking: bool = True
    json_mode: bool = True
    rate_per_minute: int = 20
    daily_limit: int = 300
    usage_file: Path = BACKEND_DIR / "usage.json"

    def __post_init__(self) -> None:
        for model in filter(None, (self.model, self.fallback_model)):
            if model not in self.free_models:
                raise ValueError(f"模型 {model} 不在免费白名单 LLM_FREE_MODELS 中，已拒绝启动")


def load_settings() -> Settings:
    load_dotenv(BACKEND_DIR / ".env")
    env = os.environ.get

    def flag(name: str) -> bool:
        return env(name, "true").strip().lower() not in ("false", "0", "no")

    return Settings(
        api_key=env("LLM_API_KEY", "").strip(),
        access_code=env("ACCESS_CODE", "").strip(),
        base_url=env("LLM_BASE_URL", Settings.base_url).strip().rstrip("/"),
        model=env("LLM_MODEL", Settings.model).strip(),
        fallback_model=env("LLM_FALLBACK_MODEL", Settings.fallback_model).strip(),
        free_models=tuple(
            m.strip() for m in env("LLM_FREE_MODELS", ",".join(Settings.free_models)).split(",") if m.strip()
        ),
        disable_thinking=flag("LLM_DISABLE_THINKING"),
        json_mode=flag("LLM_JSON_MODE"),
        rate_per_minute=int(env("RATE_PER_MINUTE", "20")),
        daily_limit=int(env("DAILY_LIMIT", "300")),
    )
