# Background Voice and Noise Detector

AudioModel detects background voice and elevated ambient noise from uploaded audio or audio chunks. It uses lightweight NumPy signal analysis and does not transcribe speech or classify emotion.

## Run locally

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 10000
```

The API is available at `http://localhost:10000`; interactive API documentation is at `/docs`.

## Endpoints

- `GET /health` — detector health.
- `POST /api/v1/detect` — multipart WAV, MP3, OGG, or FLAC audio upload using the `file` field.
- `POST /api/v1/detect_chunk` — JSON with base64 `audio`, optional `sample_rate`, and optional `session_id`.

`POST /analyze` and `POST /api/v1/analyze` remain as compatibility aliases for `/api/v1/detect`; they return detection results only.

The detection response includes `voice_detected`, `voice_confidence`, `noise_detected`, `noise_level_db`, `snr_db`, and a status/message.

## Test

Run detector unit tests from this directory:

```powershell
python -m unittest discover -s tests
```

With the service running, the HTTP smoke test is:

```powershell
python test.py
```

## Docker

Build and run this service alone:

```powershell
docker compose up --build
```

From the repository root, `docker compose up --build` starts the frontend, proctoring backend, and this detector together.
