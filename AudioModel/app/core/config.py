from __future__ import annotations

from functools import lru_cache
import os
from pathlib import Path

from pydantic import BaseModel


def _load_dotenv() -> None:
    resolved = Path(__file__).resolve()
    candidates = [resolved.parents[2] / ".env"]
    if len(resolved.parents) > 3 and resolved.parents[3] != Path("/"):
        candidates.append(resolved.parents[3] / ".env")

    for env_path in candidates:
        if not env_path.is_file():
            continue
        for line in env_path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            key = key.strip()
            value = value.strip().strip("\"'")
            if key and key not in os.environ:
                os.environ[key] = value


_load_dotenv()


class Settings(BaseModel):
    app_name: str = "Background Voice and Noise Detector"
    app_version: str = "1.0.0"
    log_level: str = "INFO"
    allowed_origins: list[str] = ["*"]
    cors_allow_credentials: bool = True
    max_upload_size_mb: int = 25

    @property
    def max_upload_size_bytes(self) -> int:
        return self.max_upload_size_mb * 1024 * 1024


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    origins = os.getenv("CORS_ALLOW_ORIGINS", "*")
    return Settings(
        app_name=os.getenv("APP_NAME", "Background Voice and Noise Detector"),
        app_version=os.getenv("APP_VERSION", "1.0.0"),
        log_level=os.getenv("LOG_LEVEL", "INFO").upper(),
        allowed_origins=[origin.strip() for origin in origins.split(",") if origin.strip()],
        cors_allow_credentials=os.getenv("CORS_ALLOW_CREDENTIALS", "true").strip().lower()
        in {"1", "true", "yes", "on"},
        max_upload_size_mb=int(os.getenv("MAX_UPLOAD_SIZE_MB", "25")),
    )
