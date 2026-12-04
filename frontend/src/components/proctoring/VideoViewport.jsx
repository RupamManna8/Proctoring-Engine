import React, { useEffect } from 'react';
import { Camera, VideoOff } from 'lucide-react';

export function VideoViewport({
  videoRef,
  overlayCanvasRef,
  cameraActive,
  isCalibrating,
  calibrationStatus
}) {
  useEffect(() => {
    const video = videoRef.current;
    const canvas = overlayCanvasRef.current;
    if (!video || !canvas) return;

    const handleLoadedMetadata = () => {
      if (video.videoWidth && video.videoHeight) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
      }
    };

    video.addEventListener('loadedmetadata', handleLoadedMetadata);
    return () => video.removeEventListener('loadedmetadata', handleLoadedMetadata);
  }, [videoRef, overlayCanvasRef]);

  return (
    <div className="video-viewport">
      <video ref={videoRef} autoPlay muted playsInline />
      <canvas ref={overlayCanvasRef} className="overlay-canvas" />

      {/* Placeholder when camera is inactive */}
      {!cameraActive && (
        <div className="video-placeholder">
          <VideoOff size={44} className="placeholder-icon" />
          <p>
            Webcam is currently inactive.<br />
            Click <strong>Start Camera</strong> below to begin testing.
          </p>
        </div>
      )}

      {/* Calibration HUD banner & Center target dot */}
      {isCalibrating && (
        <>
          <div
            style={{
              position: 'absolute',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              width: 22,
              height: 22,
              borderRadius: '50%',
              border: '2px solid rgba(255, 255, 255, 0.9)',
              backgroundColor: '#ef4444',
              boxShadow: '0 0 16px #ef4444, 0 0 32px rgba(239, 68, 68, 0.85)',
              pointerEvents: 'none',
              zIndex: 15,
            }}
          />
          <div className="calibration-hud">
            <span className="pulse-dot" />
            <span>
              {calibrationStatus.includes('CALIBRATING')
                ? `Keep head steady looking at screen center (${calibrationStatus.replace('CALIBRATING', '').trim()})`
                : 'Calibrating gaze baseline...'}
            </span>
          </div>
        </>
      )}
    </div>
  );
}

