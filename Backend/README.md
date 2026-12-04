# Vision Proctoring Backend (Flask + Socket.IO)

The core computer vision service for gaze estimation, face tracking, phone detection, and behavioral telemetry.

---

## 📁 Directory Layout

```text
Backend/
├── Models/
│   ├── gaze_xgb2.pkl           # Trained XGBoost gaze estimation model
│   ├── scaler_gaze2.pkl        # StandardScaler feature normalization
│   └── yolov8s.pt              # YOLOv8 neural weights for phone detection
├── services/
│   ├── calibration/
│   │   ├── calibration_manager.py   # State machine, frame collector, look-out reset
│   │   └── calibration_validator.py # Guide box geometry & feature acceptance rules
│   ├── confidence_engine.py    # Head pose (PnP solve) & eye contact scoring
│   ├── phone_and_multiface.py  # YOLO device detection & FaceMesh landmarks
│   ├── posture_engine.py       # Upper-body posture & slouch detection
│   └── risk_engine.py          # Session-scoped incident deduplication & flags
├── tools/
│   └── verify_guide_thresholds.py # 60-frame dual-axis calibration dataset analyzer
├── tests/
│   └── test_calibration.py    # Unit tests for calibration and guide boundary rules
├── app.py                      # Flask + Socket.IO server & REST endpoints
└── requirements.txt            # Python dependencies
```

---

## ⚙️ Installation & Setup

```bash
# 1. Create and activate a virtual environment
python -m venv .venv
# On Windows:
.\.venv\Scripts\activate
# On Linux/macOS:
source .venv/bin/activate

# 2. Install pinned dependencies
pip install -r requirements.txt

# 3. Start the server
python app.py
```

The server binds to `http://localhost:8000`.

---

## 🌐 API & Socket.IO Specification

### REST Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Server health check and model loading readiness (`phone_model_ready`). |
| `GET` | `/v1/calibration` | Retrieves the latest stored gaze baseline and thresholds from `guide_thresholds.json`. |
| `POST` | `/v1/proctoring` | Evaluates a single image frame submitted via multipart form or base64 JSON. |
| `POST` | `/v1/calibrate` | Triggers a calibration session for HTTP clients. |
| `POST` | `/v1/start` | Signals the start of live proctoring streaming for HTTP clients. |

### Socket.IO Real-Time Events (Namespace: `/`)

| Event Name | Direction | Payload | Description |
| :--- | :---: | :--- | :--- |
| `calibrate` | Client $\to$ Server | `{ session_id }` | Resets incidents to 0, starts a new 20-frame calibration session. |
| `frame` | Client $\to$ Server | `{ session_id, frame_base64 }` | Submits a live webcam frame for real-time analysis. |
| `gaze_update` | Server $\to$ Client | `{ status, score, eye_contact, head_pitch, head_yaw, phone_detected, alerts, ... }` | Returns real-time vision telemetry and incidents. |
| `browser_event` | Client $\to$ Server | `{ event, session_id, metadata }` | Logs security events (`FULLSCREEN_EXITED`, `DEVTOOLS_ATTEMPT`, `RESTRICTED_KEY_ATTEMPT`). |
| `start` | Client $\to$ Server | `{ session_id, baseline }` | Commences live proctoring stream with calibrated baseline; resets incident count to 0. |

---

## 🧪 Testing

Run the automated test suite:
```bash
python -m unittest tests/test_calibration.py
```
Passes 14 unit test assertions covering:
* Missing face detection
* Multiple face rejection
* Face/eyes outside the center guide box
* Look-out-of-box reset to frame 0
* Duplicate/frozen frame rejection
* Inlier median filtering
