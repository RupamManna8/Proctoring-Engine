from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, File, HTTPException, UploadFile
from pydantic import BaseModel, Field

from app.core.config import get_settings
from app.services.voice_noise_detector import VoiceNoiseDetector

router = APIRouter(prefix="/api/v1", tags=["Voice & Noise Detection"])
compat_router = APIRouter(tags=["Voice & Noise Detection"])

detector = VoiceNoiseDetector()
MAX_AUDIO_BASE64_CHARS = 35_000_000


class AudioChunkRequest(BaseModel):
    audio: str = Field(min_length=1, max_length=MAX_AUDIO_BASE64_CHARS)
    sample_rate: int = Field(default=16000, gt=0, le=192000)
    session_id: Optional[str] = "default"


@router.post("/detect", summary="Detect background voice or noise from audio file or form")
async def detect_voice_noise_upload(
    file: UploadFile = File(..., description="Audio recording (wav, mp3, ogg, or flac)"),
) -> dict[str, Any]:
    try:
        max_upload_size = get_settings().max_upload_size_bytes
        content = await file.read(max_upload_size + 1)
        if len(content) > max_upload_size:
            raise HTTPException(status_code=413, detail="Audio upload exceeds the maximum allowed size")
        res = detector.analyze(content, allow_raw_pcm=False)
        res["ok"] = True
        res["filename"] = file.filename
        return res
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Audio processing error: {exc}") from exc


@router.post("/detect_chunk", summary="Detect background voice or noise from streaming audio chunk")
async def detect_voice_noise_chunk(payload: AudioChunkRequest) -> dict[str, Any]:
    try:
        if len(payload.audio) * 3 // 4 > get_settings().max_upload_size_bytes:
            raise HTTPException(status_code=413, detail="Audio chunk exceeds the maximum allowed size")
        res = detector.analyze(payload.audio, sample_rate=payload.sample_rate)
        res["ok"] = True
        res["session_id"] = payload.session_id
        return res
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Chunk analysis error: {exc}") from exc


@router.get("/health", summary="Voice detector health status")
async def detector_health() -> dict[str, Any]:
    return {
        "ok": True,
        "status": "healthy",
        "service": "Voice & Noise Detection API",
        "features": ["background_voice_detection", "background_noise_detection"],
    }


# Root compatibility aliases
@compat_router.post("/detect", include_in_schema=False)
async def detect_compat(file: UploadFile = File(...)) -> dict[str, Any]:
    return await detect_voice_noise_upload(file)


@compat_router.post("/detect_chunk", include_in_schema=False)
async def detect_chunk_compat(payload: AudioChunkRequest) -> dict[str, Any]:
    return await detect_voice_noise_chunk(payload)


@compat_router.post("/analyze", include_in_schema=False)
async def analyze_compat(
    file: UploadFile = File(...),
) -> dict[str, Any]:
    return await detect_voice_noise_upload(file)


@compat_router.post("/api/v1/analyze", include_in_schema=False)
async def analyze_v1_compat(
    file: UploadFile = File(...),
) -> dict[str, Any]:
    return await detect_voice_noise_upload(file)
