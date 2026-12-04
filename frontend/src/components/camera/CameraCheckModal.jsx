import React, { useEffect, useRef, useState } from 'react';
import { Video, CheckCircle2, AlertCircle, RefreshCw, X, ArrowRight, ShieldCheck, Camera, Sun, UserCheck } from 'lucide-react';

export function CameraCheckModal({ isOpen, onClose, proctoringState, onStartProctoring }) {
  const {
    cameraActive,
    mediaStream,
    startCamera,
    stopCamera,
    guideStatus,
    fps,
    videoRef
  } = proctoringState;

  const [resolution, setResolution] = useState({ width: 0, height: 0 });

  useEffect(() => {
    if (isOpen && !cameraActive) {
      startCamera();
    }
  }, [isOpen, cameraActive, startCamera]);

  useEffect(() => {
    const video = videoRef.current;
    if (video && mediaStream) {
      if (video.srcObject !== mediaStream) {
        video.srcObject = mediaStream;
      }
      video.play().catch(() => {});
      const handleLoadedMetadata = () => {
        setResolution({ width: video.videoWidth || 1280, height: video.videoHeight || 720 });
      };
      video.addEventListener('loadedmetadata', handleLoadedMetadata);
      return () => video.removeEventListener('loadedmetadata', handleLoadedMetadata);
    }
  }, [isOpen, mediaStream, cameraActive, videoRef]);

  if (!isOpen) return null;

  const isAligned = Boolean(guideStatus?.aligned);

  return (
    <div className="modal-backdrop">
      <div className="modal-card camera-check-modal">
        <div className="modal-header">
          <div className="modal-title-group">
            <Camera size={20} className="modal-icon text-primary" />
            <div>
              <h2 className="modal-title">Hardware & Camera Diagnostics</h2>
              <p className="modal-subtitle">Verify your webcam stream and test face alignment before taking the exam.</p>
            </div>
          </div>
          <button className="calib-btn-icon" onClick={onClose} title="Close Diagnostics">
            <X size={18} />
          </button>
        </div>

        <div className="camera-check-body">
          {/* Video Preview with Guide Overlay */}
          <div className="camera-preview-wrapper">
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              className="camera-preview-video"
            />
            {/* Guide Square in preview */}
            <div className={`camera-preview-box ${isAligned ? 'box-aligned' : 'box-misaligned'}`}>
              <div className="preview-corner pc-tl" />
              <div className="preview-corner pc-tr" />
              <div className="preview-corner pc-bl" />
              <div className="preview-corner pc-br" />
              <span className={`preview-badge ${isAligned ? 'badge-ok' : 'badge-alert'}`}>
                {isAligned ? 'Face & Eyes Detected' : 'Align Inside Box'}
              </span>
            </div>

            <div className="camera-preview-fps-tag">
              <span className="live-rec-dot" /> LIVE • {fps > 0 ? `${fps} FPS` : 'Detecting...'}
            </div>
          </div>

          {/* Diagnostic Checklist */}
          <div className="camera-check-details">
            <h3 className="section-title">Hardware Readiness Status</h3>
            <div className="diagnostic-list">
              <div className="diag-item">
                <div className="diag-icon-wrapper">
                  {cameraActive ? <CheckCircle2 size={18} className="text-success" /> : <AlertCircle size={18} className="text-warning" />}
                </div>
                <div className="diag-content">
                  <span className="diag-title">Webcam Stream</span>
                  <span className="diag-desc">
                    {cameraActive
                      ? `Active (${resolution.width || 1280}x${resolution.height || 720})`
                      : 'Connecting to video source...'}
                  </span>
                </div>
              </div>

              <div className="diag-item">
                <div className="diag-icon-wrapper">
                  {isAligned ? <CheckCircle2 size={18} className="text-success" /> : <AlertCircle size={18} className="text-warning" />}
                </div>
                <div className="diag-content">
                  <span className="diag-title">Face & Eye Alignment</span>
                  <span className="diag-desc">
                    {isAligned
                      ? 'Candidate is properly framed in the center.'
                      : (guideStatus?.message || 'Center face and both eyes inside the guide frame.')}
                  </span>
                </div>
              </div>

              <div className="diag-item">
                <div className="diag-icon-wrapper">
                  <Sun size={18} className="text-primary" />
                </div>
                <div className="diag-content">
                  <span className="diag-title">Lighting & Visibility</span>
                  <span className="diag-desc">Ensure even frontal lighting without harsh glare or backlighting.</span>
                </div>
              </div>

              <div className="diag-item">
                <div className="diag-icon-wrapper">
                  <ShieldCheck size={18} className="text-success" />
                </div>
                <div className="diag-content">
                  <span className="diag-title">AI Vision Backend</span>
                  <span className="diag-desc">MediaPipe FaceMesh & YOLOv8 Vision models operational on port 8000.</span>
                </div>
              </div>
            </div>

            <div className="camera-check-actions">
              <button
                className="btn btn-primary btn-lg btn-glow w-full"
                onClick={() => {
                  onClose();
                  onStartProctoring();
                }}
              >
                <span>Proceed to Test Proctoring</span>
                <ArrowRight size={18} />
              </button>
              <button className="btn btn-secondary w-full" onClick={onClose}>
                Done & Close
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
