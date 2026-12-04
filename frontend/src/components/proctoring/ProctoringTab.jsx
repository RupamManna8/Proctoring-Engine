import React from 'react';
import { VideoViewport } from './VideoViewport';
import { ProctoringControls } from './ProctoringControls';
import { VisionMetrics } from './VisionMetrics';
import { BehavioralSignals } from './BehavioralSignals';
import { AlertsFeed } from './AlertsFeed';
import { RawJsonViewer } from '../common/RawJsonViewer';

export function ProctoringTab({ proctoringState, onOpenCalibration }) {
  const {
    cameraActive,
    isProctoring,
    isCalibrating,
    calibrationStatus,
    status,
    attentionScore,
    confidenceScore,
    faceCount,
    phoneCount,
    phoneDetected,
    alerts,
    behavioralSignals,
    rawPayload,
    fps,
    latency,
    useSocket,
    setUseSocket,
    socketConnected,
    videoRef,
    overlayCanvasRef,
    startCamera,
    stopCamera,
    calibrate,
    toggleProctoring,
    testStaticImage,
    clearAlerts
  } = proctoringState;

  return (
    <div className="tab-grid">
      {/* Left Column: Video Viewport & Controls */}
      <div className="tab-col-main">
        <div className="card">
          <div className="card-header">
            <div className="card-title">
              <span>Candidate Camera Feed</span>
              <span className="badge-pill">
                {useSocket ? 'Socket.IO Stream' : 'HTTP Polling'}
              </span>
            </div>
            <div className="stream-stats">
              {fps} FPS | {latency}ms latency
            </div>
          </div>

          <VideoViewport
            videoRef={videoRef}
            overlayCanvasRef={overlayCanvasRef}
            cameraActive={cameraActive}
            isCalibrating={isCalibrating}
            calibrationStatus={calibrationStatus}
          />

          <ProctoringControls
            cameraActive={cameraActive}
            isProctoring={isProctoring}
            isCalibrating={isCalibrating}
            useSocket={useSocket}
            socketConnected={socketConnected}
            onToggleCamera={cameraActive ? stopCamera : startCamera}
            onCalibrate={calibrate}
            onOpenCalibration={onOpenCalibration}
            onToggleProctoring={toggleProctoring}
            onToggleSocket={setUseSocket}
            onTestImage={testStaticImage}
          />
        </div>

        <RawJsonViewer
          title="Vision Engine Response Inspector (JSON)"
          data={rawPayload}
        />
      </div>

      {/* Right Column: Vision Metrics & Behavioral Signals */}
      <div className="tab-col-side">
        <VisionMetrics
          status={status}
          attentionScore={attentionScore}
          confidenceScore={confidenceScore}
          faceCount={faceCount}
          phoneCount={phoneCount}
          phoneDetected={phoneDetected}
        />

        <AlertsFeed alerts={alerts} onClear={clearAlerts} />

        <BehavioralSignals signals={behavioralSignals} />
      </div>
    </div>
  );
}

