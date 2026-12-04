from collections import deque
import time
from typing import Any, Dict, List, Optional
from .flag_scorer import FlagScorer


class RiskEngine:
    """
    Groups raw proctoring events into reviewable incidents and delegates
    explainable scoring to the pure FlagScorer engine.
    """

    def __init__(self, cooldown_seconds: float = 3.0, config_path: Optional[str] = None) -> None:
        self.cooldown_seconds = cooldown_seconds
        self.incidents = deque(maxlen=200)
        self._last_seen = {}
        self.flag_scorer = FlagScorer(config_path)

    def process(self, event_type: str, confidence: float = 1.0, metadata=None) -> list[dict]:
        """Backward-compatible entry point for discrete events (e.g. browser events)."""
        now = time.time()
        confidence = max(0.0, min(1.0, float(confidence)))
        meta = metadata or {}

        # Forward to FlagScorer as deterministic / discrete event
        self.flag_scorer.process_frame(
            ts=now,
            signals={"deterministic_event": event_type, "metadata": meta},
            context={"is_streaming": True}
        )

        previous = self._last_seen.get(event_type)
        if previous is not None and now - previous["timestamp"] < self.cooldown_seconds:
            previous["occurrences"] += 1
            previous["duration_seconds"] = round(now - previous["first_seen"], 3)
            for incident in self.incidents:
                if incident["event"] == event_type:
                    incident["occurrences"] = previous["occurrences"]
                    incident["duration_seconds"] = previous["duration_seconds"]
                    break
            return list(self.incidents)

        self._last_seen[event_type] = {
            "timestamp": now,
            "first_seen": now,
            "occurrences": 1,
        }
        high_severity_events = {
            "PHONE_DETECTED",
            "MULTIPLE_FACES_DETECTED",
            "MULTIPLE_PEOPLE_DETECTED",
            "VOICE_DETECTED",
            "FULLSCREEN_EXITED",
            "DEVTOOLS_ATTEMPT",
            "SCREEN_CAPTURE_ATTEMPT",
        }
        severity = "HIGH" if event_type in high_severity_events else "MEDIUM"
        incident = {
            "event_id": f"{event_type}-{int(now * 1000)}",
            "event": event_type,
            "timestamp": now,
            "duration_seconds": 0.0,
            "occurrences": 1,
            "confidence": round(confidence, 3),
            "severity": severity,
            "review_status": "UNREVIEWED",
            "metadata": meta,
        }
        self.incidents.appendleft(incident)
        return list(self.incidents)

    def process_frame_signals(
        self,
        ts: float,
        signals: Dict[str, Any],
        context: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """Ingest continuous per-frame signals into FlagScorer and sync high-level incidents."""
        scoring_res = self.flag_scorer.process_frame(ts, signals, context)
        
        # Sync active model events into self.incidents for backward compatibility
        for ev in scoring_res.get("events", []):
            ev_type = ev["type"]
            # If an active model event just matured or completed, track it in incidents
            existing = next((inc for inc in self.incidents if inc["event"] == ev_type), None)
            if existing is None:
                incident = {
                    "event_id": f"{ev_type}-{int(ev['start_ts'] * 1000)}",
                    "event": ev_type,
                    "timestamp": ev["start_ts"],
                    "duration_seconds": ev["duration_s"],
                    "occurrences": 1,
                    "confidence": ev.get("mean_conf", 1.0),
                    "severity": "HIGH" if ev_type in {"PHONE_DETECTED", "MULTIPLE_PEOPLE_DETECTED", "NO_FACE_DETECTED"} else "MEDIUM",
                    "review_status": "UNREVIEWED",
                    "metadata": {"reason": ev.get("reason", "")},
                }
                self.incidents.appendleft(incident)
            else:
                existing["duration_seconds"] = ev["duration_s"]
                existing["confidence"] = ev.get("mean_conf", 1.0)
                existing["metadata"]["reason"] = ev.get("reason", "")

        return scoring_res

    def reset(self) -> None:
        """Clear all recorded incidents, cooldown timers, and flag scorer buffers."""
        self.incidents.clear()
        self._last_seen.clear()
        self.flag_scorer.reset()

    def snapshot(self) -> list[dict]:
        """Returns the list of incidents for backward compatibility."""
        return list(self.incidents)

    def flag_summary(self, ts: Optional[float] = None) -> dict:
        """Returns the explainable score, tier, and breakdown from FlagScorer."""
        return self.flag_scorer.snapshot(ts)
