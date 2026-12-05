from pathlib import Path
import sys
import os
import json
import time
from datetime import datetime

from flask import Flask, jsonify, request, send_file, send_from_directory
from flask_socketio import SocketIO, emit
import base64
import cv2
import numpy as np
import joblib
import pandas as pd
from collections import deque
import io
import math

os.environ.setdefault("PROTOCOL_BUFFERS_PYTHON_IMPLEMENTATION", "python")

def _load_backend_env():
    backend_dir = Path(__file__).resolve().parent
    candidates = [backend_dir / ".env"]
    if backend_dir.parent != Path("/"):
        candidates.append(backend_dir.parent / ".env")
    for env_file in candidates:
        if not env_file.is_file():
            continue
        try:
            with open(env_file, "r", encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if not line or line.startswith("#") or "=" not in line:
                        continue
                    k, v = line.split("=", 1)
                    k = k.strip()
                    v = v.strip().strip('"').strip("'")
                    if k and k not in os.environ:
                        os.environ[k] = v
        except Exception:
            pass

_load_backend_env()

VOICE_DETECTION = os.getenv("VOICE_DETECTION", "TRUE").strip().upper() in ("1", "TRUE", "YES", "ON")
AUDIO_MODEL_URL = os.getenv("AUDIO_MODEL_URL", "http://localhost:10000").rstrip("/")
print(f"[init] Voice Detection: {'ENABLED' if VOICE_DETECTION else 'DISABLED'} (Endpoint: {AUDIO_MODEL_URL})")

import mediapipe as mp
from google.protobuf import message_factory, symbol_database
from ultralytics import YOLO

try:
    import xgboost as xgb
except ImportError:
    xgb = None


from services.confidence_engine import ConfidenceEngine
from services.calibration import CalibrationManager
from services.posture_engine import PostureEngine
from services.risk_engine import RiskEngine





if not hasattr(message_factory.MessageFactory, "GetPrototype"):
    def _message_factory_get_prototype(self, descriptor):
        return message_factory.GetMessageClass(descriptor)
    message_factory.MessageFactory.GetPrototype = _message_factory_get_prototype

_symbol_database = symbol_database.Default()
if not hasattr(_symbol_database, "GetPrototype"):
    def _symbol_database_get_prototype(self, descriptor):
        return message_factory.GetMessageClass(descriptor)
    symbol_database.SymbolDatabase.GetPrototype = _symbol_database_get_prototype


# ================= INIT =================
app = Flask(__name__)

_cors_env = os.getenv("CORS_ALLOWED_ORIGINS", "*").strip()
_cors_origins = "*" if _cors_env == "*" else [o.strip() for o in _cors_env.split(",") if o.strip()]

# FIX: cors_allowed_origins must be set here, not just on after_request
socketio = SocketIO(
    app,
    cors_allowed_origins=_cors_origins,
    async_mode="eventlet",
    logger=False,
    engineio_logger=False,
    ping_timeout=30,
    ping_interval=10,
    max_http_buffer_size=15 * 1024 * 1024,  # 15MB buffer for video frames
)

BASE_DIR = Path(__file__).resolve().parent
MODELS_DIR = BASE_DIR / "Models"
PHONE_CLASS_ID = 67
CONF_THRESHOLD = 0.25
FACE_MIN_AREA = 4000
GAZE_BUFFER_SIZE = 5
GAZE_EMA_ALPHA = 0.35


def resolve_artifact_path(env_var: str, *fallback_paths: Path) -> Path:
    override = os.getenv(env_var)
    if override:
        candidate = Path(override).expanduser()
        if candidate.is_file():
            return candidate.resolve()
        if not candidate.is_absolute():
            for root_dir in (BASE_DIR, BASE_DIR.parent):
                anchored = root_dir / candidate
                if anchored.is_file():
                    return anchored.resolve()
        raise FileNotFoundError(f"{env_var} points to a missing file: {candidate}")

    for candidate in fallback_paths:
        if candidate.is_file():
            return candidate.resolve()

    searched = ", ".join(str(path) for path in fallback_paths)
    raise FileNotFoundError(f"Unable to locate {env_var}. Looked in: {searched}")


GAZE_MODEL_PATH = resolve_artifact_path(
    "GAZE_MODEL_PATH",
    MODELS_DIR / "gaze_xgb2.pkl",
)
PHONE_MODEL_PATH = resolve_artifact_path(
    "PHONE_MODEL_PATH",
    MODELS_DIR / "yolov8s.pt",
    MODELS_DIR / "yolov8n.pt",
)

bundle = joblib.load(str(GAZE_MODEL_PATH))
model = bundle["model"]
scaler = bundle["scaler"]
FEATURES = bundle["features"]

phone_model = YOLO(str(PHONE_MODEL_PATH))


def warmup_phone_model():
    dummy_frame = np.zeros((640, 640, 3), dtype=np.uint8)
    for _ in range(2):
        try:
            phone_model.predict(dummy_frame, conf=CONF_THRESHOLD, verbose=False)
            return True
        except Exception:
            continue
    return False


PHONE_MODEL_READY = warmup_phone_model()

mp_face_detection = mp.solutions.face_detection
face_detector = mp_face_detection.FaceDetection(min_detection_confidence=0.6)

mp_face_mesh = mp.solutions.face_mesh
try:
    face_mesh = mp_face_mesh.FaceMesh(
        max_num_faces=1,
        refine_landmarks=True,
        min_detection_confidence=0.3,
        min_tracking_confidence=0.3,
    )
except Exception:
    face_mesh = None

try:
    shared_pose = mp.solutions.pose.Pose(
        static_image_mode=False,
        model_complexity=0,
        smooth_landmarks=True,
        enable_segmentation=False,
        min_detection_confidence=0.5,
        min_tracking_confidence=0.5,
    )
except Exception:
    shared_pose = None

IRIS = 468
FACE_3D_MODEL = [
    [0.0,    0.0,    0.0],
    [0.0,   -330.0, -65.0],
    [-225.0, 170.0, -135.0],
    [225.0,  170.0, -135.0],
    [-150.0, -150.0, -125.0],
    [150.0,  -150.0, -125.0],
]

# ================= AUDIO MODEL INTEGRATION =================
import requests as _requests
_http_session = _requests.Session()
_local_detector = None
try:
    import importlib.util
    detector_path = BASE_DIR.parent / "AudioModel" / "app" / "services" / "voice_noise_detector.py"
    if detector_path.is_file():
        spec = importlib.util.spec_from_file_location("audio_detector_module", str(detector_path))
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        _local_detector = mod.VoiceNoiseDetector(
            silence_threshold_db=float(os.getenv("AUDIO_SILENCE_THRESHOLD_DB", "-52.0")),
            voice_threshold_db=float(os.getenv("AUDIO_VOICE_THRESHOLD_DB", "-42.0")),
            noise_threshold_db=float(os.getenv("AUDIO_NOISE_THRESHOLD_DB", "-24.0")),
            voice_confidence_threshold=float(os.getenv("AUDIO_VOICE_CONFIDENCE_THRESHOLD", "0.58")),
        )
        print("[audio] In-process VoiceNoiseDetector initialized successfully.")
    else:
        print(f"[audio] Using external AudioModel HTTP service: {AUDIO_MODEL_URL}")
except Exception as _e:
    print(f"[audio] In-process detector not loaded: {_e}")


def call_audio_model_detect(audio_b64: str, sample_rate: int = 16000) -> dict:
    """Call ultra-fast in-process VoiceNoiseDetector (<4ms) or HTTP fallback."""
    if not VOICE_DETECTION:
        return {"voice_detected": False, "noise_detected": False, "status": "DISABLED"}
    if _local_detector is not None:
        try:
            return _local_detector.analyze(audio_b64, sample_rate=sample_rate)
        except Exception:
            pass
    try:
        url = f"{AUDIO_MODEL_URL}/api/v1/detect_chunk"
        resp = _http_session.post(url, json={"audio": audio_b64, "sample_rate": sample_rate}, timeout=0.5)
        if resp.status_code == 200:
            return resp.json()
    except Exception:
        # Resilient local acoustic analysis fallback (stdlib wave, zero external deps)
        try:
            import wave
            raw_bytes = base64.b64decode(audio_b64.split(";base64,")[-1] if ";base64," in audio_b64 else audio_b64)
            try:
                with wave.open(io.BytesIO(raw_bytes), "rb") as wf:
                    frames = wf.readframes(wf.getnframes())
                    n_ch = wf.getnchannels()
                    data = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
                    if n_ch > 1 and len(data) >= n_ch:
                        data = data.reshape(-1, n_ch).mean(axis=1)
            except Exception:
                payload = raw_bytes[44:] if (len(raw_bytes) > 44 and raw_bytes[:4] == b"RIFF") else raw_bytes
                data = np.frombuffer(payload, dtype=np.int16).astype(np.float32) / 32768.0

            if len(data) == 0:
                return {"voice_detected": False, "noise_detected": False, "status": "SILENCE"}
            rms = float(np.sqrt(np.mean(data ** 2)))
            dbfs = float(20.0 * math.log10(max(rms, 1e-7)))
            zcr = float(np.mean(np.abs(np.diff(np.signbit(data)))))
            voice_detected = bool(dbfs > -42.0 and 0.02 < zcr < 0.22)
            noise_detected = bool(dbfs > -36.0 and not voice_detected)
            return {
                "voice_detected": voice_detected,
                "voice_confidence": 0.75 if voice_detected else 0.0,
                "noise_detected": noise_detected,
                "noise_level_db": round(dbfs - 5.0, 1),
                "status": "VOICE_DETECTED" if voice_detected else ("NOISE_DETECTED" if noise_detected else "CLEAN"),
                "fallback": True,
            }
        except Exception:
            pass
    return {"voice_detected": False, "noise_detected": False, "status": "OFFLINE"}


# ================= PER-SESSION STATE =================
# FIX: Global mutable state breaks when multiple clients connect.
# Store state keyed by socket session id (sid).
_sessions: dict[str, dict] = {}
SESSION_IDLE_TTL_SECONDS = 1800.0


def _prune_stale_sessions(now: float) -> None:
    if len(_sessions) <= 20:
        return
    stale_ids = [
        key for key, sess in _sessions.items()
        if now - sess.get("last_seen", 0.0) > SESSION_IDLE_TTL_SECONDS
    ]
    for key in stale_ids:
        drop_session(key)


def get_session(sid: str) -> dict:
    now = time.time()
    if sid not in _sessions:
        _prune_stale_sessions(now)
        risk_engine = RiskEngine()
        calibration_manager = CalibrationManager()
        confidence_engine = ConfidenceEngine(face_mesh=face_mesh, pose=shared_pose)
        posture_engine = PostureEngine(pose=shared_pose)
        _sessions[sid] = {
            "session_id": sid,
            "last_seen": now,
            "buffer": deque(maxlen=GAZE_BUFFER_SIZE),
            "baseline": None,
            "calibration_pending": False,
            "calibration": calibration_manager,
            "is_streaming": False,
            "prob_ema": None,
            "confidence_engine": confidence_engine,
            "posture_engine": posture_engine,
            "risk_engine": risk_engine,
            "audio_state": {
                "voice_detected": False,
                "voice_confidence": 0.0,
                "noise_detected": False,
                "noise_level_db": -60.0,
                "status": "CLEAN",
                "last_updated": 0.0,
            },
        }
    else:
        _sessions[sid]["last_seen"] = now
    return _sessions[sid]


def drop_session(sid: str):
    session = _sessions.pop(sid, None)
    if session is not None:
        session["posture_engine"].close()
        session["confidence_engine"].close()


def save_calibration_record(baseline, validator, session_id: str = "default") -> dict:
    """Store calibrated baseline & threshold data to persistent JSON storage."""
    try:
        calib_data = {
            "guide_box": validator.guide_box,
            "baseline": {
                "iris_x": round(float(baseline[0]), 4),
                "iris_y": round(float(baseline[1]), 4),
                "pitch": round(float(baseline[2]), 2),
                "yaw": round(float(baseline[3]), 2),
            },
            "pitch_threshold": float(validator.pitch_threshold),
            "yaw_threshold": float(validator.yaw_threshold),
            "iris_x_threshold": 0.06,
            "iris_y_threshold": 0.08,
            "iris_x_min": round(float(baseline[0]) - 0.06, 3),
            "iris_x_max": round(float(baseline[0]) + 0.06, 3),
            "iris_y_min": round(float(baseline[1]) - 0.08, 3),
            "iris_y_max": round(float(baseline[1]) + 0.08, 3),
            "calibrated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "session_id": str(session_id or "default"),
        }
        cfg_paths = [BASE_DIR / "guide_thresholds.json"]
        if BASE_DIR.parent != Path("/"):
            cfg_paths.insert(0, BASE_DIR.parent / "guide_thresholds.json")
        for p in cfg_paths:
            try:
                p.parent.mkdir(parents=True, exist_ok=True)
                with open(p, "w", encoding="utf-8") as f:
                    json.dump(calib_data, f, indent=4)
            except Exception as pe:
                print(f"[calibration] Warning writing to {p}: {pe}")

        # Also store under session archive
        session_archive_dir = BASE_DIR / "calibrations"
        session_archive_dir.mkdir(parents=True, exist_ok=True)
        archive_file = session_archive_dir / f"{session_id or 'latest'}.json"
        with open(archive_file, "w", encoding="utf-8") as f:
            json.dump(calib_data, f, indent=4)

        print(f"[calibration] Successfully stored calibration baseline to {cfg_paths[0]} and archive")
        return calib_data
    except Exception as e:
        print(f"[calibration] Error persisting calibration record: {e}")
        return {}


# ================= CORS =================
@app.after_request
def add_cors_headers(response):
    origin = request.headers.get("Origin")
    if origin:
        response.headers["Access-Control-Allow-Origin"] = origin
    else:
        response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    return response


# ================= FRAME DECODE =================
def decode_frame_base64(frame_base64):
    if not frame_base64:
        return None
    try:
        if "," in frame_base64:
            frame_base64 = frame_base64.split(",", 1)[1]
        frame_bytes = base64.b64decode(frame_base64, validate=True)
        if len(frame_bytes) > 12 * 1024 * 1024:
            return None
        frame_array = np.frombuffer(frame_bytes, dtype=np.uint8)
        frame = cv2.imdecode(frame_array, cv2.IMREAD_COLOR)
        if frame is None or frame.shape[0] > 2160 or frame.shape[1] > 3840:
            return None
        return frame
    except Exception:
        return None


def decode_frame_from_request(payload, uploaded_file=None):
    if uploaded_file is not None:
        file_bytes = uploaded_file.read()
        if not file_bytes:
            return None
        frame_array = np.frombuffer(file_bytes, dtype=np.uint8)
        return cv2.imdecode(frame_array, cv2.IMREAD_COLOR)

    if isinstance(payload, str):
        return decode_frame_base64(payload)

    if isinstance(payload, (bytes, bytearray)):
        frame_array = np.frombuffer(payload, dtype=np.uint8)
        return cv2.imdecode(frame_array, cv2.IMREAD_COLOR)

    if not isinstance(payload, dict):
        return None

    frame_value = (
        payload.get("frame_base64")
        or payload.get("frame")
        or payload.get("image")
        or payload.get("data")
    )
    return decode_frame_base64(frame_value)


# ================= DETECTION =================
def detect_phone(frame):
    global PHONE_MODEL_READY
    if not PHONE_MODEL_READY:
        return [], 0.0
    try:
        results = phone_model(frame, conf=CONF_THRESHOLD, verbose=False)
    except Exception:
        PHONE_MODEL_READY = warmup_phone_model()
        if not PHONE_MODEL_READY:
            return [], 0.0
        try:
            results = phone_model(frame, conf=CONF_THRESHOLD, verbose=False)
        except Exception:
            return [], 0.0

    boxes = []
    max_conf = 0.0
    for result in results:
        for box in result.boxes:
            if int(box.cls[0]) != PHONE_CLASS_ID:
                continue
            x1, y1, x2, y2 = map(int, box.xyxy[0])
            boxes.append((x1, y1, x2, y2))
            c = float(box.conf[0])
            if c > max_conf:
                max_conf = c
    return boxes, round(max_conf, 3)


def detect_faces(frame):
    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    results = face_detector.process(rgb)
    boxes = []
    h, w, _ = frame.shape
    if results.detections:
        for det in results.detections:
            bbox = det.location_data.relative_bounding_box
            x1 = int(bbox.xmin * w)
            y1 = int(bbox.ymin * h)
            x2 = int((bbox.xmin + bbox.width) * w)
            y2 = int((bbox.ymin + bbox.height) * h)
            if (x2 - x1) * (y2 - y1) > FACE_MIN_AREA:
                boxes.append((x1, y1, x2, y2))
    return boxes


def detect_faces_and_eyes(frame):
    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    results = face_detector.process(rgb)
    boxes = []
    eyes = []
    h, w, _ = frame.shape
    if results.detections:
        for det in results.detections:
            bbox = det.location_data.relative_bounding_box
            x1 = int(bbox.xmin * w)
            y1 = int(bbox.ymin * h)
            x2 = int((bbox.xmin + bbox.width) * w)
            y2 = int((bbox.ymin + bbox.height) * h)
            if (x2 - x1) * (y2 - y1) > FACE_MIN_AREA:
                boxes.append((x1, y1, x2, y2))
                kps = getattr(det.location_data, "relative_keypoints", [])
                if len(kps) >= 2:
                    eyes.append(((float(kps[0].x), float(kps[0].y)), (float(kps[1].x), float(kps[1].y))))
    return boxes, eyes


# ================= FEATURE EXTRACTION =================
def _extract_features_from_frame(frame):
    if face_mesh is None:
        return None

    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    res = face_mesh.process(rgb)
    if not res.multi_face_landmarks:
        return None

    lm = res.multi_face_landmarks[0].landmark
    h, w, _ = frame.shape

    # Dual-eye iris tracking with MediaPipe refined landmarks
    # Left eye: outer 33, inner 133, top 159, bottom 145, iris 468
    # Right eye: inner 362, outer 263, top 386, bottom 374, iris 473
    has_refined = len(lm) > 473

    # Left eye
    l_in = lm[133]
    l_out = lm[33]
    l_top = lm[159]
    l_bot = lm[145]
    l_iris = lm[468]

    w_l = abs(l_out.x - l_in.x)
    h_l = abs(l_bot.y - l_top.y)

    iris_x_l = (l_iris.x - min(l_out.x, l_in.x)) / max(1e-5, w_l)
    iris_y_l = (l_iris.y - min(l_top.y, l_bot.y)) / max(1e-5, h_l)

    if has_refined:
        r_in = lm[362]
        r_out = lm[263]
        r_top = lm[386]
        r_bot = lm[374]
        r_iris = lm[473]

        w_r = abs(r_out.x - r_in.x)
        h_r = abs(r_bot.y - r_top.y)

        iris_x_r = (r_iris.x - min(r_in.x, r_out.x)) / max(1e-5, w_r)
        iris_y_r = (r_iris.y - min(r_top.y, r_bot.y)) / max(1e-5, h_r)

        iris_x = float(np.clip((iris_x_l + iris_x_r) / 2.0, 0.0, 1.0))
        iris_y = float(np.clip((iris_y_l + iris_y_r) / 2.0, 0.0, 1.0))
    else:
        iris_x = float(np.clip(iris_x_l, 0.0, 1.0))
        iris_y = float(np.clip(iris_y_l, 0.0, 1.0))

    pts = [1, 199, 33, 263, 61, 291]
    face_2d, face_3d = [], []
    for i, pt_idx in enumerate(pts):
        x = int(lm[pt_idx].x * w)
        y = int(lm[pt_idx].y * h)
        face_2d.append([x, y])
        face_3d.append(FACE_3D_MODEL[i])

    face_2d = np.array(face_2d, dtype=np.float32)
    face_3d = np.array(face_3d, dtype=np.float32)
    cam = np.array([[w, 0, w / 2], [0, w, h / 2], [0, 0, 1]], dtype=np.float32)
    dist = np.zeros((4, 1))

    success, rvec, _ = cv2.solvePnP(
        face_3d, face_2d, cam, dist, flags=cv2.SOLVEPNP_ITERATIVE
    )
    if not success:
        pitch, yaw = 0.0, 0.0
    else:
        rmat, _ = cv2.Rodrigues(rvec)
        angles, *_ = cv2.RQDecomp3x3(rmat)
        raw_pitch = float(angles[0])
        pitch = (raw_pitch + 180.0) if raw_pitch < -90.0 else ((raw_pitch - 180.0) if raw_pitch > 90.0 else raw_pitch)
        yaw = float(angles[1])

    return np.array([iris_x, iris_y, pitch, yaw], dtype=np.float32)


def _crop_largest_face(frame):
    faces = detect_faces(frame)
    if not faces:
        return None

    x1, y1, x2, y2 = max(faces, key=lambda box: (box[2] - box[0]) * (box[3] - box[1]))
    h, w, _ = frame.shape
    face_w = x2 - x1
    face_h = y2 - y1
    pad_x = max(int(face_w * 0.45), 32)
    pad_y = max(int(face_h * 0.60), 32)
    crop_x1 = max(0, x1 - pad_x)
    crop_y1 = max(0, y1 - pad_y)
    crop_x2 = min(w, x2 + pad_x)
    crop_y2 = min(h, y2 + pad_y)

    if crop_x2 <= crop_x1 or crop_y2 <= crop_y1:
        return None

    crop = frame[crop_y1:crop_y2, crop_x1:crop_x2]
    if crop.size == 0:
        return None

    min_side = min(crop.shape[:2])
    if min_side < 320:
        scale = 320 / max(1, min_side)
        new_width = max(1, int(round(crop.shape[1] * scale)))
        new_height = max(1, int(round(crop.shape[0] * scale)))
        crop = cv2.resize(crop, (new_width, new_height), interpolation=cv2.INTER_CUBIC)

    return crop


def extract(frame):
    # Process uncropped frame directly with FaceMesh for true camera geometry and zero jitter
    feat = _extract_features_from_frame(frame)
    if feat is not None:
        return feat

    cropped = _crop_largest_face(frame)
    if cropped is not None:
        feat = _extract_features_from_frame(cropped)
        if feat is not None:
            return feat

    return None


def preprocess(feat):
    iris_x, iris_y, pitch, yaw = feat
    iris_x *= 50
    iris_y *= 50
    pitch /= 10
    yaw /= 10
    gaze_mag = np.sqrt(iris_x**2 + iris_y**2)
    gaze_direction = iris_x / (abs(iris_y) + 1e-5)
    pitch = np.clip(pitch, -5, 5)
    yaw = np.clip(yaw, -5, 5)
    return np.array([iris_x, iris_y, gaze_mag, gaze_direction, pitch, yaw])


def predict_probability(x_scaled):
    if hasattr(model, "predict_proba"):
        return float(model.predict_proba(x_scaled)[0][1])
    if xgb is None:
        raise RuntimeError("xgboost is required to run Booster predictions")
    return float(model.predict(xgb.DMatrix(x_scaled, feature_names=FEATURES))[0])


# ================= GAZE HANDLER =================
def handle_gaze_frame(frame, session: dict, eye_points=None, feat=None):
    if feat is None:
        feat = extract(frame)

    if session["calibration_pending"]:
        calibration = session["calibration"]
        face_boxes = detect_faces(frame)
        result = calibration.add_frame(frame, face_boxes, feat, eye_points=eye_points)
        if result["status"] == "CALIBRATION_APPROVED":
            session["baseline"] = np.array(result["baseline"], dtype=np.float32)
            calibration.validator.baseline["iris_x"] = float(result["baseline"][0])
            calibration.validator.baseline["iris_y"] = float(result["baseline"][1])
            calibration.validator.baseline["pitch"] = float(result["baseline"][2])
            calibration.validator.baseline["yaw"] = float(result["baseline"][3])
            session["calibration_pending"] = False
            session["buffer"].clear()
            session["prob_ema"] = None
            saved_record = save_calibration_record(
                result["baseline"], calibration.validator, session.get("session_id", "default")
            )
            return {
                "status": "CALIBRATED",
                "score": 0.0,
                "baseline": result["baseline"],
                "calibration": result,
                "calibration_saved": bool(saved_record),
            }
        phase = "CALIBRATION_VERIFYING" if result["status"] == "VERIFYING" else "CALIBRATING"
        rf = result["required_frames"]
        vf = min(rf, result["valid_frames"])
        return {"status": f"{phase} {vf}/{rf}", "score": 0.0,
                "calibration_status": result["status"],
                "calibration": result}

    if feat is None:
        return {"status": "NO_FACE", "score": 0.0}

    if session["baseline"] is None:
        return {"status": "WAITING_FOR_CALIBRATION", "score": 0.0}

    if not session["is_streaming"]:
        return {"status": "CALIBRATED", "score": 0.0, "baseline": session["baseline"].tolist()}

    feat_diff = feat - session["baseline"]
    d_iris_x = float(feat_diff[0])
    d_iris_y = float(feat_diff[1])
    d_pitch = float(feat_diff[2])
    d_yaw = float(feat_diff[3])

    # 1. Eyeball tracking attention:
    # Deviation of iris from calibrated neutral position (Euclidean distance in normalized eye units)
    iris_dist = float(np.sqrt(d_iris_x**2 + d_iris_y**2))
    # Eye is focused within delta <= 0.045, smoothly drops to 0 at delta >= 0.11
    iris_att = float(np.clip(1.0 - max(0.0, iris_dist - 0.045) / 0.065, 0.0, 1.0))

    # 2. Head pose attention (with natural reading/posture deadband):
    # Natural exam head movements of up to 13° pitch and 13° yaw have ZERO penalty
    pitch_excess = max(0.0, abs(d_pitch) - 13.0) / 14.0
    yaw_excess = max(0.0, abs(d_yaw) - 13.0) / 14.0
    head_att = float(np.clip(1.0 - (pitch_excess + yaw_excess), 0.0, 1.0))

    # Eyeballs drive attention directly: if either eyeballs look away OR head turns away
    raw_attention = float(np.clip(min(iris_att, head_att) * 0.65 + (iris_att * 0.60 + head_att * 0.40) * 0.35, 0.0, 1.0))

    previous_ema = session.get("prob_ema")
    effective_ema = (1.0 - raw_attention)
    session["prob_ema"] = effective_ema if previous_ema is None else (
        GAZE_EMA_ALPHA * effective_ema + (1.0 - GAZE_EMA_ALPHA) * previous_ema
    )

    attention = float(np.clip(1.0 - session["prob_ema"], 0.0, 1.0))
    status = "FOCUSED" if attention >= 0.45 else "DISTRACTED"

    return {"status": status, "score": round(attention, 3)}


SESSION_LOGS_DIR = BASE_DIR / "logs"
SESSION_LOGS_DIR.mkdir(parents=True, exist_ok=True)
SNAPSHOTS_DIR = SESSION_LOGS_DIR / "snapshots"
SNAPSHOTS_DIR.mkdir(parents=True, exist_ok=True)

def log_flagged_incident(session_id: str, ts: float, signals: dict, context: dict, summary: dict, reason: str, consecutive_frames: int, snapshot_path: str = None):
    """Log ONLY sustained flagged incidents (10 continuous frames) with frame snapshot."""
    try:
        log_path = SESSION_LOGS_DIR / f"{session_id}.jsonl"
        record = {
            "type": "flagged_incident",
            "ts": round(ts, 3),
            "timestamp": round(ts, 3),
            "signals": signals,
            "context": context,
            "score": summary.get("score", 0.0),
            "tier": summary.get("tier", "clean"),
            "events_count": len(summary.get("events", [])),
            "reason": reason,
            "consecutive_frames": consecutive_frames,
            "frame_snapshot": snapshot_path,
        }
        with open(log_path, "a", encoding="utf-8") as f:
            f.write(json.dumps(record) + "\n")
    except Exception:
        pass


def analyze_frame(frame, session: dict):
    face_boxes, eye_points = detect_faces_and_eyes(frame)
    primary_eyes = eye_points[0] if eye_points else None
    feat = extract(frame)
    gaze_result  = handle_gaze_frame(frame, session, eye_points=primary_eyes, feat=feat)

    # Real-time center face, eyes & gaze guide verification
    guide_status = session["calibration"].validator.check_guide_alignment(
        frame, face_boxes, eye_points=primary_eyes, feature=feat
    )

    # Calibration only needs face/gaze validation. Running YOLO and posture
    # inference here can block CPU deployments long enough to stall the stream.
    if session["calibration_pending"] or gaze_result.get("status") == "CALIBRATED":
        calib_snapshot = session["calibration"].snapshot()
        calib_snapshot["guide_aligned"] = guide_status["aligned"]
        calib_snapshot["guide_box"] = guide_status["guide_box"]
        return {
            **gaze_result,
            "phone_detected": False,
            "phone_count": 0,
            "face_count": len(face_boxes),
            "multiple_people_detected": len(face_boxes) > 1,
            "alerts": [],
            "detections": {
                "phones": [],
                "faces": [list(b) for b in face_boxes],
            },
            "posture": session["posture_engine"]._empty(),
            "incidents": session["risk_engine"].snapshot(),
            "calibration": calib_snapshot,
            "guide": guide_status,
            "flag_score": 0.0,
            "flag_tier": "clean",
            "flag_tier_label": "Verified Clean",
            "flag_breakdown": {},
            "flag_events": [],
            "warning": None,
        }

    phone_boxes, phone_max_conf = detect_phone(frame)
    alerts = []
    if session.get("is_streaming"):
        if len(face_boxes) > 1:
            alerts.append("MULTIPLE_PEOPLE_DETECTED")
        if phone_boxes:
            alerts.append("PHONE_DETECTED")
        for event_type in alerts:
            session["risk_engine"].process(event_type, confidence=0.8)

    confidence_data = session["confidence_engine"]._empty_result()
    status_str = gaze_result.get("status", "")

    # Prepare baseline: use calibrated session baseline if present, otherwise default forward neutral baseline
    baseline_arr = session.get("baseline")
    if baseline_arr is not None and len(baseline_arr) >= 4:
        baseline_dict = {
            "iris_x": float(baseline_arr[0]),
            "iris_y": float(baseline_arr[1]),
            "pitch": float(baseline_arr[2]),
            "yaw": float(baseline_arr[3]),
        }
    else:
        fallback_baseline = None
        guide_path = Path(__file__).resolve().parent / "guide_thresholds.json"
        if guide_path.exists():
            try:
                import json
                with open(guide_path, "r", encoding="utf-8") as f:
                    cfg = json.load(f)
                    if "baseline" in cfg:
                        b = cfg["baseline"]
                        fallback_baseline = {
                            "iris_x": float(b.get("iris_x", 0.5)),
                            "iris_y": float(b.get("iris_y", 0.5)),
                            "pitch": float(b.get("pitch", 0.0)),
                            "yaw": float(b.get("yaw", 0.0)),
                        }
            except Exception:
                pass
        baseline_dict = fallback_baseline or {
            "iris_x": 0.5,
            "iris_y": 0.5,
            "pitch": 0.0,
            "yaw": 0.0,
        }

    # Continuously run behavioral confidence analysis on all valid frames
    if not status_str.startswith("CALIBRATING"):
        att_score = gaze_result.get("score", 0.0)
        effective_attention = att_score if (att_score > 0 and "WAITING" not in status_str) else 0.85
        try:
            analyzed = session["confidence_engine"].analyze(
                frame=frame,
                baseline=baseline_dict,
                attention=effective_attention,
                feat=feat,
            )
            if analyzed is not None:
                confidence_data = analyzed
        except Exception as e:
            print(f"[confidence_engine] Error analyzing frame: {e}")

    posture = session["posture_engine"].analyze(frame) or {}
    torso_inc = posture.get("torso_inclination")
    torso_inc_val = float(torso_inc) if torso_inc is not None else 0.0
    posture_anomaly = bool(posture.get("status") == "ANOMALY" or abs(torso_inc_val) > 28.0)

    # Time-based frame signals for pure flag scoring
    frame_ts = time.time()
    head_pitch = confidence_data.get("head_pitch")
    head_yaw = confidence_data.get("head_yaw")
    gaze_att = gaze_result.get("score")
    eye_cnt = confidence_data.get("eye_contact")

    # Audio state integration
    audio_state = session.get("audio_state", {})
    if time.time() - audio_state.get("last_updated", 0.0) > 2.5:
        voice_active = False
        noise_active = False
    else:
        voice_active = bool(audio_state.get("voice_detected", False))
        noise_active = bool(audio_state.get("noise_detected", False))

    frame_signals = {
        "face_count": len(face_boxes),
        "phone_conf": float(phone_max_conf or 0.0),
        "head_pitch": float(head_pitch if head_pitch is not None else 0.0),
        "head_yaw": float(head_yaw if head_yaw is not None else 0.0),
        "attention": float(gaze_att if gaze_att is not None else 1.0),
        "eye_contact": float(eye_cnt if eye_cnt is not None else 100.0),
        "posture_anomaly": posture_anomaly,
        "voice_detected": voice_active if VOICE_DETECTION else False,
        "voice_conf": float(audio_state.get("voice_confidence", 0.85)),
        "noise_detected": noise_active if VOICE_DETECTION else False,
        "noise_conf": 0.75,
    }

    scoring_context = {
        "is_streaming": bool(session.get("is_streaming", False)),
        "is_calibrating": bool(session.get("calibration_pending", False)),
        "question_type": session.get("question_type", "multiple_choice"),
    }

    flag_summary = session["risk_engine"].process_frame_signals(
        ts=frame_ts,
        signals=frame_signals,
        context=scoring_context
    )

    # Determine if current frame has an anomaly (real-time per-frame violation only)
    is_anomaly = bool(
        status_str == "DISTRACTED" or
        abs(frame_signals["head_yaw"]) > 20.0 or
        abs(frame_signals["head_pitch"]) > 22.0 or
        frame_signals["face_count"] != 1 or
        frame_signals["phone_conf"] >= 0.50 or
        frame_signals["posture_anomaly"] or
        (VOICE_DETECTION and (frame_signals["voice_detected"] or frame_signals["noise_detected"]))
    )

    if is_anomaly:
        session["consecutive_flagged"] = session.get("consecutive_flagged", 0) + 1
    else:
        session["consecutive_flagged"] = 0

    consec = session.get("consecutive_flagged", 0)
    warning_message = None

    if consec >= 4:
        if frame_signals["phone_conf"] >= 0.50:
            primary_reason = "Phone detected in camera view"
        elif frame_signals["face_count"] > 1:
            primary_reason = "Multiple people detected in view"
        elif frame_signals["face_count"] == 0:
            primary_reason = "No candidate face visible"
        elif VOICE_DETECTION and frame_signals.get("voice_detected"):
            primary_reason = "Background voice / conversation detected in room"
        elif VOICE_DETECTION and frame_signals.get("noise_detected"):
            primary_reason = "High background noise detected"
        elif abs(frame_signals["head_yaw"]) > 20.0 or abs(frame_signals["head_pitch"]) > 22.0:
            primary_reason = "Head turned away from screen"
        elif status_str == "DISTRACTED":
            primary_reason = "Eyes looked away from screen"
        else:
            primary_reason = "Sustained behavioral anomaly"

        warning_message = f"Warning: Sustained inattention detected ({primary_reason})!"

        # Log ONLY at 4 consecutive flagged frames (and once every 20 frames if sustained)
        if session.get("is_streaming") and (consec == 4 or consec % 20 == 0):
            sid = session.get("session_id", "default")
            session_snapshot_dir = SNAPSHOTS_DIR / sid
            session_snapshot_dir.mkdir(parents=True, exist_ok=True)

            try:
                dt_str = datetime.fromtimestamp(frame_ts).strftime("%Y-%m-%d_%H-%M-%S_%f")[:-3]
            except Exception:
                dt_str = datetime.now().strftime("%Y-%m-%d_%H-%M-%S_%f")[:-3]

            snapshot_filename = f"{dt_str}.jpg"
            snapshot_file = session_snapshot_dir / snapshot_filename
            try:
                cv2.imwrite(str(snapshot_file), frame)
                snapshot_rel = f"snapshots/{sid}/{snapshot_filename}"
            except Exception:
                snapshot_rel = None

            log_flagged_incident(
                session_id=sid,
                ts=frame_ts,
                signals=frame_signals,
                context=scoring_context,
                summary=flag_summary,
                reason=primary_reason,
                consecutive_frames=consec,
                snapshot_path=snapshot_rel,
            )

    return {
        **gaze_result,
        **confidence_data,
        "phone_detected": bool(phone_boxes),
        "phone_count": len(phone_boxes),
        "face_count": len(face_boxes),
        "multiple_people_detected": len(face_boxes) > 1,
        "alerts": alerts,
        "detections": {
            "phones": [list(b) for b in phone_boxes],
            "faces":  [list(b) for b in face_boxes],
        },
        "posture": posture,
        "incidents": session["risk_engine"].snapshot(),
        "calibration": session["calibration"].snapshot(),
        "guide": guide_status,
        "flag_score": flag_summary.get("score", 0.0),
        "flag_tier": flag_summary.get("tier", "clean"),
        "flag_tier_label": flag_summary.get("tier_label", "Verified Clean"),
        "flag_breakdown": flag_summary.get("points_breakdown", {}),
        "flag_events": flag_summary.get("events", []),
        "warning": warning_message,
        "voice_detection_enabled": VOICE_DETECTION,
        "voice_detected": voice_active if VOICE_DETECTION else False,
        "voice_confidence": float(audio_state.get("voice_confidence", 0.0)),
        "noise_detected": noise_active if VOICE_DETECTION else False,
        "noise_level_db": float(audio_state.get("noise_level_db", -60.0)),
        "audio_status": audio_state.get("status", "CLEAN") if VOICE_DETECTION else "DISABLED",
    }


# ================= SOCKET EVENTS =================
@socketio.on("connect")
def on_connect(auth=None):
    sid = request.sid
    print(f"[socket] client connected: {sid}")
    get_session(sid)

    # Send initial status slightly delayed in background so namespace connect handshake completes first
    def send_initial_status(client_sid):
        socketio.sleep(0.05)
        try:
            socketio.emit(
                "gaze_update",
                {
                    "status": "WAITING_FOR_CALIBRATION",
                    "score": 0.0,
                    "face_count": 0,
                    "phone_detected": False,
                    "alerts": [],
                },
                to=client_sid,
            )
        except Exception:
            pass

    socketio.start_background_task(send_initial_status, sid)


@socketio.on("disconnect")
def on_disconnect():
    sid = request.sid
    print(f"[socket] client disconnected: {sid}")
    drop_session(sid)


@socketio.on("ping")
def on_ping():
    return {"status": "pong"}


@socketio.on("browser_event")
def on_browser_event(data=None):
    if not isinstance(data, dict) or not isinstance(data.get("event"), str):
        return {"ok": False, "error": "Invalid browser event"}
    allowed = {
        "TAB_SWITCHED", "TAB_VISIBLE", "WINDOW_BLURRED", "WINDOW_FOCUSED",
        "FULLSCREEN_ENTERED", "FULLSCREEN_EXITED", "COPY_ATTEMPT",
        "PASTE_ATTEMPT", "CONTEXT_MENU_ATTEMPT",
        "RESTRICTED_KEY_ATTEMPT", "DEVTOOLS_ATTEMPT", "SCREEN_CAPTURE_ATTEMPT",
    }
    event_type = data["event"]
    if event_type not in allowed:
        return {"ok": False, "error": "Unsupported browser event"}
    session = get_session(request.sid)
    incidents = session["risk_engine"].process(
        event_type,
        confidence=1.0,
        metadata=data.get("metadata") if isinstance(data.get("metadata"), dict) else {},
    )
    response = {"ok": True, "event": event_type, "incidents": incidents}
    emit("browser_event_ack", response, to=request.sid)
    return response


@socketio.on("get_status")
def on_get_status(data=None):
    sid = str(data.get("session_id")) if isinstance(data, dict) and data.get("session_id") else request.sid
    session = get_session(sid)
    response = {
        "status": "STREAMING" if session.get("is_streaming") else (
            "CALIBRATED" if session.get("baseline") is not None else "WAITING_FOR_CALIBRATION"
        ),
        "score": 0.0,
        "face_count": 0,
        "phone_detected": False,
        "alerts": [],
    }
    emit("gaze_update", response, to=request.sid)
    return response


@socketio.on("calibrate")
def on_calibrate(data=None):
    sid = str(data.get("session_id")) if isinstance(data, dict) and data.get("session_id") else request.sid
    session = get_session(sid)
    session["calibration"].reset()
    session["calibration"].start()
    session["baseline"] = None
    session["calibration_pending"] = True
    session["buffer"].clear()
    session["prob_ema"] = None
    session["risk_engine"].reset()

    response = {"ok": True, "status": "CALIBRATING 0/20", "score": 0.0, "baseline": None}
    emit("gaze_update", response, to=request.sid)
    return response


@socketio.on("reset_calibration")
def on_reset_calibration(data=None):
    sid = str(data.get("session_id")) if isinstance(data, dict) and data.get("session_id") else request.sid
    session = get_session(sid)
    session["calibration"].reset()
    session["baseline"] = None
    session["calibration_pending"] = False
    session["buffer"].clear()
    session["prob_ema"] = None
    session["risk_engine"].reset()

    response = {"ok": True, "status": "STANDBY", "score": 0.0, "baseline": None}
    emit("gaze_update", response, to=request.sid)
    return response


@socketio.on("cancel_calibration")
def on_cancel_calibration(data=None):
    sid = str(data.get("session_id")) if isinstance(data, dict) and data.get("session_id") else request.sid
    session = get_session(sid)
    session["calibration_pending"] = False
    return {"ok": True, "status": "CALIBRATION_CANCELLED"}


@socketio.on("start")
def on_start(data=None):
    sid = str(data.get("session_id")) if isinstance(data, dict) and data.get("session_id") else request.sid
    session = get_session(sid)
    session["is_streaming"] = True
    session["prob_ema"] = None
    session["risk_engine"].reset()
    
    if data and "baseline" in data:
        session["baseline"] = np.array(data["baseline"])

    response = {"ok": True, "status": "STREAMING", "score": 0.0}
    emit("gaze_update", response, to=request.sid)
    return response


@socketio.on("set_context")
def on_set_context(data=None):
    if isinstance(data, dict):
        sid = str(data.get("session_id") or request.sid)
        session = get_session(sid)
        if "question_type" in data:
            session["question_type"] = data["question_type"]
        return {"ok": True, "question_type": session.get("question_type")}
    return {"ok": False}


# FIX: Socket "frame" event uses per-session state and emits directly to sender
@socketio.on("frame")
def on_frame(data):
    sid = str(data.get("session_id")) if isinstance(data, dict) and data.get("session_id") else request.sid
    session = get_session(sid)
    if isinstance(data, dict):
        if "question_type" in data:
            session["question_type"] = data["question_type"]
        if VOICE_DETECTION and data.get("audio"):
            try:
                res = call_audio_model_detect(data["audio"])
                session["audio_state"] = {
                    "voice_detected": bool(res.get("voice_detected", False)),
                    "voice_confidence": float(res.get("voice_confidence", 0.0)),
                    "noise_detected": bool(res.get("noise_detected", False)),
                    "noise_level_db": float(res.get("noise_level_db", -60.0)),
                    "status": res.get("status", "CLEAN"),
                    "last_updated": time.time(),
                }
            except Exception:
                pass
    frame = decode_frame_from_request(data)

    if frame is None:
        response = {
            "status": "NO_FRAME",
            "score": 0.0,
            "phone_detected": False,
            "phone_count": 0,
            "face_count": 0,
            "multiple_people_detected": False,
            "alerts": [],
            "detections": {"phones": [], "faces": []},
        }
        emit("gaze_update", response, to=request.sid)
        return response

    try:
        response = analyze_frame(frame, session)
    except Exception as exc:
        app.logger.exception("Frame processing failed for session %s", sid)
        response = {
            "ok": False,
            "status": "FRAME_PROCESSING_ERROR",
            "error": str(exc),
            "score": 0.0,
            "phone_detected": False,
            "phone_count": 0,
            "face_count": 0,
            "alerts": [],
            "detections": {"phones": [], "faces": []},
        }
    emit("gaze_update", response, to=request.sid)
    return response


@socketio.on("audio_frame")
def on_audio_frame(data):
    sid = str(data.get("session_id")) if isinstance(data, dict) and data.get("session_id") else request.sid
    session = get_session(sid)
    if not VOICE_DETECTION:
        return {"ok": True, "voice_detection_enabled": False, "status": "DISABLED"}

    audio_b64 = data.get("audio") if isinstance(data, dict) else None
    if not audio_b64:
        return {"ok": False, "error": "No audio chunk provided"}

    sr = int(data.get("sample_rate") or 16000) if isinstance(data, dict) else 16000
    result = call_audio_model_detect(audio_b64, sample_rate=sr)
    now = time.time()
    chunk_voice = bool(result.get("voice_detected", False))

    session["audio_state"] = {
        "voice_detected": chunk_voice,
        "voice_confidence": float(result.get("voice_confidence", 0.0)),
        "noise_detected": bool(result.get("noise_detected", False)),
        "noise_level_db": float(result.get("noise_level_db", -60.0)),
        "status": result.get("status", "CLEAN"),
        "last_updated": now,
    }

    if session.get("is_streaming"):
        if chunk_voice:
            session["risk_engine"].process("VOICE_DETECTED", confidence=result.get("voice_confidence", 0.85))
        elif result.get("noise_detected"):
            session["risk_engine"].process("BACKGROUND_NOISE", confidence=0.75)

    response = {
        "ok": True,
        "voice_detection_enabled": True,
        "voice_detected": chunk_voice,
        "voice_confidence": float(result.get("voice_confidence", 0.0)),
        "noise_detected": bool(result.get("noise_detected", False)),
        "noise_level_db": float(result.get("noise_level_db", -60.0)),
        "status": result.get("status", "CLEAN"),
    }
    emit("audio_update", response, to=request.sid)
    return response


# ================= HTTP ROUTES =================
@app.route("/", methods=["GET"])
def index():
    dist_index = BASE_DIR.parent / "frontend" / "dist" / "index.html"
    if dist_index.is_file():
        return dist_index.read_text(encoding="utf-8"), 200, {"Content-Type": "text/html; charset=utf-8"}
    return jsonify({
        "ok": True,
        "service": "Proctoring Backend",
        "phone_model_ready": PHONE_MODEL_READY,
        "message": "Proctoring backend running. Run 'npm run build' or 'npm run dev' in frontend/ to view the UI."
    })


@app.route("/assets/<path:filename>", methods=["GET"])
def serve_dist_assets(filename):
    dist_assets = BASE_DIR.parent / "frontend" / "dist" / "assets"
    if dist_assets.is_dir():
        return send_from_directory(str(dist_assets), filename)
    return jsonify({"error": "Asset not found"}), 404


@app.route("/snapshots/<path:filename>", methods=["GET"])
def serve_snapshot_image(filename):
    """Serve session snapshots by relative subfolder path or filename."""
    if (SNAPSHOTS_DIR / filename).is_file():
        return send_from_directory(str(SNAPSHOTS_DIR), filename)
    return jsonify({"error": "Snapshot not found"}), 404


@app.route("/sample-audio", methods=["GET"])
def sample_audio():
    sample_path = BASE_DIR.parent / "AudioModel" / "harvard.wav"
    if sample_path.is_file():
        return send_file(str(sample_path), mimetype="audio/wav")
    return jsonify({"error": "Sample audio file not found"}), 404


@app.route("/health", methods=["GET"])
def health():
    return jsonify({
        "ok": True,
        "phone_model_ready": PHONE_MODEL_READY,
        "voice_detection_enabled": VOICE_DETECTION,
        "audio_model_url": AUDIO_MODEL_URL if VOICE_DETECTION else None,
    })


@app.route("/v1/calibration", methods=["GET"])
@app.route("/calibration", methods=["GET"])
def get_stored_calibration():
    """Retrieve the latest stored gaze baseline calibration record."""
    cfg_paths = [
        BASE_DIR.parent / "guide_thresholds.json",
        BASE_DIR / "guide_thresholds.json",
    ]
    for cfg_path in cfg_paths:
        if cfg_path.is_file():
            try:
                with open(cfg_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    return jsonify({"ok": True, "calibration": data})
            except Exception as e:
                return jsonify({"ok": False, "error": str(e)}), 500
    return jsonify({"ok": False, "message": "No calibration record stored yet"}), 404


@app.route("/v1/reset_calibration", methods=["POST"])
@app.route("/reset_calibration", methods=["POST"])
def reset_calibration_endpoint():
    data = request.get_json(silent=True) or {}
    sid = data.get("session_id", "default")
    session = get_session(sid)
    session["calibration"].reset()
    session["baseline"] = None
    session["calibration_pending"] = False
    session["buffer"].clear()
    session["prob_ema"] = None
    session["risk_engine"].reset()
    return jsonify({"ok": True, "status": "STANDBY", "baseline": None})


@app.route("/v1/proctoring", methods=["POST"])
@app.route("/proctoring", methods=["POST"])
def proctoring():
    # FIX: HTTP endpoint uses a session keyed by session_id from payload,
    # so state persists correctly across polling calls from the same client.
    payload = {
        **(request.form.to_dict() if request.form else {}),
        **(request.get_json(silent=True) or {}),
    }
    frame   = decode_frame_from_request(payload, request.files.get("frame_file"))

    if frame is None:
        return jsonify({
            "ok": False,
            "error": "Unable to decode frame",
            "status": "NO_FRAME",
            "score": 0.0,
            "phone_detected": False,
            "phone_count": 0,
            "face_count": 0,
            "multiple_people_detected": False,
            "alerts": [],
            "detections": {"phones": [], "faces": []},
        }), 400

    # Use session_id from payload to look up (or create) a named session.
    # This lets the HTTP polling share state with socket calibration/start.
    session_key = str(payload.get("session_id") or payload.get("interview_id") or "default")
    session = get_session(session_key)

    try:
        response = analyze_frame(frame, session)
    except Exception as exc:
        app.logger.exception("Frame processing failed for session %s", session_key)
        return jsonify({
            "ok": False,
            "status": "FRAME_PROCESSING_ERROR",
            "error": str(exc),
        }), 500
    return jsonify({"ok": True, **response})


@app.route("/v1/proctoring", methods=["OPTIONS"])
@app.route("/proctoring", methods=["OPTIONS"])
def proctoring_options():
    return ("", 204)


@app.route("/v1/calibrate", methods=["POST", "OPTIONS"])
@app.route("/calibrate", methods=["POST", "OPTIONS"])
def http_calibrate():
    """HTTP calibrate endpoint for clients that can't use sockets."""
    if request.method == "OPTIONS":
        return ("", 204)
    payload = {
        **(request.form.to_dict() if request.form else {}),
        **(request.get_json(silent=True) or {}),
    }
    session_key = str(payload.get("session_id") or "default")
    session = get_session(session_key)
    session["calibration"].start()
    session["calibration_pending"] = True
    session["buffer"].clear()
    session["prob_ema"] = None
    session["risk_engine"].reset()
    return jsonify({
        "ok": True,
        "status": "CALIBRATING 0/20",
        "calibration": session["calibration"].snapshot(),
    })


@app.route("/v1/start", methods=["POST", "OPTIONS"])
@app.route("/start", methods=["POST", "OPTIONS"])
def http_start():
    """HTTP start endpoint for clients that can't use sockets."""
    if request.method == "OPTIONS":
        return ("", 204)
    payload = {
        **(request.form.to_dict() if request.form else {}),
        **(request.get_json(silent=True) or {}),
    }
    session_key = str(payload.get("session_id") or "default")
    session = get_session(session_key)
    session["is_streaming"] = True
    session["buffer"].clear()
    session["prob_ema"] = None
    session["risk_engine"].reset()
    
    if "baseline" in payload:
        session["baseline"] = np.array(payload["baseline"])
        
    return jsonify({"ok": True, "status": "STREAMING"})


# ================= RUN =================
if __name__ == "__main__":
    host = os.getenv("BACKEND_HOST") or os.getenv("HOST") or "0.0.0.0"
    port = int(os.getenv("BACKEND_PORT") or os.getenv("PORT") or "8000")
    debug = os.getenv("DEBUG", "false").strip().lower() in {"1", "true", "yes", "on"}
    socketio.run(app, host=host, port=port, debug=debug)