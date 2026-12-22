"""访问口令、每分钟限流、每日调用上限。目的是防止 API Key 的额度被别人刷光。"""

import hmac
import json
import time
from collections import defaultdict, deque
from datetime import date
from pathlib import Path


def code_matches(expected: str, given: str) -> bool:
    # compare_digest 的耗时与内容无关，避免通过响应时间猜口令
    return bool(expected) and hmac.compare_digest(expected.encode(), given.encode())


class RateLimiter:
    """滑动窗口：同一来源 60 秒内最多 limit 次。"""

    def __init__(self, limit: int) -> None:
        self.limit = limit
        self.hits: dict[str, deque[float]] = defaultdict(deque)

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        window = self.hits[key]
        while window and now - window[0] > 60:
            window.popleft()
        if len(window) >= self.limit:
            return False
        window.append(now)
        return True


class DailyLimit:
    """每日调用次数写进本地文件，重启后不清零。文件里只有日期和次数。"""

    def __init__(self, limit: int, path: Path) -> None:
        self.limit = limit
        self.path = path

    def _count(self) -> int:
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
            return int(data["count"]) if data["date"] == date.today().isoformat() else 0
        except (OSError, ValueError, KeyError, TypeError):
            return 0

    def take(self) -> bool:
        count = self._count()
        if count >= self.limit:
            return False
        self.path.write_text(
            json.dumps({"date": date.today().isoformat(), "count": count + 1}), encoding="utf-8"
        )
        return True
