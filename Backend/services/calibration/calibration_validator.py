import json
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Optional, Sequence

import cv2
import numpy as np


@dataclass(frozen=True)
class ValidationResult:
    accepted: bool
    code: str
    message: str


GUIDE_BOX = {
    "x_min": 0.18,
    "x_max": 0.82,
    "y_min": 0.10,
    "y_max": 0.90,
}


class CalibrationValidator:
    """Reject frames that cannot provide a trustworthy gaze baseline."""

    def __init__(self, min_face_area: int = 600, guide_box: Optional[dict] = None) -> None:
        self.min_face_area = min_face_area
        self.guide_box = dict(GUIDE_BOX)
        
        # Calibrated gaze thresholds for live proctoring (relative to baseline)
        self.baseline = {
            "pitch": 0.0,
            "yaw": 0.0,
            "iris_x": 0.50,
            "iris_y": 0.40,
        }
        self.yaw_threshold = 8.0
        self.pitch_threshold = 7.0
        self.iris_x_min = 0.35
        self.iris_x_max = 0.65
        self.iris_y_min = 0.25
        self.iris_y_max = 0.75
        
        self._load_config_if_available()

    def _load_config_if_available(self) -> None:
        # Search workspace root and Backend dir for calibrated thresholds
        root_dir = Path(__file__).resolve().parents[3]
        cfg_path = root_dir / "guide_thresholds.json"
        if not cfg_path.exists():
            cfg_path = Path(__file__).resolve().parents[2] / "guide_thresholds.json"

        if cfg_path.exists():
            try:
                with open(cfg_path, "r", encoding="utf-8") as f:
                    cfg = json.load(f)
                    if "baseline" in cfg:
                        self.baseline.update(cfg["baseline"])
                    if "yaw_threshold" in cfg:
                        self.yaw_threshold = float(cfg["yaw_threshold"])
                    if "pitch_threshold" in cfg:
                        self.pitch_threshold = float(cfg["pitch_threshold"])
                    if "iris_x_min" in cfg:
                        self.iris_x_min = float(cfg["iris_x_min"])
                    if "iris_x_max" in cfg:
                        self.iris_x_max = float(cfg["iris_x_max"])
                    if "iris_y_min" in cfg:
                        self.iris_y_min = float(cfg["iris_y_min"])
                    if "iris_y_max" in cfg:
                        self.iris_y_max = float(cfg["iris_y_max"])
            except Exception:
                pass

    def validate(
        self,
        frame: Optional[np.ndarray],
        face_boxes: Sequence[tuple],
        feature: Optional[np.ndarray],
        eye_points: Optional[Sequence[tuple]] = None,
    ) -> ValidationResult:
        if frame is None or frame.size == 0:
            return ValidationResult(False, "INVALID_FRAME", "The camera frame is invalid.")
        if len(face_boxes) == 0:
            return ValidationResult(False, "FACE_NOT_DETECTED", "Position your face inside the center guide square.")
        if len(face_boxes) > 1:
            return ValidationResult(False, "MULTIPLE_FACES", "Only one face may be inside the camera view.")

        h, w = frame.shape[:2]
        x1, y1, x2, y2 = face_boxes[0]

        # 1. Face center alignment inside the center square zone
        cx = (x1 + x2) / (2.0 * w)
        cy = (y1 + y2) / (2.0 * h)
        if not (self.guide_box["x_min"] <= cx <= self.guide_box["x_max"] and
                self.guide_box["y_min"] <= cy <= self.guide_box["y_max"]):
            return ValidationResult(False, "FACE_OUTSIDE_GUIDE", "Center your face inside the guide square.")

        # Face must not be cut off by camera frame edges
        if x1 < 0.02 * w or x2 > 0.98 * w or y1 < 0.02 * h or y2 > 0.98 * h:
            return ValidationResult(False, "FACE_OUTSIDE_GUIDE", "Fit your entire face inside the guide square.")

        # 2. Both eyes alignment inside the center square
        if eye_points and len(eye_points) >= 2:
            for eye in eye_points[:2]:
                ex, ey = float(eye[0]), float(eye[1])
                if not (self.guide_box["x_min"] - 0.06 <= ex <= self.guide_box["x_max"] + 0.06 and
                        self.guide_box["y_min"] - 0.06 <= ey <= self.guide_box["y_max"] + 0.06):
                    return ValidationResult(False, "EYES_OUTSIDE_GUIDE", "Position both eyes inside the center guide square.")
        else:
            est_eye_y = (y1 + 0.35 * (y2 - y1)) / float(h)
            est_left_eye_x = (x1 + 0.30 * (x2 - x1)) / float(w)
            est_right_eye_x = (x1 + 0.70 * (x2 - x1)) / float(w)
            if not (self.guide_box["y_min"] - 0.06 <= est_eye_y <= self.guide_box["y_max"] + 0.06 and
                    self.guide_box["x_min"] - 0.06 <= est_left_eye_x <= self.guide_box["x_max"] + 0.06 and
                    self.guide_box["x_min"] - 0.06 <= est_right_eye_x <= self.guide_box["x_max"] + 0.06):
                return ValidationResult(False, "EYES_OUTSIDE_GUIDE", "Position both eyes inside the center guide square.")

        # 3. Eye landmark and Iris bounds check
        if feature is None or len(feature) < 4 or not np.isfinite(feature).all():
            return ValidationResult(False, "EYES_NOT_VISIBLE", "Keep both eyes visible and face the screen.")

        iris_x = float(feature[0])
        pitch = float(feature[2])
        yaw = float(feature[3])

        # Gross occlusion or eye completely closed
        if iris_x < 0.05 or iris_x > 0.95:
            return ValidationResult(False, "EYES_NOT_VISIBLE", "Look straight at the screen.")

        # Severe head rotation away from screen during calibration
        if abs(yaw) > 30.0:
            return ValidationResult(False, "LOOKING_OUTSIDE_GUIDE", "Keep head straight. Do not turn away.")
        if abs(pitch) > 28.0:
            return ValidationResult(False, "LOOKING_OUTSIDE_GUIDE", "Keep head level. Do not look up or down.")

        # 4. Face area bounds
        area = max(0, x2 - x1) * max(0, y2 - y1)
        frame_area = w * h
        if area < self.min_face_area and area < frame_area * 0.5:
            return ValidationResult(False, "FACE_TOO_FAR", "Move closer to the camera.")
        if area > frame_area * 0.85:
            return ValidationResult(False, "FACE_TOO_CLOSE", "Move back slightly from the camera.")

        # 5. Lighting check
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        face_crop = gray[max(0, y1):min(gray.shape[0], y2), max(0, x1):min(gray.shape[1], x2)]
        brightness = float(np.mean(face_crop)) if face_crop.size > 0 else float(np.mean(gray))
        if brightness < 8:
            return ValidationResult(False, "POOR_LIGHTING", "Increase the lighting on your face.")

        return ValidationResult(True, "ACCEPTED", "Face and eyes aligned.")

    def check_guide_alignment(
        self,
        frame: Optional[np.ndarray],
        face_boxes: Sequence[tuple],
        eye_points: Optional[Sequence[tuple]] = None,
        feature: Optional[np.ndarray] = None,
    ) -> dict:
        """Standby/preview alignment check for real-time UI feedback."""
        if frame is None or frame.size == 0 or len(face_boxes) == 0:
            return {
                "aligned": False,
                "face_inside": False,
                "eyes_inside": False,
                "gaze_inside": False,
                "code": "FACE_NOT_DETECTED",
                "message": "Position your face inside the center guide square.",
                "guide_box": self.guide_box,
            }
        if len(face_boxes) > 1:
            return {
                "aligned": False,
                "face_inside": False,
                "eyes_inside": False,
                "gaze_inside": False,
                "code": "MULTIPLE_FACES",
                "message": "Only one face may be inside the camera view.",
                "guide_box": self.guide_box,
            }

        h, w = frame.shape[:2]
        x1, y1, x2, y2 = face_boxes[0]
        cx = (x1 + x2) / (2.0 * w)
        cy = (y1 + y2) / (2.0 * h)
        face_inside = (self.guide_box["x_min"] <= cx <= self.guide_box["x_max"] and
                       self.guide_box["y_min"] <= cy <= self.guide_box["y_max"])

        eyes_inside = True
        if eye_points and len(eye_points) >= 2:
            for eye in eye_points[:2]:
                ex, ey = float(eye[0]), float(eye[1])
                if not (self.guide_box["x_min"] - 0.06 <= ex <= self.guide_box["x_max"] + 0.06 and
                        self.guide_box["y_min"] - 0.06 <= ey <= self.guide_box["y_max"] + 0.06):
                    eyes_inside = False
                    break
        else:
            est_eye_y = (y1 + 0.35 * (y2 - y1)) / float(h)
            est_left_eye_x = (x1 + 0.30 * (x2 - x1)) / float(w)
            est_right_eye_x = (x1 + 0.70 * (x2 - x1)) / float(w)
            eyes_inside = (self.guide_box["y_min"] - 0.06 <= est_eye_y <= self.guide_box["y_max"] + 0.06 and
                           self.guide_box["x_min"] - 0.06 <= est_left_eye_x <= self.guide_box["x_max"] + 0.06 and
                           self.guide_box["x_min"] - 0.06 <= est_right_eye_x <= self.guide_box["x_max"] + 0.06)

        # Check that user is generally facing the camera (not looking at the floor or turned away)
        gaze_inside = True
        gaze_msg = None
        if feature is not None and len(feature) >= 4 and np.isfinite(feature).all():
            iris_x = float(feature[0])
            pitch = float(feature[2])
            yaw = float(feature[3])

            if iris_x < 0.15 or iris_x > 0.85:
                gaze_inside = False
                gaze_msg = "Look towards the center dot on screen."
            elif abs(yaw) > 28.0:
                gaze_inside = False
                gaze_msg = "Turn your face back to center."
            elif abs(pitch) > 25.0:
                gaze_inside = False
                gaze_msg = "Level your head with the screen."

        aligned = face_inside and eyes_inside and gaze_inside

        if not face_inside:
            code = "FACE_OUTSIDE_GUIDE"
            message = "Center your face inside the guide square."
        elif not eyes_inside:
            code = "EYES_OUTSIDE_GUIDE"
            message = "Keep both eyes inside the center guide square."
        elif not gaze_inside:
            code = "LOOKING_OUTSIDE_GUIDE"
            message = gaze_msg or "Look forward at the center guide square."
        else:
            code = "ALIGNED"
            message = "Face and eyes aligned."

        return {
            "aligned": aligned,
            "face_inside": face_inside,
            "eyes_inside": eyes_inside,
            "gaze_inside": gaze_inside,
            "code": code,
            "message": message,
            "guide_box": self.guide_box,
        }
