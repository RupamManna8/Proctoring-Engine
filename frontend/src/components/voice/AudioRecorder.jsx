import React, { useRef } from 'react';
import { Mic, Square, Play, RefreshCw } from 'lucide-react';

export function AudioRecorder({
  isRecording,
  recDuration,
  audioUrl,
  onStartRecord,
  onStopRecord
}) {
  const canvasRef = useRef(null);

  const formatTime = (secs) => {
    const m = String(Math.floor(secs / 60)).padStart(2, '0');
    const s = String(secs % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  const handleToggle = () => {
    if (isRecording) {
      onStopRecord();
    } else {
      onStartRecord(canvasRef.current);
    }
  };

  return (
    <div className="audio-recorder-module">
      {/* Waveform Visualizer */}
      <div className="visualizer-container">
        <canvas ref={canvasRef} className="visualizer-canvas" width={500} height={90} />
        {isRecording && (
          <div className="rec-badge">
            <span className="pulse-dot-red" />
            <span>RECORDING ({formatTime(recDuration)})</span>
          </div>
        )}
      </div>

      <div className="recorder-actions">
        <button
          className={`btn ${isRecording ? 'btn-danger' : 'btn-primary'}`}
          onClick={handleToggle}
        >
          {isRecording ? <Square size={15} /> : <Mic size={15} />}
          <span>{isRecording ? 'Stop Recording' : 'Start Mic Recording'}</span>
        </button>
      </div>

      {/* Audio Playback Preview */}
      {audioUrl && (
        <div className="audio-preview-container">
          <label className="form-label">Audio Playback Preview:</label>
          <audio src={audioUrl} controls className="audio-player" />
        </div>
      )}
    </div>
  );
}

