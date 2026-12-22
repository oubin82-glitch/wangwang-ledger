"""接口和模型返回值的数据格式。模型返回的内容不可信，必须先通过这里的校验。"""

from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Category = Literal["餐饮", "交通", "购物", "居住", "娱乐", "医疗", "学习", "人情", "工资", "其他"]


class Item(BaseModel):
    model_config = ConfigDict(extra="ignore")

    amount: float | None = Field(gt=0, le=100_000_000, allow_inf_nan=False)
    type: Literal["支出", "收入"]
    category: Category
    date: date
    note: str = Field(default="", max_length=100)


class ModelOutput(BaseModel):
    """大模型必须返回的 JSON：{"items": [...]}，无关内容返回空列表。"""

    items: list[Item] = Field(max_length=20)


class ParseRequest(BaseModel):
    text: str = Field(min_length=1, max_length=200)
    today: date
    timezone: str = Field(default="Asia/Shanghai", max_length=50, pattern=r"^[A-Za-z0-9_+\-/]+$")
    # 下面两项给评测脚本用
    prompt_version: Literal["v1", "v2"] = "v2"
    allow_fallback: bool = True


class ParseResponse(BaseModel):
    items: list[Item]
    model: str
    prompt_version: str
    elapsed_ms: int
