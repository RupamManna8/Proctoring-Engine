import cv2
import mediapipe as mp
import numpy as np
import joblib
import pandas as pd
from collections import deque

try:
    import xgboost as xgb
except ImportError:
    xgb = None

# ==========================================
# LOAD MODEL & CONFIG
# ==========================================
bundle = joblib.load(r"gaze_xgb2.pkl")
model = bundle["model"]
scaler = bundle["scaler"]
FEATURES = bundle["features"]

# ==========================================
# INITIALIZATION
# ==========================================
mp_face_mesh = mp.solutions.face_mesh
face_mesh = mp_face_mesh.FaceMesh(refine_landmarks=True)

IRIS = 468
buffer = deque(maxlen=20)
baseline = None

# Generic 3D facial model for Head Pose estimation
FACE_3D_MODEL = [
    [0.0, 0.0, 0.0],            # Nose tip
    [0.0, -330.0, -65.0],       # Chin
    [-225.0, 170.0, -135.0],    # Left eye left corner
    [225.0, 170.0, -135.0],     # Right eye right corner
    [-150.0, -150.0, -125.0],   # Left Mouth corner
    [150.0, -150.0, -125.0],    # Right mouth corner
]

# ==========================================
# HEAD POSE ESTIMATION
# ==========================================
def get_head_pose(lm, w, h):
    pts = [33, 263, 1, 61, 291, 199]
    face_2d, face_3d = [], []

    for i, pt_idx in enumerate(pts):
        x = int(lm[pt_idx].x * w)
        y = int(lm[pt_idx].y * h)
        face_2d.append([x, y])
        face_3d.append(FACE_3D_MODEL[i])

    face_2d = np.array(face_2d, dtype=np.float32)
    face_3d = np.array(face_3d, dtype=np.float32)

    # Camera matrix
    cam = np.array([[w, 0, w / 2], [0, w, h / 2], [0, 0, 1]], dtype=np.float32)
    dist = np.zeros((4, 1))

    success, rvec, _ = cv2.solvePnP(face_3d, face_2d, cam, dist, flags=cv2.SOLVEPNP_ITERATIVE)
    if not success:
        return 0, 0

    rmat, _ = cv2.Rodrigues(rvec)
    angles, *_ = cv2.RQDecomp3x3(rmat)
    
    return angles[0], angles[1]

# ==========================================
# FEATURE EXTRACTION
# ==========================================
def extract(frame):
    global baseline
    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    res = face_mesh.process(rgb)
    
    if not res.multi_face_landmarks:
        return None

    lm = res.multi_face_landmarks[0].landmark
    h, w, _ = frame.shape

    # Eye normalization
    left = lm[33]
    right = lm[133]
    iris = lm[IRIS]

    eye_width = right.x - left.x
    if abs(eye_width) < 1e-6:
        return None

    iris_x = (iris.x - left.x) / eye_width
    iris_y = iris.y - (left.y + right.y) / 2
    
    pitch, yaw = get_head_pose(lm, w, h)
    feat = np.array([iris_x, iris_y, pitch, yaw])

    if baseline is not None:
        feat -= baseline
    
    return feat

# ==========================================
# PREPROCESS (MATCH TRAINING)
# ==========================================
def preprocess(feat):
    iris_x, iris_y, pitch, yaw = feat
    
    # Scale and engineer features
    iris_x *= 50
    iris_y *= 50
    yaw /= 10
    pitch /= 10
    
    gaze_mag = np.sqrt(iris_x**2 + iris_y**2)
    gaze_direction = iris_x / (abs(iris_y) + 1e-5)
    
    yaw = np.clip(yaw, -5, 5)
    pitch = np.clip(pitch, -5, 5)

    return np.array([iris_x, iris_y, gaze_mag, gaze_direction, pitch, yaw])

# ==========================================
# MAIN LOOP
# ==========================================
cap = cv2.VideoCapture(0)
cv2.namedWindow("Gaze Detection", cv2.WINDOW_NORMAL)
cv2.setWindowProperty("Gaze Detection", cv2.WND_PROP_FULLSCREEN, cv2.WINDOW_FULLSCREEN)

print("System Ready. Press 'C' to calibrate center, 'ESC' to exit.")

while True:
    ret, frame = cap.read()
    if not ret:
        break

    feat = extract(frame)

    if feat is not None:
        if baseline is None:
            cv2.putText(frame, "Press C to calibrate", (30, 50), 0, 1, (0, 255, 255), 2)
        else:
            # Prepare data for prediction
            x = preprocess(feat)
            x_df = pd.DataFrame([x], columns=FEATURES)
            x_scaled = scaler.transform(x_df)

            # Get Probability
            if hasattr(model, "predict_proba"):
                prob = model.predict_proba(x_scaled)[0][1]
            else:
                if xgb is None:
                    raise RuntimeError("xgboost is required for Booster predictions")
                prob = float(model.predict(xgb.DMatrix(x_scaled, feature_names=FEATURES))[0])

            # Smoothing
            buffer.append(prob)
            smooth_prob = np.mean(buffer)
            attention = 1 - smooth_prob

            # Thresholding
            if attention > 0.6:
                status, color = "FOCUSED", (0, 255, 0)
            else:
                status, color = "DISTRACTED", (0, 0, 255)

            # UI Overlay
            cv2.putText(frame, f"{status}", (30, 50), cv2.FONT_HERSHEY_SIMPLEX, 1, color, 2)
            cv2.putText(frame, f"Score: {attention:.2f}", (30, 100), cv2.FONT_HERSHEY_SIMPLEX, 0.8, color, 2)

            # Debug Telemetry
            cv2.putText(frame, f"iris_x: {feat[0]:.3f}", (400, 50), 0, 0.7, (255, 255, 0), 2)
            cv2.putText(frame, f"yaw: {feat[3]:.2f}", (400, 80), 0, 0.7, (255, 255, 0), 2)

    cv2.imshow("Gaze Detection", frame)
    
    key = cv2.waitKey(1)
    if key == ord('c') and feat is not None:
        baseline = feat
        buffer.clear()
        print("Calibration successful.")
    elif key == 27:  # ESC Key
        break

cap.release()
cv2.destroyAllWindows()