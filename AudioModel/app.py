from __future__ import annotations

import os

import uvicorn

from app.main import app


if __name__ == "__main__":
    host = os.getenv("AUDIO_HOST") or os.getenv("HOST") or "0.0.0.0"
    port = int(os.getenv("AUDIO_PORT") or os.getenv("PORT") or "10000")
    uvicorn.run("app.main:app", host=host, port=port, reload=False, workers=1)
