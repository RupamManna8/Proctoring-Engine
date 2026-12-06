# AI Proctoring & Acoustic Monitor Suite

An end-to-end, real-time AI exam proctoring platform combining **computer vision proctoring** (dual-axis gaze & iris calibration, 3D head pose estimation, YOLOv8 mobile phone detection, multi-face detection, posture & blink telemetry), **lightweight acoustic voice & background noise detection**, **browser integrity lockdown**, and **explainable time-based flag scoring**.

---

## Architecture & Repository Layout

```text
ProctoringModel/
├── Backend/                        # Vision Proctoring Backend (Flask + Socket.IO + Eventlet, Port 8000)
│   ├── Models/                     # gaze_xgb2.pkl, yolov8s.pt, yolov8n.pt
│   ├── config/
│   │   └── flag_scoring.json       # FlagScorer weights, windows & tier cutoffs
│   ├── services/
│   │   ├── calibration/            # Dual-axis calibration manager & guide box validator
│   │   ├── confidence_engine.py    # 3D head pose (solvePnP), EAR blink, eye contact & EMA confidence
│   │   ├── posture_engine.py       # Upper-body shoulder/torso stability (MediaPipe Pose)
│   │   ├── risk_engine.py          # Incident aggregation & FlagScorer delegation
│   │   └── flag_scorer.py          # Deterministic time-window & hysteresis flag scorer
│   ├── tools/
│   │   ├── verify_guide_thresholds.py
│   │   ├── eval_flags.py
│   │   ├── eval_camera_proctoring.py
│   │   └── generate_evaluation_graph.py
│   ├── tests/                      # Unit tests (33 tests across calibration, scoring, voice, confidence)
│   ├── app.py                      # Main Socket.IO & REST API server
│   ├── Dockerfile
│   └── requirements.txt
│
├── AudioModel/                     # Acoustic Voice & Background Noise Detector (FastAPI, Port 10000)
│   ├── app/
│   │   ├── api/routes/detect.py    # /health, /api/v1/detect, /api/v1/detect_chunk
│   │   ├── core/config.py          # Centralized env loader & settings
│   │   ├── services/
│   │   │   └── voice_noise_detector.py # Pure NumPy/SoundFile DSP detector (<5ms)
│   │   └── main.py                 # FastAPI ASGI app
│   ├── tests/
│   │   └── test_voice_noise_detector.py
│   ├── app.py                      # Uvicorn runner
│   ├── Dockerfile
│   └── requirements.txt
│
├── frontend/                       # React 18 + Vite UI & Nginx Reverse Proxy (Port 3000)
│   ├── src/
│   │   ├── components/
│   │   │   ├── home/               # Landing page & backend status
│   │   │   ├── camera/             # Pre-exam camera & alignment diagnostics modal
│   │   │   ├── proctoring/         # Fullscreen gaze calibration & raw debug console
│   │   │   ├── exam/               # Exam environment, warning banners & score report
│   │   │   ├── voice/              # Standalone voice/noise upload & recorder tester
│   │   │   ├── combined/           # Combined interview & acoustic debug view
│   │   │   └── common/             # Header, ConfigModal, MetricCard, RawJsonViewer
│   │   ├── hooks/                  # useProctoring (WebSocket + Web Audio PCM), useServerHealth, useVoiceRecorder
│   │   ├── services/               # browserIntegrity, proctoringApi, voiceApi, wavEncoder
│   │   └── App.jsx                 # Dynamic same-origin routing & view router
│   ├── nginx.conf                  # Single-port :3000 reverse proxy for backend & audio-model
│   ├── vite.config.js              # Local Vite dev proxy matching nginx.conf
│   ├── Dockerfile
│   └── package.json
│
├── Document/                       # Technical Documentation & Benchmarks
│   ├── Architecture.md
│   ├── Explaination.md
│   ├── Working.md
│   ├── Audio_Model_Working.md
│   └── Camera_Proctoring_Evaluation_Matrix.md
│
├── docker-compose.yml              # Full 3-service orchestration (frontend, proctoring-backend, audio-model)
├── .env.example                    # Centralized configuration template (copy to .env)
└── .gitignore                      # Centralized ignore rules for Backend, AudioModel, Frontend & logs
```

