"""接口和模型返回值的数据格式。模型返回的内容不可信，必须先通过这里的校验。"""

from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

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


class QueryOutput(BaseModel):
    """查账时大模型返回的查询条件。模型只负责理解问题，金额和日期范围由前端程序计算。"""

    model_config = ConfigDict(extra="ignore")

    understood: bool = True
    metric: Literal["合计", "笔数", "日均", "最大一笔", "明细", "分类排行", "结余"] = "合计"
    type: Literal["支出", "收入"] = "支出"
    category: Category | None = None
    keyword: str | None = Field(default=None, max_length=20)
    period: Literal[
        "未提到", "今天", "昨天", "本周", "上周", "本月", "上月", "今年", "去年", "近几天", "指定日期", "全部"
    ] = "未提到"
    days: int | None = Field(default=None, ge=1, le=3660)
    date_from: date | None = None
    date_to: date | None = None
    min_amount: float | None = Field(default=None, ge=0, le=100_000_000, allow_inf_nan=False)
    max_amount: float | None = Field(default=None, ge=0, le=100_000_000, allow_inf_nan=False)
    min_exclusive: bool = False
    max_exclusive: bool = False

    @field_validator("keyword")
    @classmethod
    def blank_to_none(cls, value: str | None) -> str | None:
        return (value or "").strip() or None

    @model_validator(mode="after")
    def check_conditions(self) -> "QueryOutput":
        if self.period == "近几天" and self.days is None:
            raise ValueError("period 是近几天时必须填 days")
        if self.period == "指定日期":
            if self.date_from is None or self.date_to is None:
                raise ValueError("period 是指定日期时必须填 date_from 和 date_to")
            if self.date_from > self.date_to:
                raise ValueError("date_from 不能晚于 date_to")
        if self.min_amount is not None and self.max_amount is not None and self.min_amount > self.max_amount:
            raise ValueError("min_amount 不能大于 max_amount")
        return self


class TextRequest(BaseModel):
    text: str = Field(min_length=1, max_length=200)
    today: date
    timezone: str = Field(default="Asia/Shanghai", max_length=50, pattern=r"^[A-Za-z0-9_+\-/]+$")


class QueryResponse(BaseModel):
    query: QueryOutput
    model: str


class ParseRequest(TextRequest):
    # 下面两项给评测脚本用
    prompt_version: Literal["v1", "v2"] = "v2"
    allow_fallback: bool = True


class ParseResponse(BaseModel):
    items: list[Item]
    model: str
    prompt_version: str
    elapsed_ms: int
