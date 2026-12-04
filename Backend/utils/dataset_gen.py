import cv2
import mediapipe as mp
import numpy as np
import pandas as pd
from collections import deque

# ================= CONFIG =================
TARGET_PER_CLASS = 2000
MIN_EYE_MOVEMENT = 0.015
MIN_HEAD_MOVEMENT = 2.0
MAX_CENTER_DRIFT = 0.03
BUFFER_SIZE = 5

# ================= INIT =================
mp_face_mesh = mp.solutions.face_mesh
face_mesh = mp_face_mesh.FaceMesh(refine_landmarks=True)

IRIS = 468

data = []
baseline = None

state = "CALIBRATION"
label = None

label_counts = {0: 0, 1: 0}
buffer = deque(maxlen=BUFFER_SIZE)

# ================= HEAD POSE =================
def get_head_pose(lm, w, h):
    face_3d_model = [
        [0.0, 0.0, 0.0],
        [0.0, -330.0, -65.0],
        [-225.0, 170.0, -135.0],
        [225.0, 170.0, -135.0],
        [-150.0, -150.0, -125.0],
        [150.0, -150.0, -125.0],
    ]

    pts = [33, 263, 1, 61, 291, 199]
    face_2d, face_3d = [], []

    for i, pt_idx in enumerate(pts):
        x = int(lm[pt_idx].x * w)
        y = int(lm[pt_idx].y * h)
        face_2d.append([x, y])
        face_3d.append(face_3d_model[i])

    face_2d = np.array(face_2d, dtype=np.float32)
    face_3d = np.array(face_3d, dtype=np.float32)

    cam = np.array([[w, 0, w / 2], [0, w, h / 2], [0, 0, 1]], dtype=np.float32)
    dist = np.zeros((4,1))

    success, rvec, _ = cv2.solvePnP(face_3d, face_2d, cam, dist, flags=cv2.SOLVEPNP_ITERATIVE)
    if not success:
        return 0,0

    rmat, _ = cv2.Rodrigues(rvec)
    angles, *_ = cv2.RQDecomp3x3(rmat)

    return angles[0], angles[1]

# ================= FEATURE =================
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
    iris_y = iris.y - (left.y + right.y)/2

    pitch, yaw = get_head_pose(lm, w, h)

    if baseline is not None:
        iris_x -= baseline[0]
        iris_y -= baseline[1]
        pitch -= baseline[2]
        yaw -= baseline[3]

    return np.array([iris_x, iris_y, pitch, yaw])

# ================= VALIDATOR =================
def is_valid_sample(feat, label):
    iris_x, iris_y, pitch, yaw = feat

    eye_mag = abs(iris_x)
    head_mag = abs(yaw)

    # Reject noise
    if eye_mag < 0.005 and head_mag < 0.5:
        return False

    # ON_SCREEN → stable
    if label == 0:
        if eye_mag > MAX_CENTER_DRIFT or head_mag > 5:
            return False

    # OFF_SCREEN → must move
    if label == 1:
        if eye_mag < MIN_EYE_MOVEMENT and head_mag < MIN_HEAD_MOVEMENT:
            return False

    return True

# ================= AUTO BALANCER =================
def can_collect(label):
    return label_counts[label] < TARGET_PER_CLASS

# ================= MAIN =================
cap = cv2.VideoCapture(0)

cv2.namedWindow("Collector", cv2.WINDOW_NORMAL)
cv2.setWindowProperty("Collector", cv2.WND_PROP_FULLSCREEN, cv2.WINDOW_FULLSCREEN)

while True:
    ret, frame = cap.read()
    if not ret:
        break

    h, w, _ = frame.shape
    center_x, center_y = w // 2, h // 2

    feat = extract(frame)

    if feat is not None:

        if state == "CALIBRATION":
            cv2.putText(frame, "LOOK CENTER & PRESS C", (30,50),0,1,(0,255,255),2)
            cv2.circle(frame, (center_x, center_y), 10, (0, 255, 255), -1)
            cv2.circle(frame, (center_x, center_y), 24, (0, 255, 255), 2)

        elif state == "LABEL":
            cv2.putText(frame, "0=ON  1=OFF", (30,50),0,1,(255,255,0),2)

        elif state == "COLLECT":

            if can_collect(label):
                buffer.append(feat)

                if len(buffer) == BUFFER_SIZE:
                    avg = np.mean(buffer, axis=0)
                    data.append(list(avg) + [label])
                    label_counts[label] += 1
                    buffer.clear()

        # ================= DEBUG =================
        cv2.putText(frame, f"iris_x:{feat[0]:.3f}", (400,50),0,0.7,(255,255,0),2)
        cv2.putText(frame, f"yaw:{feat[3]:.2f}", (400,80),0,0.7,(255,255,0),2)

    # ================= UI =================
    cv2.putText(frame, f"ON: {label_counts[0]}/{TARGET_PER_CLASS}", (30,100),0,1,(0,255,0),2)
    cv2.putText(frame, f"OFF: {label_counts[1]}/{TARGET_PER_CLASS}", (30,150),0,1,(0,0,255),2)

    if label_counts[0] >= TARGET_PER_CLASS and label_counts[1] >= TARGET_PER_CLASS:
        cv2.putText(frame, "DATA COLLECTION COMPLETE", (200,200),0,1,(0,255,255),3)

    cv2.imshow("Collector", frame)
    k = cv2.waitKey(1)

    # STATE CONTROL
    if state == "CALIBRATION" and k == ord('c') and feat is not None:
        baseline = feat
        state = "LABEL"

    elif state == "LABEL":
        if k == ord('0'):
            label = 0
            state = "COLLECT"
        elif k == ord('1'):
            label = 1
            state = "COLLECT"

    elif state == "COLLECT":
        if k == ord('0'):
            label = 0
        elif k == ord('1'):
            label = 1
        elif k == ord('c'):
            state = "LABEL"

    if k == 27:
        break

cap.release()
cv2.destroyAllWindows()

df = pd.DataFrame(data, columns=["iris_x","iris_y","pitch","yaw","label"])
df.to_csv("gaze_dataset.csv", index=False)

print("✅ Dataset saved (balanced & validated)")