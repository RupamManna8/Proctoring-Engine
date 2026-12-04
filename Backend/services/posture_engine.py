from collections import deque
import math
import time

import cv2
import mediapipe as mp
import numpy as np


class PostureEngine:
    """Lightweight upper-body observations; it does not classify behavior."""

    def __init__(self, interval_seconds: float = 0.5, pose=None) -> None:
        self._owns_pose = pose is None
        self.pose = pose if pose is not None else mp.solutions.pose.Pose(
            static_image_mode=False,
            model_complexity=0,
            smooth_landmarks=True,
            enable_segmentation=False,
            min_detection_confidence=0.5,
            min_tracking_confidence=0.5,
        )
        self.interval_seconds = interval_seconds
        self.last_run = 0.0
        self.history = deque(maxlen=30)
        self.latest = self._empty()

    def analyze(self, frame: np.ndarray) -> dict:
        now = time.monotonic()
        if now - self.last_run < self.interval_seconds:
            return self.latest
        self.last_run = now
        result = self.pose.process(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
        landmarks = result.pose_landmarks.landmark if result.pose_landmarks else None
        if landmarks is None:
            self.latest = self._empty()
            return self.latest

        ids = mp.solutions.pose.PoseLandmark
        required = [ids.LEFT_SHOULDER, ids.RIGHT_SHOULDER, ids.LEFT_HIP, ids.RIGHT_HIP]
        if any(landmarks[index].visibility < 0.5 for index in required):
            self.latest = self._empty()
            return self.latest

        left_shoulder, right_shoulder = landmarks[ids.LEFT_SHOULDER], landmarks[ids.RIGHT_SHOULDER]
        left_hip, right_hip = landmarks[ids.LEFT_HIP], landmarks[ids.RIGHT_HIP]
        shoulder_angle = math.degrees(math.atan2(
            right_shoulder.y - left_shoulder.y,
            right_shoulder.x - left_shoulder.x,
        ))
        shoulder_mid = np.array([(left_shoulder.x + right_shoulder.x) / 2, (left_shoulder.y + right_shoulder.y) / 2])
        hip_mid = np.array([(left_hip.x + right_hip.x) / 2, (left_hip.y + right_hip.y) / 2])
        torso_angle = math.degrees(math.atan2(hip_mid[0] - shoulder_mid[0], hip_mid[1] - shoulder_mid[1]))
        point = np.array([shoulder_mid[0], shoulder_mid[1], torso_angle])
        self.history.append(point)
        stability = float(np.clip(100 - np.mean(np.std(np.asarray(self.history), axis=0)) * 100, 0, 100))
        self.latest = {
            "status": "GOOD",
            "shoulder_alignment": round(float(np.clip(100 - abs(shoulder_angle) * 2, 0, 100)), 2),
            "shoulder_angle": round(shoulder_angle, 2),
            "torso_inclination": round(torso_angle, 2),
            "posture_stability": round(stability, 2),
            "upper_body_visibility": round(float(np.mean([landmarks[i].visibility for i in required]) * 100), 2),
        }
        return self.latest

    def close(self) -> None:
        if getattr(self, "_owns_pose", True) and self.pose is not None:
            self.pose.close()

    @staticmethod
    def _empty() -> dict:
        return {
            "status": "INSUFFICIENT_DATA",
            "shoulder_alignment": None,
            "shoulder_angle": None,
            "torso_inclination": None,
            "posture_stability": None,
            "upper_body_visibility": None,
        }
