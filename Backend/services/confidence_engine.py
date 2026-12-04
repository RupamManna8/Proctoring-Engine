# confidence_engine.py

"""
Realtime Behavioral Confidence Engine
-------------------------------------

INPUT:
    - calibrated baseline
    - current frame

OUTPUT: observable gaze, head, posture, blink, and session-activity signals.

SAFE:
- does NOT affect proctoring
- independent module
- no socket changes
- no YOLO changes
- lightweight
"""

from collections import deque
import numpy as np
import cv2
import mediapipe as mp
import math
import time


class ConfidenceEngine:

    def __init__(self, face_mesh=None, pose=None):

        # ================= MEDIAPIPE =================
        self.mp_face_mesh = mp.solutions.face_mesh
        self.mp_pose = mp.solutions.pose

        self._owns_face_mesh = face_mesh is None
        self._owns_pose = pose is None

        self.face_mesh = face_mesh if face_mesh is not None else self.mp_face_mesh.FaceMesh(
            max_num_faces=1,
            refine_landmarks=True,
            min_detection_confidence=0.5,
            min_tracking_confidence=0.5,
        )

        self.pose = pose if pose is not None else self.mp_pose.Pose(
            static_image_mode=False,
            model_complexity=0,
            smooth_landmarks=True,
            enable_segmentation=False,
            min_detection_confidence=0.5,
            min_tracking_confidence=0.5,
        )

        # ================= STATE =================
        self.pitch_history = deque(maxlen=30)
        self.yaw_history = deque(maxlen=30)

        self.gaze_history = deque(maxlen=30)

        self.posture_history = deque(maxlen=30)

        self.confidence_history = deque(maxlen=30)

        self.blink_timestamps = deque(maxlen=100)

        self.prev_confidence = None

        # ================= LANDMARKS =================
        self.LEFT_EYE = [33, 160, 158, 133, 153, 144]
        self.RIGHT_EYE = [362, 385, 387, 263, 373, 380]

        self.IRIS = 468

        self.FACE_3D_MODEL = [
            [0.0,    0.0,    0.0],
            [0.0,   -330.0, -65.0],
            [-225.0, 170.0, -135.0],
            [225.0,  170.0, -135.0],
            [-150.0, -150.0, -125.0],
            [150.0,  -150.0, -125.0],
        ]

    # =====================================================
    # PUBLIC API
    # =====================================================

    def analyze(
        self,
        frame,
        baseline,
        attention=0.9,
        feat=None,
    ):

        features = self._extract_features(frame)

        if features is None and feat is None:
            return self._empty_result()

        if features is None:
            features = {
                "ear": 0.30,
                "shoulder_balance": 50.0,
                "head_alignment": 50.0,
                "openness": 85.0,
                "iris_x": float(feat[0]),
                "iris_y": float(feat[1]),
                "pitch": float(feat[2]),
                "yaw": float(feat[3]),
            }
        elif feat is not None and len(feat) >= 4:
            # Override with primary pipeline normalized features for 100% geometric parity
            features["iris_x"] = float(feat[0])
            features["iris_y"] = float(feat[1])
            features["pitch"] = float(feat[2])
            features["yaw"] = float(feat[3])

        # =================================================
        # BASELINE NORMALIZATION
        # =================================================

        iris_x = (
            features["iris_x"] -
            baseline["iris_x"]
        )

        iris_y = (
            features["iris_y"] -
            baseline["iris_y"]
        )

        pitch = (
            features["pitch"] -
            baseline["pitch"]
        )

        yaw = (
            features["yaw"] -
            baseline["yaw"]
        )

        ear = features["ear"]

        shoulder_balance = features["shoulder_balance"]
        head_alignment = features["head_alignment"]
        openness = features["openness"]

        # =================================================
        # TEMPORAL STATE
        # =================================================

        self.pitch_history.append(pitch)
        self.yaw_history.append(yaw)

        self.gaze_history.append([
            iris_x,
            iris_y,
        ])

        self.posture_history.append([
            shoulder_balance,
            head_alignment,
            openness,
        ])

        # =================================================
        # METRICS
        # =================================================

        eye_contact = self._eye_contact(
            iris_x,
            iris_y,
        )

        head_stability = self._head_stability()

        posture_score = self._posture_score(
            shoulder_balance,
            head_alignment,
            openness,
        )

        blink_activity = self._blink_activity(
            ear
        )

        confidence = (
            eye_contact * 0.35 +
            head_stability * 0.25 +
            posture_score * 0.20 +
            (attention * 100) * 0.20
        )

        confidence = np.clip(
            confidence,
            0,
            100
        )

        # =================================================
        # EMA SMOOTHING
        # =================================================

        if self.prev_confidence is None:
            smoothed = confidence
        else:
            smoothed = (
                0.25 * confidence +
                0.75 * self.prev_confidence
            )

        self.prev_confidence = smoothed

        self.confidence_history.append(
            smoothed
        )

        return {

            "confidence_score": round(
                float(smoothed),
                2
            ),

            "eye_contact": round(
                float(eye_contact),
                2
            ),

            "head_stability": round(
                float(head_stability),
                2
            ),

            "posture_score": round(
                float(posture_score),
                2
            ),

            "blink_activity": round(
                float(blink_activity),
                2
            ),

            "head_pitch": round(
                float(pitch),
                2
            ),

            "head_yaw": round(
                float(yaw),
                2
            ),

            "attention": round(
                float(attention * 100),
                2
            ),
            "session_activity": "ACTIVE",
        }

    # =====================================================
    # FEATURE EXTRACTION
    # =====================================================

    def _extract_features(
        self,
        frame,
    ):

        rgb = cv2.cvtColor(
            frame,
            cv2.COLOR_BGR2RGB
        )

        face_res = self.face_mesh.process(rgb)

        pose_res = self.pose.process(rgb)

        if not face_res.multi_face_landmarks:
            return None

        lm = face_res.multi_face_landmarks[0].landmark

        h, w, _ = frame.shape

        # =================================================
        # GAZE (Normalized dual-eye tracking matching calibration baseline)
        # =================================================

        l_in = lm[133]
        l_out = lm[33]
        l_top = lm[159]
        l_bot = lm[145]
        l_iris = lm[self.IRIS]

        w_l = abs(l_out.x - l_in.x)
        h_l = abs(l_bot.y - l_top.y)

        iris_x_l = (l_iris.x - min(l_in.x, l_out.x)) / max(1e-5, w_l)
        iris_y_l = (l_iris.y - min(l_top.y, l_bot.y)) / max(1e-5, h_l)

        if len(lm) > 473:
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

        # =================================================
        # HEAD POSE
        # =================================================

        pts = [1, 199, 33, 263, 61, 291]

        face_2d = []
        face_3d = []

        for i, pt_idx in enumerate(pts):

            x = int(
                lm[pt_idx].x * w
            )

            y = int(
                lm[pt_idx].y * h
            )

            face_2d.append([x, y])

            face_3d.append(
                self.FACE_3D_MODEL[i]
            )

        face_2d = np.array(
            face_2d,
            dtype=np.float32
        )

        face_3d = np.array(
            face_3d,
            dtype=np.float32
        )

        cam = np.array([
            [w, 0, w / 2],
            [0, w, h / 2],
            [0, 0, 1]
        ], dtype=np.float32)

        dist = np.zeros((4, 1))

        success, rvec, _ = cv2.solvePnP(
            face_3d,
            face_2d,
            cam,
            dist,
            flags=cv2.SOLVEPNP_ITERATIVE
        )

        pitch = 0.0
        yaw = 0.0

        if success:

            rmat, _ = cv2.Rodrigues(
                rvec
            )

            angles, *_ = cv2.RQDecomp3x3(
                rmat
            )

            raw_pitch = float(angles[0])
            pitch = (raw_pitch + 180.0) if raw_pitch < -90.0 else ((raw_pitch - 180.0) if raw_pitch > 90.0 else raw_pitch)
            yaw = float(angles[1])

        # =================================================
        # EAR
        # =================================================

        left_eye = []

        for idx in self.LEFT_EYE:

            px = int(
                lm[idx].x * w
            )

            py = int(
                lm[idx].y * h
            )

            left_eye.append((px, py))

        ear = self._eye_aspect_ratio(
            left_eye
        )

        # =================================================
        # POSE
        # =================================================

        shoulder_balance = 50
        head_alignment = 50
        openness = 50

        if pose_res.pose_landmarks:

            plm = pose_res.pose_landmarks.landmark

            ls = plm[
                self.mp_pose.PoseLandmark.LEFT_SHOULDER
            ]

            rs = plm[
                self.mp_pose.PoseLandmark.RIGHT_SHOULDER
            ]

            le = plm[
                self.mp_pose.PoseLandmark.LEFT_EAR
            ]

            re = plm[
                self.mp_pose.PoseLandmark.RIGHT_EAR
            ]

            nose = plm[
                self.mp_pose.PoseLandmark.NOSE
            ]

            shoulder_diff = abs(
                ls.y - rs.y
            )

            shoulder_balance = max(
                0,
                100 - shoulder_diff * 500
            )

            ear_center = (
                le.x + re.x
            ) / 2

            head_alignment = max(
                0,
                100 - abs(
                    nose.x - ear_center
                ) * 300
            )

            shoulder_width = abs(
                ls.x - rs.x
            )

            openness = min(
                100,
                shoulder_width * 350
            )
        else:
            # Fallback to FaceMesh geometry when shoulders are out of webcam frame
            face_mid_x = (lm[234].x + lm[454].x) / 2.0
            nose_diff = abs(lm[1].x - face_mid_x)
            head_alignment = max(0, 100 - nose_diff * 400)
            roll_diff = abs(lm[234].y - lm[454].y)
            shoulder_balance = max(0, 100 - roll_diff * 500)
            openness = 85.0

        return {
            "iris_x": iris_x,
            "iris_y": iris_y,

            "pitch": pitch,
            "yaw": yaw,

            "ear": ear,

            "shoulder_balance": shoulder_balance,
            "head_alignment": head_alignment,
            "openness": openness,
        }

    # =====================================================
    # EYE CONTACT
    # =====================================================

    def _eye_contact(
        self,
        iris_x,
        iris_y,
    ):

        offset = math.sqrt(
            iris_x ** 2 +
            iris_y ** 2
        )

        # Eye contact is 100% within natural foveal fixation deadband (offset <= 0.04)
        excess = max(0.0, offset - 0.04)
        score = max(0.0, 100.0 - excess * 350.0)

        return float(np.clip(
            score,
            0.0,
            100.0
        ))

    # =====================================================
    # HEAD STABILITY
    # =====================================================

    def _head_stability(self):

        if len(self.pitch_history) < 5:
            return 75

        pitch_std = np.std(
            self.pitch_history
        )

        yaw_std = np.std(
            self.yaw_history
        )

        movement = pitch_std + yaw_std

        score = max(
            0,
            100 - movement * 8
        )

        return np.clip(
            score,
            0,
            100
        )

    # =====================================================
    # POSTURE SCORE
    # =====================================================

    def _posture_score(
        self,
        shoulder_balance,
        head_alignment,
        openness,
    ):

        score = (
            shoulder_balance * 0.35 +
            head_alignment * 0.35 +
            openness * 0.30
        )

        return np.clip(
            score,
            0,
            100
        )

    # =====================================================
    # BLINK SCORE
    # =====================================================

    def _blink_activity(
        self,
        ear,
    ):

        now = time.time()

        # Edge-triggered blink counter: transitions into blink
        is_closed = ear < 0.20
        was_closed = getattr(self, "_eye_was_closed", False)
        if is_closed and not was_closed:
            self.blink_timestamps.append(now)
        self._eye_was_closed = is_closed

        while (
            self.blink_timestamps and
            now - self.blink_timestamps[0] > 60
        ):
            self.blink_timestamps.popleft()

        blink_rate = len(
            self.blink_timestamps
        )

        if blink_rate <= 22:
            base_integrity = 94.0
        elif blink_rate <= 35:
            base_integrity = 80.0 - (blink_rate - 22) * 1.5
        else:
            base_integrity = max(35.0, 60.0 - (blink_rate - 35) * 2.0)

        # Dynamic modulation based on current eye openness (EAR)
        # Normal open eye EAR is ~0.24 - 0.35, dropping below 0.20 during blink
        ear_factor = float(np.clip((ear - 0.15) / (0.30 - 0.15), 0.25, 1.0))
        score = base_integrity * (0.80 + 0.20 * ear_factor)

        return float(np.clip(
            score,
            0,
            100
        ))

    # =====================================================
    # EAR
    # =====================================================

    def _euclidean(
        self,
        p1,
        p2,
    ):

        return np.linalg.norm(
            np.array(p1) - np.array(p2)
        )

    def _eye_aspect_ratio(
        self,
        eye,
    ):

        A = self._euclidean(
            eye[1],
            eye[5]
        )

        B = self._euclidean(
            eye[2],
            eye[4]
        )

        C = self._euclidean(
            eye[0],
            eye[3]
        )

        if C < 1e-6:
            return 0.3

        return (A + B) / (2.0 * C)

    # =====================================================
    # EMPTY RESULT
    # =====================================================

    def _empty_result(self):

        return {
            "confidence_score": 0,

            "eye_contact": 0,
            "head_stability": 0,

            "posture_score": 0,
            "blink_activity": None,
            "attention": 0,
            "head_pitch": 0.0,
            "head_yaw": 0.0,
            "session_activity": "INSUFFICIENT_DATA",
        }

    def close(self) -> None:
        """Close owned MediaPipe graph resources without closing shared instances."""
        if getattr(self, "_owns_face_mesh", True) and self.face_mesh is not None:
            self.face_mesh.close()
        if getattr(self, "_owns_pose", True) and self.pose is not None:
            self.pose.close()