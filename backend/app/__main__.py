"""启动方式：在 backend 目录运行 python -m app"""

import uvicorn

from .main import create_app

if __name__ == "__main__":
    # 只监听本机，局域网和外网都访问不到
    uvicorn.run(create_app(), host="127.0.0.1", port=8000)