---

## Documentation Directory

- **[Architecture.md](file:///d:/InterviewApp/ProctoringModel/Document/Architecture.md)** — System topology, Socket.IO schemas, microservice boundaries, and dataflow diagrams.
- **[Working.md](file:///d:/InterviewApp/ProctoringModel/Document/Working.md)** — Operational setup, test protocol, and candidate exam lifecycle.
- **[Explaination.md](file:///d:/InterviewApp/ProctoringModel/Document/Explaination.md)** — Mathematical mechanics (iris normalization, `solvePnP` head pose, EAR, EMA confidence, `FlagScorer` hysteresis).
- **[Audio_Model_Working.md](file:///d:/InterviewApp/ProctoringModel/Document/Audio_Model_Working.md)** — DSP pipeline (FFT, SBER, Wiener entropy, pitch autocorrelation, dynamic SNR & stationary fan rejection).
- **[Camera_Proctoring_Evaluation_Matrix.md](file:///d:/InterviewApp/ProctoringModel/Document/Camera_Proctoring_Evaluation_Matrix.md)** — Ground-truth gaze confusion matrix (`96.67%` accuracy, `0.9677` F1), YOLO phone metrics, and CPU latency breakdown.

---

## Quick Start (Docker Compose — Recommended)

1. **Create the centralized `.env`** (if not already present):
   ```bash
   cp .env.example .env
   ```
2. **Build and launch all three services**:
   ```bash
   docker compose up -d --build
   ```
3. **Open the application**:
   - Web UI (and Nginx reverse proxy for all backend/audio APIs): `http://localhost:3000`
   - Proctoring Backend health: `http://localhost:8000/health` (or `http://localhost:3000/health`)
   - AudioModel Swagger Docs: `http://localhost:10000/docs` (or `http://localhost:3000/voice-api/docs`)

> **Single-Port VM Deployment Note**: [frontend/nginx.conf](file:///d:/InterviewApp/ProctoringModel/frontend/nginx.conf) proxies `/socket.io/`, `/health`, `/v1/`, `/proctoring`, `/calibrate`, `/start`, `/reset_calibration`, `/calibration`, `/sample-audio`, `/snapshots/`, and `/voice-api/` internally, so exposing only port `3000` on a cloud VM is sufficient. For live camera/microphone permissions on a non-`localhost` host, serve behind HTTPS (or add the origin to `chrome://flags/#unsafely-treat-insecure-origin-as-secure` for testing).

---

## Local Development Setup (Without Docker)

### 1. Proctoring Backend (`Port 8000`)
```powershell
cd Backend
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
python app.py
```

### 2. AudioModel Service (`Port 10000`)
```powershell
cd AudioModel
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
python app.py
```

### 3. Frontend (`Port 3000`)
```powershell
cd frontend
npm install
npm run dev
```
For production builds (`npm run build` in `frontend/`), `Backend/app.py` can also serve `frontend/dist` directly on port `8000`.

---

## Centralized Environment Configuration (`.env`)

All services read defaults from the root [.env](file:///d:/InterviewApp/ProctoringModel/.env.example) (`docker-compose.yml`, `Backend/app.py`, and `AudioModel/app/core/config.py`):

| Variable | Default | Description |
| :--- | :--- | :--- |
| `FRONTEND_PORT` | `3000` | Exposed frontend & reverse-proxy port |
| `BACKEND_PORT` | `8000` | Proctoring backend port |
| `AUDIO_PORT` | `10000` | AudioModel FastAPI service port |
| `VOICE_DETECTION` | `TRUE` | Master switch to enable/disable audio proctoring |
| `AUDIO_MODEL_URL` | `http://localhost:10000` | AudioModel endpoint (`http://audio-model:10000` inside Docker) |
| `CORS_ALLOWED_ORIGINS` | `*` | Allowed Socket.IO & HTTP origins |
| `GAZE_MODEL_PATH` | `./Models/gaze_xgb2.pkl` | XGBoost gaze classifier artifact path |
| `PHONE_MODEL_PATH` | `./Models/yolov8s.pt` | YOLOv8 cell phone detector weights |
| `AUDIO_SILENCE_THRESHOLD_DB` | `-52.0` | Silence fast-path cutoff (dBFS) |
| `AUDIO_VOICE_THRESHOLD_DB` | `-42.0` | Minimum active speech level (dBFS) |
| `AUDIO_NOISE_THRESHOLD_DB` | `-24.0` | Loud ambient noise threshold (dBFS) |
| `AUDIO_VOICE_CONFIDENCE_THRESHOLD` | `0.58` | Composite acoustic speech confidence cutoff |

---

## Key Capabilities

- **Dual-Axis Gaze Calibration**: 20-frame center fixation (`1 FPS`) capturing baseline `iris_x`, `iris_y`, `pitch`, and `yaw`; resets immediately to `0/20` on look-away or head turn.
- **Vision Proctoring**: MediaPipe FaceDetection & FaceMesh (`478` iris/face landmarks), `solvePnP` 3D head pose, YOLOv8 mobile phone detection, multi-person detection, EAR blink & MediaPipe Pose posture monitoring.
- **Acoustic Voice & Noise Monitor**: Streams 1.0s 16-bit PCM WAV chunks over Socket.IO (`audio_frame` -> `audio_update`), using active-subframe DSP (`SBER`, Wiener spectral flatness, windowed F0 pitch autocorrelation, and temporal modulation gating) to flag human speech and loud non-speech disturbances while ignoring stationary fans/AC.
- **Browser Lockdown & Incident Snapshots**: Enforces native fullscreen, intercepts devtools/copy/paste/print-screen shortcuts, computes explainable `FlagScorer` points/tiers, and saves flagged snapshots chronologically (`YYYY-MM-DD_HH-MM-SS_fff.jpg`) organized per session under `Backend/logs/snapshots/<session_id>/`.

---

## API & Socket.IO Reference

### Proctoring Backend (`:8000` or proxied on `:3000`)
- `GET /health` — Backend readiness, phone model state, and voice detection flag.
- `GET /v1/calibration` — Latest stored gaze baseline thresholds.
- `POST /v1/calibrate` | `POST /v1/reset_calibration` | `POST /v1/start` | `POST /v1/proctoring` — HTTP endpoints for non-socket clients.
- `GET /snapshots/<session_id>/<filename>` — Serve logged incident snapshot images.
- **Socket.IO Events (`/`)**: `calibrate`, `reset_calibration`, `cancel_calibration`, `start`, `set_context`, `frame` (`-> gaze_update`), `audio_frame` (`-> audio_update`), `browser_event` (`-> browser_event_ack`).

### AudioModel Service (`:10000` or `/voice-api/` on `:3000`)
- `GET /health` — Detector health check.
- `POST /api/v1/detect` — Multipart audio file (`wav`, `mp3`, `ogg`, `flac`) analysis.
- `POST /api/v1/detect_chunk` — Base64 PCM/WAV streaming chunk analysis (`{ audio, sample_rate, session_id }`).

---

## Testing & Evaluation Tools

Run from the repository root:

```powershell
# Backend unit tests (33 tests)
Backend\.venv\Scripts\python.exe -m unittest discover -s Backend\tests

# AudioModel unit tests
AudioModel\.venv\Scripts\python.exe -m unittest discover -s AudioModel\tests

# Camera Proctoring Evaluation Matrix & latency audit
Backend\.venv\Scripts\python.exe Backend\tools\eval_camera_proctoring.py
```
