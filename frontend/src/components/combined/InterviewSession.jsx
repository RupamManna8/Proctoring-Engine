import React from 'react';
import { VideoViewport } from '../proctoring/VideoViewport';
import { Mic, Video } from 'lucide-react';

export function InterviewSession({
  videoRef,
  overlayCanvasRef,
  cameraActive,
  isRecording,
  durationSec
}) {
  const formatTimer = (secs) => {
    const m = String(Math.floor(secs / 60)).padStart(2, '0');
    const s = String(secs % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  return (
    <div className="card">
      <div className="card-header">
        <div className="card-title">
          <Video size={16} />
          <span>Live Candidate Video & Audio Feed</span>
        </div>
        <div className="combined-badge-bar">
          {isRecording && (
            <span className="badge-pill pill-red">
              <span className="pulse-dot-red" />
              Recording
            </span>
          )}
          <span className="timer-badge">{formatTimer(durationSec)}</span>
        </div>
      </div>

      <VideoViewport
        videoRef={videoRef}
        overlayCanvasRef={overlayCanvasRef}
        cameraActive={cameraActive}
        isCalibrating={false}
        calibrationStatus=""
      />

      <div className="interview-prompt-box">
        <strong>Interview Assessment Prompt:</strong>
        <p>"Please introduce yourself, state your background, and discuss your most significant technical achievement."</p>
      </div>
    </div>
  );
}

