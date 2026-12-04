import React, { useRef } from 'react';
import { Video, Square, Target, Play, Upload, Radio } from 'lucide-react';

export function ProctoringControls({
  cameraActive,
  isProctoring,
  isCalibrating,
  useSocket,
  socketConnected,
  onToggleCamera,
  onCalibrate,
  onOpenCalibration,
  onToggleProctoring,
  onToggleSocket,
  onTestImage
}) {
  const fileInputRef = useRef(null);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      onTestImage(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <div className="controls-container">
      <div className="controls-buttons">
        {/* Camera Toggle */}
        <button
          className={`btn ${cameraActive ? 'btn-danger' : 'btn-primary'}`}
          onClick={onToggleCamera}
        >
          {cameraActive ? <Square size={15} /> : <Video size={15} />}
          <span>{cameraActive ? 'Stop Camera' : 'Start Camera'}</span>
        </button>

        {/* Calibrate Gaze & Open Fullscreen Calibration */}
        <button
          className="btn"
          onClick={onOpenCalibration || onCalibrate}
          disabled={!cameraActive || isCalibrating}
          title="Open full screen camera with center point for gaze calibration"
        >
          <Target size={15} />
          <span>{isCalibrating ? 'Calibrating...' : 'Fullscreen Calibration'}</span>
        </button>

        {/* Proctoring Stream Toggle */}
        <button
          className={`btn ${isProctoring ? 'btn-danger' : 'btn-success'}`}
          onClick={onToggleProctoring}
          disabled={!cameraActive}
        >
          {isProctoring ? <Square size={15} /> : <Play size={15} />}
          <span>{isProctoring ? 'Stop Proctoring' : 'Start Proctoring'}</span>
        </button>

        {/* Test Image Upload */}
        <button
          className="btn"
          onClick={() => fileInputRef.current?.click()}
          title="Test phone & face detection on a static picture"
        >
          <Upload size={15} />
          <span>Test Frame Image</span>
        </button>
        <input
          type="file"
          ref={fileInputRef}
          style={{ display: 'none' }}
          accept="image/*"
          onChange={handleFileChange}
        />
      </div>

      <div className="controls-options">
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={useSocket}
            onChange={(e) => onToggleSocket(e.target.checked)}
          />
          <span>Use Socket.IO Stream</span>
        </label>

        {useSocket ? (
          <span
            className={`pill ${socketConnected ? 'pill-green' : 'pill-yellow'}`}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
          >
            <Radio size={12} />
            {socketConnected ? 'Socket: Connected' : 'Socket: Connecting...'}
          </span>
        ) : (
          <span className="pill pill-blue">HTTP Polling Mode</span>
        )}
      </div>
    </div>
  );
}
