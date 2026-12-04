import React, { useState, useEffect, useRef } from 'react';
import { ArrowLeft, Check, RefreshCw, Play, Maximize2, Minimize2 } from 'lucide-react';

export function CalibrationPage({ proctoringState, onExit, onStartProctoring }) {
  const {
    cameraActive,
    mediaStream,
    isCalibrating,
    calibrationStatus,
    calibrationBaseline,
    guideStatus,
    startCamera,
    calibrate,
    resetCalibration,
    startProctoringDirectly,
    videoRef
  } = proctoringState;

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState('');
  const containerRef = useRef(null);

  const isAligned = Boolean(guideStatus?.aligned);

  useEffect(() => {
    if (!cameraActive) {
      startCamera();
    }
  }, [cameraActive, startCamera]);

  useEffect(() => {
    const video = videoRef.current;
    if (video && mediaStream) {
      if (video.srcObject !== mediaStream) {
        video.srcObject = mediaStream;
      }
      video.play().catch(() => {});
    }
  }, [mediaStream, cameraActive]);

  let currentFrame = 0;
  let totalFrames = 20;
  const isComplete = !isCalibrating && (
    calibrationStatus === 'CALIBRATED' || 
    (typeof calibrationStatus === 'string' && calibrationStatus.startsWith('CALIBRATED')) ||
    (Boolean(calibrationBaseline) && calibrationStatus !== 'STANDBY' && !calibrationStatus.includes('CALIBRATING')) ||
    proctoringState?.rawPayload?.calibration?.status === 'CALIBRATION_APPROVED'
  );

  if (isComplete) {
    currentFrame = 20;
  } else if (calibrationStatus && typeof calibrationStatus === 'string' && calibrationStatus.includes('CALIBRATING')) {
    const match = calibrationStatus.match(/CALIBRATING\s+(\d+)\/(\d+)/i);
    if (match) {
      currentFrame = Math.min(20, Math.max(0, parseInt(match[1], 10)));
      totalFrames = parseInt(match[2], 10) || 20;
    }
  }

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const startCalibration = async () => {
    setFullscreenError('');
    if (!isAligned) {
      setFullscreenError('Please align your face inside the box.');
      return;
    }
    if (!document.fullscreenElement) {
      try {
        await containerRef.current?.requestFullscreen();
      } catch {}
    }
    calibrate();
  };

  const handleRecalibrate = async () => {
    setFullscreenError('');
    if (resetCalibration) {
      resetCalibration();
    }
    if (!isAligned) {
      setFullscreenError('Please align your face inside the box.');
      return;
    }
    if (!document.fullscreenElement) {
      try {
        await containerRef.current?.requestFullscreen();
      } catch {}
    }
    calibrate();
  };

  const handleStartProctoringAndExit = async () => {
    try {
      if (!document.fullscreenElement) {
        if (document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
        }
      }
    } catch (e) {
      console.warn('Native fullscreen request:', e.message);
    }

    if (startProctoringDirectly) {
      startProctoringDirectly();
    }
    if (onStartProctoring) {
      onStartProctoring();
    } else if (onExit) {
      onExit();
    }
  };

  return (
    <div className="calib-page" ref={containerRef}>
      {/* Top Bar */}
      <div className="calib-header">
        <button className="calib-btn-text" onClick={onExit}>
          <ArrowLeft size={16} />
          <span>Back</span>
        </button>
        <span className="calib-title">Gaze Calibration</span>
        <div className="calib-header-right">
          <span className={`calib-badge ${isComplete ? 'badge-done' : isCalibrating ? 'badge-running' : 'badge-idle'}`}>
            {isComplete ? 'Calibrated' : isCalibrating ? `${currentFrame}/${totalFrames}` : 'Ready'}
          </span>
          <button className="calib-btn-icon" onClick={toggleFullscreen} title="Toggle Fullscreen">
            {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
      </div>

      {/* Video Viewport Area */}
      <div className="calib-view">
        <video ref={videoRef} autoPlay muted playsInline className="calib-video" />

        {/* Center Guide Box */}
        <div className={`calib-box ${isAligned ? 'box-aligned' : 'box-misaligned'}`}>
          <div className="calib-box-label">
            {isAligned ? 'Aligned' : 'Center face in box'}
          </div>

          {/* Simple Center Dot */}
          <div className="calib-center-dot-container">
            {isComplete ? (
              <div className="calib-dot-done">
                <Check size={18} />
              </div>
            ) : (
              <div className={`calib-dot ${isCalibrating ? 'dot-calibrating' : ''}`} />
            )}
            <span className="calib-dot-text">
              {isComplete ? 'Done' : isCalibrating ? `${currentFrame}/${totalFrames}` : 'Look here'}
            </span>
          </div>
        </div>
      </div>

      {/* Bottom Controls */}
      <div className="calib-footer">
        <div className="calib-prompt">
          {isComplete
            ? 'Calibration complete. You can now start the exam.'
            : isCalibrating
            ? `Hold steady and look at the center dot (${currentFrame}/${totalFrames})`
            : isAligned
            ? 'Look at the center dot and click Start Calibration'
            : 'Center your face in the box to calibrate'}
        </div>

        {fullscreenError && <div className="calib-error">{fullscreenError}</div>}

        <div className="calib-actions">
          {!isCalibrating && !isComplete && (
            <button
              className="calib-btn calib-btn-primary"
              onClick={startCalibration}
              disabled={!isAligned}
            >
              Start Calibration
            </button>
          )}

          {isCalibrating && (
            <button className="calib-btn calib-btn-secondary" disabled>
              <RefreshCw size={14} className="spin-icon" />
              <span>Calibrating ({currentFrame}/${totalFrames})...</span>
            </button>
          )}

          {isComplete && (
            <>
              <button className="calib-btn calib-btn-success" onClick={handleStartProctoringAndExit}>
                <Play size={14} />
                <span>Start Proctoring Now</span>
              </button>
              <button className="calib-btn calib-btn-secondary" onClick={handleRecalibrate}>
                <RefreshCw size={14} />
                <span>Recalibrate</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

