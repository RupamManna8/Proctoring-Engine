"""
flag_scorer.py
--------------
Pure, deterministic, explainable flag scoring engine for AI proctoring.

Design Principles:
1. Time-based (timestamps in seconds, robust to variable FPS or dropped frames).
2. Pure & Deterministic (no sockets, no wall-clock dependencies, 100% replayable).
3. Sliding windows with hysteresis (prevents flicker and single-frame false alarms).
4. Context-aware (relaxes pitch-down and gaze-down during written descriptive questions).
5. Comprehensive explainability (score, tier, per-type point breakdown, and event audit trail).
"""

from collections import deque
import json
from pathlib import Path
import threading
from typing import Any, Dict, List, Optional, Tuple


class FlagScorer:
    """Deterministic, time-based incident detection and flag scoring."""

    def __init__(self, config_path: Optional[str] = None):
        self._lock = threading.Lock()
        self.config = self._load_config(config_path)

        # Active event tracking and history
        # Buffer of timestamped samples: deque of (ts, is_active, conf)
        self._signal_buffers: Dict[str, deque] = {
            "GAZE_AWAY": deque(maxlen=200),
            "HEAD_TURNED": deque(maxlen=200),
            "NO_FACE_DETECTED": deque(maxlen=200),
            "MULTIPLE_PEOPLE_DETECTED": deque(maxlen=200),
            "POSTURE_ANOMALY": deque(maxlen=200),
            "VOICE_DETECTED": deque(maxlen=200),
            "BACKGROUND_NOISE": deque(maxlen=200),
        }
        # Populate any additional detection windows from config
        for etype in self.config.get("detection_windows", {}):
            if etype not in self._signal_buffers:
                self._signal_buffers[etype] = deque(maxlen=200)
        # Phone detections: deque of (ts, conf)
        self._phone_buffer: deque = deque(maxlen=20)

        # State machines for ongoing model events: { type: event_dict }
        self._active_events: Dict[str, Dict[str, Any]] = {}
        self._completed_events: List[Dict[str, Any]] = []

        # Deterministic browser events tracking: { event_type: last_ts }
        self._last_deterministic_ts: Dict[str, float] = {}

    def _load_config(self, config_path: Optional[str] = None) -> dict:
        if config_path and Path(config_path).is_file():
            path = Path(config_path)
        else:
            base_dir = Path(__file__).resolve().parents[1]
            path = base_dir / "config" / "flag_scoring.json"
        
        if not path.is_file():
            raise FileNotFoundError(f"Flag scoring configuration not found at {path}")

        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)

    def reset(self) -> None:
        """Reset all temporal buffers and event history."""
        with self._lock:
            for b in self._signal_buffers.values():
                b.clear()
            self._phone_buffer.clear()
            self._active_events.clear()
            self._completed_events.clear()
            self._last_deterministic_ts.clear()

    def process_frame(
        self,
        ts: float,
        signals: Dict[str, Any],
        context: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """
        Ingest a single frame's signals and return the updated explainable score.
        
        Parameters:
        - ts: float, frame timestamp in seconds (e.g. from time.time() or monotonic)
        - signals: dict of raw per-frame observations:
            - face_count (int)
            - phone_conf (float, 0.0 - 1.0)
            - head_pitch (float, delta from baseline in degrees)
            - head_yaw (float, delta from baseline in degrees)
            - iris_x (float, delta or normalized)
            - iris_y (float, delta or normalized)
            - eye_contact (float, 0 - 100)
            - attention (float, 0.0 - 1.0)
            - posture_anomaly (bool)
            - deterministic_event (str, optional)
            - evidence_ref (str, optional)
        - context: dict of runtime metadata:
            - question_type ("descriptive" | "multiple_choice")
            - is_streaming (bool)
            - is_calibrating (bool)
        """
        with self._lock:
            context = context or {}

            # Preserve the zero-stale-flags guarantee: ignore preview and calibration
            if not context.get("is_streaming", True) or context.get("is_calibrating", False):
                return self.snapshot(ts)

            # 1. Process deterministic browser event if provided
            det_event = signals.get("deterministic_event")
            if det_event:
                self._record_deterministic_event(ts, det_event, signals.get("metadata", {}))

            # 2. Evaluate context-aware feature thresholds
            is_written = context.get("question_type") == "descriptive" or context.get("is_written", False)
            thresh = (
                self.config["feature_thresholds"]["written_question_context"]
                if is_written
                else self.config["feature_thresholds"]["default"]
            )

            # Signal extraction with safe fallbacks
            face_count = signals.get("face_count", 1)
            phone_conf = float(signals.get("phone_conf", 0.0))
            head_pitch = float(signals.get("head_pitch", 0.0))
            head_yaw = float(signals.get("head_yaw", 0.0))
            attention = float(signals.get("attention", 1.0))
            eye_contact = float(signals.get("eye_contact", 100.0))
            posture_anomaly = bool(signals.get("posture_anomaly", False))

            # Boolean per-frame predicates
            no_face_active = (face_count == 0)
            multi_face_active = (face_count > 1)

            # Head turned: lateral yaw deviation
            head_turned_active = abs(head_yaw) > thresh["yaw_max"]
            head_turned_conf = min(1.0, max(0.5, abs(head_yaw) / (thresh["yaw_max"] * 1.5)))

            # Gaze away: attention / eye contact / pitch
            # When candidate is answering a written question, looking down is normal typing behavior.
            pitch_down_exceeded = head_pitch < -thresh["pitch_down_max"]
            pitch_up_exceeded = head_pitch > thresh["pitch_up_max"]

            if is_written and thresh.get("suppress_gaze_away_down", False):
                # Suppress pitch down; only flag looking up or severe lateral glances
                pitch_exceeded = pitch_up_exceeded
                gaze_off_screen = (attention < thresh["attention_min"] and head_pitch >= -thresh["pitch_down_max"])
            else:
                pitch_exceeded = pitch_down_exceeded or pitch_up_exceeded
                gaze_off_screen = (attention < thresh["attention_min"]) or (eye_contact < thresh["eye_contact_min"])

            gaze_away_active = gaze_off_screen or pitch_exceeded
            gaze_conf = round(float(np_clip(1.0 - attention, 0.5, 1.0)), 3)

            # 3. Buffer updates and temporal hysteresis evaluation
            self._update_temporal_event(
                "NO_FACE_DETECTED", ts, no_face_active, 1.0, signals.get("evidence_ref")
            )
            self._update_temporal_event(
                "MULTIPLE_PEOPLE_DETECTED", ts, multi_face_active, 0.95, signals.get("evidence_ref")
            )
            self._update_temporal_event(
                "HEAD_TURNED", ts, head_turned_active, head_turned_conf, signals.get("evidence_ref")
            )
            self._update_temporal_event(
                "GAZE_AWAY", ts, gaze_away_active, gaze_conf, signals.get("evidence_ref")
            )
            self._update_temporal_event(
                "POSTURE_ANOMALY", ts, posture_anomaly, 0.8, signals.get("evidence_ref")
            )

            # Voice & Background Noise detection
            voice_active = bool(signals.get("voice_detected", False))
            voice_conf = float(signals.get("voice_conf", 0.85))
            noise_active = bool(signals.get("noise_detected", False))
            noise_conf = float(signals.get("noise_conf", 0.75))
            self._update_temporal_event(
                "VOICE_DETECTED", ts, voice_active, voice_conf, signals.get("evidence_ref")
            )
            self._update_temporal_event(
                "BACKGROUND_NOISE", ts, noise_active, noise_conf, signals.get("evidence_ref")
            )

            # Phone detection: k-of-m sliding window
            self._update_phone_detection(ts, phone_conf, signals.get("evidence_ref"))

            # 4. Prune old completed events beyond 10 minutes to maintain bounded memory
            self._prune_history(ts)

            return self.snapshot(ts)

    def _record_deterministic_event(self, ts: float, event_type: str, metadata: dict) -> None:
        """Record reliable browser lockdown events with cooldown."""
        det_cfg = self.config["deterministic_events"]
        cooldown = det_cfg.get("cooldown_s", 2.0)
        allowed = set(det_cfg.get("types", []))

        if event_type not in allowed:
            return

        last_ts = self._last_deterministic_ts.get(event_type, 0.0)
        if ts - last_ts < cooldown:
            return

        self._last_deterministic_ts[event_type] = ts

        reason_templates = {
            "FULLSCREEN_EXITED": "Candidate exited full-screen lockdown mode",
            "DEVTOOLS_ATTEMPT": "Browser developer tools or inspect element attempt",
            "RESTRICTED_KEY_ATTEMPT": f"Restricted keyboard shortcut used ({metadata.get('key', 'combo')})",
            "SCREEN_CAPTURE_ATTEMPT": "PrintScreen or screenshot attempt detected",
            "TAB_SWITCHED": "Browser tab switched away from exam",
            "WINDOW_BLURRED": "Browser window lost focus / external application opened",
            "COPY_ATTEMPT": "Clipboard copy shortcut attempted",
            "PASTE_ATTEMPT": "Clipboard paste attempt into exam",
            "CONTEXT_MENU_ATTEMPT": "Right-click context menu attempt",
        }

        reason = reason_templates.get(event_type, f"Browser integrity violation: {event_type}")

        event = {
            "type": event_type,
            "category": "DETERMINISTIC",
            "start_ts": round(ts, 3),
            "end_ts": round(ts, 3),
            "duration_s": 0.0,
            "peak_conf": 1.0,
            "mean_conf": 1.0,
            "evidence": metadata.get("snapshot", ""),
            "reason": reason,
            "active": False,
        }
        self._completed_events.append(event)

    def _update_temporal_event(
        self,
        event_type: str,
        ts: float,
        is_active: bool,
        conf: float,
        evidence_ref: Optional[str] = None,
    ) -> None:
        """Sliding window temporal filter with hysteresis."""
        if event_type not in self.config["detection_windows"]:
            return
        buf = self._signal_buffers.setdefault(event_type, deque(maxlen=200))
        buf.append((ts, is_active, conf))

        cfg = self.config["detection_windows"][event_type]
        window_s = cfg["window_s"]
        min_duration_s = cfg["min_duration_s"]
        start_ratio = cfg["start_ratio"]
        end_ratio = cfg["end_ratio"]

        # Extract frames within the rolling window
        window_frames = [f for f in buf if (ts - f[0]) <= window_s]
        if not window_frames:
            return

        active_count = sum(1 for f in window_frames if f[1])
        ratio = active_count / float(len(window_frames))

        is_ongoing = event_type in self._active_events

        if not is_ongoing:
            # Check if event should START:
            # Duration of consecutive window frames >= min_duration_s AND ratio >= start_ratio
            earliest_in_window = window_frames[0][0]
            span_s = ts - earliest_in_window
            if span_s >= (min_duration_s * 0.85) and ratio >= start_ratio:
                peak_c = max(f[2] for f in window_frames if f[1])
                mean_c = sum(f[2] for f in window_frames if f[1]) / float(active_count)
                self._active_events[event_type] = {
                    "type": event_type,
                    "category": "MODEL",
                    "start_ts": round(earliest_in_window, 3),
                    "end_ts": round(ts, 3),
                    "duration_s": round(span_s, 2),
                    "peak_conf": round(float(peak_c), 3),
                    "mean_conf": round(float(mean_c), 3),
                    "evidence": evidence_ref or "",
                    "active": True,
                }
        else:
            # Event is ALREADY ONGOING: check if it should CONTINUE or END via hysteresis
            event = self._active_events[event_type]
            if ratio >= end_ratio:
                # Maintain active event
                event["end_ts"] = round(ts, 3)
                event["duration_s"] = round(ts - event["start_ts"], 2)
                active_conf_list = [f[2] for f in window_frames if f[1]]
                if active_conf_list:
                    event["peak_conf"] = round(float(max(event["peak_conf"], max(active_conf_list))), 3)
                    event["mean_conf"] = round(float((event["mean_conf"] + sum(active_conf_list) / len(active_conf_list)) / 2), 3)
            else:
                # Event ENDS: ratio dropped below hysteresis cutoff
                event["active"] = False
                template = cfg.get("reason", "{type} detected for {duration_s}s")
                event["reason"] = template.format(
                    type=event_type,
                    duration_s=event["duration_s"],
                    peak_conf=event["peak_conf"]
                )
                self._completed_events.append(event)
                del self._active_events[event_type]

    def _update_phone_detection(
        self,
        ts: float,
        phone_conf: float,
        evidence_ref: Optional[str] = None
    ) -> None:
        """2-of-3 window filter for YOLO phone detections."""
        cfg = self.config["detection_windows"]["PHONE_DETECTED"]
        k = cfg.get("history_k", 3)
        m = cfg.get("min_detections_m", 2)
        conf_thresh = cfg.get("conf_threshold", 0.50)

        self._phone_buffer.append((ts, phone_conf))
        recent = list(self._phone_buffer)[-k:]
        hits = [item for item in recent if item[1] >= conf_thresh]

        is_ongoing = "PHONE_DETECTED" in self._active_events

        if len(hits) >= m:
            peak_c = max(item[1] for item in hits)
            mean_c = sum(item[1] for item in hits) / len(hits)
            earliest_ts = hits[0][0]

            if not is_ongoing:
                self._active_events["PHONE_DETECTED"] = {
                    "type": "PHONE_DETECTED",
                    "category": "MODEL",
                    "start_ts": round(earliest_ts, 3),
                    "end_ts": round(ts, 3),
                    "duration_s": round(max(0.25, ts - earliest_ts), 2),
                    "peak_conf": round(float(peak_c), 3),
                    "mean_conf": round(float(mean_c), 3),
                    "evidence": evidence_ref or "",
                    "active": True,
                }
            else:
                ev = self._active_events["PHONE_DETECTED"]
                ev["end_ts"] = round(ts, 3)
                ev["duration_s"] = round(ts - ev["start_ts"], 2)
                ev["peak_conf"] = round(float(max(ev["peak_conf"], peak_c)), 3)
                ev["mean_conf"] = round(float((ev["mean_conf"] + mean_c) / 2), 3)
        else:
            if is_ongoing:
                ev = self._active_events["PHONE_DETECTED"]
                ev["active"] = False
                template = cfg.get("reason", "Phone detected ({duration_s}s)")
                ev["reason"] = template.format(
                    duration_s=ev["duration_s"],
                    peak_conf=ev["peak_conf"]
                )
                self._completed_events.append(ev)
                del self._active_events["PHONE_DETECTED"]

    def _prune_history(self, current_ts: float, max_age_s: float = 600.0) -> None:
        """Prune events older than max_age_s to guarantee bounded memory consumption."""
        self._completed_events = [
            e for e in self._completed_events if (current_ts - e.get("end_ts", current_ts)) <= max_age_s
        ]

    def snapshot(self, current_ts: Optional[float] = None) -> Dict[str, Any]:
        """Compute the explainable score and detailed breakdown."""
        # Collate all events: completed + snapshot of currently active
        all_events: List[Dict[str, Any]] = []

        for e in self._completed_events:
            all_events.append(dict(e))

        for ev_type, e in self._active_events.items():
            ev_copy = dict(e)
            if current_ts is not None:
                ev_copy["end_ts"] = round(current_ts, 3)
                ev_copy["duration_s"] = round(max(0.1, current_ts - e["start_ts"]), 2)
            cfg = self.config["detection_windows"].get(ev_type, {})
            template = cfg.get("reason", "{type} in progress ({duration_s}s)")
            ev_copy["reason"] = template.format(
                type=ev_type,
                duration_s=ev_copy["duration_s"],
                peak_conf=ev_copy.get("peak_conf", 1.0)
            ) + " [IN PROGRESS]"
            all_events.append(ev_copy)

        weights = self.config["weights"]
        caps = self.config["per_type_caps"]
        dur_cfg = self.config["duration_scaling"]
        overall_cap = float(self.config.get("overall_cap", 100.0))

        # Accumulate points per event type
        type_points: Dict[str, float] = {}
        type_counts: Dict[str, int] = {}
        type_details: Dict[str, List[Dict[str, Any]]] = {}

        for ev in all_events:
            ev_type = ev["type"]
            weight = float(weights.get(ev_type, 10.0))
            conf = float(ev.get("mean_conf", 1.0))
            duration_s = float(ev.get("duration_s", 0.0))

            # Duration scaling with saturation cap
            scaling = dur_cfg.get(ev_type, dur_cfg.get("DEFAULT", {"saturation_s": 10.0, "max_multiplier": 1.2}))
            sat_s = float(scaling.get("saturation_s", 10.0))
            max_mult = float(scaling.get("max_multiplier", 1.3))

            dur_factor = min(max_mult, 1.0 + (duration_s / sat_s))
            raw_event_score = weight * conf * dur_factor

            type_points[ev_type] = type_points.get(ev_type, 0.0) + raw_event_score
            type_counts[ev_type] = type_counts.get(ev_type, 0) + 1
            if ev_type not in type_details:
                type_details[ev_type] = []
            type_details[ev_type].append(ev)

        # Apply per-type caps
        breakdown: Dict[str, Dict[str, Any]] = {}
        total_score = 0.0

        for ev_type, unrounded_pts in type_points.items():
            cap = float(caps.get(ev_type, 40.0))
            capped_pts = min(cap, unrounded_pts)
            total_score += capped_pts
            breakdown[ev_type] = {
                "raw_points": round(unrounded_pts, 2),
                "capped_points": round(capped_pts, 2),
                "cap": cap,
                "event_count": type_counts.get(ev_type, 0),
            }

        # Final score clamped 0 - 100
        final_score = round(min(overall_cap, max(0.0, total_score)), 1)

        # Determine Tier
        tier = "clean"
        tier_label = self.config["tiers"]["clean"]["label"]
        for t_name, t_cfg in self.config["tiers"].items():
            if t_cfg["min"] <= final_score <= t_cfg["max"]:
                tier = t_name
                tier_label = t_cfg["label"]
                break

        return {
            "score": final_score,
            "tier": tier,
            "tier_label": tier_label,
            "points_breakdown": breakdown,
            "events": all_events,
            "active_events_count": len(self._active_events),
            "completed_events_count": len(self._completed_events),
        }


def np_clip(v: float, low: float, high: float) -> float:
    return max(low, min(high, v))
