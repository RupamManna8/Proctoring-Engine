from collections import deque
import math
import secrets
from typing import Optional

import cv2
import numpy as np

from .calibration_validator import CalibrationValidator, ValidationResult


class CalibrationManager:
    """Owns an isolated calibration attempt and preserves an approved baseline."""

    def __init__(self, required_frames: int = 20) -> None:
        self.required_frames = required_frames
        self.validator = CalibrationValidator()
        self.frames: deque[np.ndarray] = deque(maxlen=required_frames * 2)
        self.approved_baseline: Optional[np.ndarray] = None
        self.status = "NOT_STARTED"
        self.last_result = ValidationResult(False, "NOT_STARTED", "Calibration has not started.")
        self.target_sequence: list[str] = []
        self.target_index = 0
        self.target_frames = 0
        self.total_accepted_frames = 0
        self.verification_mode = False
        self._last_frame: Optional[np.ndarray] = None
        self._duplicate_frames = 0

    _TARGETS = {
        "center": {"x": 0.50, "y": 0.00, "label": "center"},
    }

    def start(self) -> None:
        self.frames.clear()
        self.status = "POSITION_CHECK"
        self.last_result = ValidationResult(False, "POSITION_CHECK", "Position face and eyes inside the center square.")
        self.target_index = 0
        self.target_frames = 0
        self.total_accepted_frames = 0
        self.verification_mode = False
        self._last_frame = None
        self._duplicate_frames = 0
        self.target_sequence = ["center"]

    def reset(self) -> None:
        """Reset all calibration frames, target progression, and approved baseline data."""
        self.approved_baseline = None
        self.start()
        self.status = "NOT_STARTED"
        self.last_result = ValidationResult(False, "NOT_STARTED", "Calibration has not started.")

    def add_frame(self, frame, face_boxes, feature, eye_points=None) -> dict:
        if self.status == "CALIBRATION_APPROVED":
            return self.snapshot()

        result = self.validator.validate(frame, face_boxes, feature, eye_points=eye_points)
        self.last_result = result
        if not result.accepted:
            # User moved face/eyes out of the guide box: restart calibration from 0
            if self.total_accepted_frames > 0 or len(self.frames) > 0:
                self.frames.clear()
                self.total_accepted_frames = 0
                self.target_frames = 0
            self.status = "POSITION_CHECK"
            return self.snapshot()

        if self._is_duplicate_frame(frame):
            if self.total_accepted_frames > 0 or len(self.frames) > 0:
                self.frames.clear()
                self.total_accepted_frames = 0
                self.target_frames = 0
            self.status = "REPOSITION"
            self.last_result = ValidationResult(
                False, "REPEATED_FRAME", "Camera frames are repeating. Keep the camera live."
            )
            return self.snapshot()

        if not self._matches_target("center", feature):
            # User looked away or outside the center box: restart calibration from 0
            if self.total_accepted_frames > 0 or len(self.frames) > 0:
                self.frames.clear()
                self.total_accepted_frames = 0
                self.target_frames = 0
            self.status = "POSITION_CHECK"
            self.last_result = ValidationResult(
                False, "TARGET_MISMATCH", "Looked outside guide box. Keep looking straight at center target."
            )
            return self.snapshot()

        self.status = "COLLECTING_FRAMES"
        self.target_frames += 1
        self.total_accepted_frames += 1
        self.frames.append(np.asarray(feature, dtype=np.float32))

        if self.total_accepted_frames >= self.required_frames:
            candidate = np.asarray(self.frames, dtype=np.float32)
            if len(candidate) < 3:
                self.status = "REPOSITION"
                self.last_result = ValidationResult(
                    False, "INSUFFICIENT_CENTER_FRAMES", "Hold your face steady inside the square."
                )
                return self.snapshot()
            median = np.median(candidate, axis=0)
            mad = np.median(np.abs(candidate - median), axis=0)
            scale = np.maximum(mad, np.array([0.02, 0.02, 2.0, 2.0], dtype=np.float32))
            inliers = np.all(np.abs(candidate - median) <= 3.5 * scale, axis=1)
            minimum_inliers = max(3, math.ceil(len(candidate) * 0.5))
            if int(np.count_nonzero(inliers)) < minimum_inliers:
                self.status = "REPOSITION"
                self.last_result = ValidationResult(
                    False, "UNSTABLE_POSITION", "Hold a steady, forward-facing position."
                )
                return self.snapshot()
            self.approved_baseline = np.median(candidate[inliers], axis=0)
            quality = float(np.mean(inliers) * 100)
            self.status = "CALIBRATION_APPROVED"
            self.last_result = ValidationResult(True, "APPROVED", "Calibration approved.")
            return self.snapshot(quality=quality)
        return self.snapshot()

    def _matches_target(self, target: str, feature: np.ndarray) -> bool:
        iris_x = float(feature[0])
        pitch = float(feature[2])
        yaw = float(feature[3])
        # Candidate must look directly towards the center target dot (not turned or glancing away)
        iris_ok = (0.28 <= iris_x <= 0.72)
        bp = self.validator.baseline.get("pitch", 0.0)
        by = self.validator.baseline.get("yaw", 0.0)
        pitch_d = min(abs(pitch - bp), abs(pitch))
        yaw_d = min(abs(yaw - by), abs(yaw))
        pose_ok = yaw_d <= 14.0 and pitch_d <= 14.0
        return iris_ok and pose_ok

    def _is_duplicate_frame(self, frame) -> bool:
        gray = cv2.resize(frame, (32, 18), interpolation=cv2.INTER_AREA)
        gray = cv2.cvtColor(gray, cv2.COLOR_BGR2GRAY)
        if self._last_frame is None:
            self._last_frame = gray
            return False
        difference = float(np.mean(cv2.absdiff(gray, self._last_frame)))
        self._last_frame = gray
        self._duplicate_frames = self._duplicate_frames + 1 if difference < 0.05 else 0
        return self._duplicate_frames >= 15

    def snapshot(self, quality: Optional[float] = None) -> dict:
        target = self.target_sequence[self.target_index] if self.target_index < len(self.target_sequence) else None
        target_data = self._TARGETS.get(target) if target else None
        return {
            "status": self.status,
            "code": self.last_result.code,
            "message": self.last_result.message,
            "valid_frames": min(self.required_frames, self.total_accepted_frames),
            "required_frames": self.required_frames,
            "quality": round(quality if quality is not None else 0.0, 2),
            "baseline": self.approved_baseline.tolist() if self.approved_baseline is not None else None,
            "target": target,
            "target_position": (
                {"x": target_data["x"], "y": target_data["y"]} if target_data else None
            ),
            "target_index": self.target_index,
            "target_count": len(self.target_sequence),
            "verification": self.verification_mode,
            "guide_aligned": self.last_result.code == "ACCEPTED" or self.status in {"COLLECTING_FRAMES", "VERIFYING", "CALIBRATION_APPROVED"},
            "guide_box": self.validator.guide_box,
        }
