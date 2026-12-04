import React from 'react';
import { Activity, AlertCircle, Mic, Sparkles, VolumeX } from 'lucide-react';
import { AudioRecorder } from './AudioRecorder';
import { AudioUploader } from './AudioUploader';
import { MetricCard } from '../common/MetricCard';
import { RawJsonViewer } from '../common/RawJsonViewer';

export function VoiceTab({ voiceState }) {
  const {
    isRecording,
    recDuration,
    audioBlob,
    audioFile,
    audioUrl,
    isAnalyzing,
    analysisResult,
    analysisError,
    startRecording,
    stopRecording,
    setLoadedFile,
    loadSample,
    analyze
  } = voiceState;

  const loadedFileName = audioFile?.name || (audioBlob ? 'recorded_mic_audio.wav' : null);
  const loadedFileSize = audioFile
    ? `${(audioFile.size / 1024 / 1024).toFixed(2)} MB`
    : audioBlob
    ? `${(audioBlob.size / 1024).toFixed(1)} KB`
    : null;
  const hasAudioReady = Boolean(audioBlob || audioFile);

  return (
    <div className="tab-grid">
      <div className="tab-col-main">
        <div className="card">
          <div className="card-header">
            <div className="card-title">
              <span>Voice Input & Recording</span>
            </div>
            <span className="badge-pill">PCM 16-bit Mono WAV</span>
          </div>

          <AudioRecorder
            isRecording={isRecording}
            recDuration={recDuration}
            audioUrl={audioUrl}
            onStartRecord={startRecording}
            onStopRecord={stopRecording}
          />

          <div className="section-divider">
            <span>OR UPLOAD AUDIO</span>
          </div>

          <AudioUploader
            onFileSelected={setLoadedFile}
            onLoadSample={loadSample}
            loadedFileName={loadedFileName}
            loadedFileSize={loadedFileSize}
          />

          <button
            className="btn btn-primary btn-block"
            style={{ marginTop: '1.25rem' }}
            onClick={analyze}
            disabled={!hasAudioReady || isAnalyzing || isRecording}
          >
            <Sparkles size={16} />
            <span>{isAnalyzing ? 'Detecting background voice and noise...' : 'Detect Background Voice & Noise'}</span>
          </button>

          {analysisError && (
            <div className="error-banner">
              <AlertCircle size={16} />
              <span>{analysisError}</span>
            </div>
          )}
        </div>

        <RawJsonViewer title="Detection Response" data={analysisResult} />
      </div>

      <div className="tab-col-side">
        {analysisResult ? (
          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <Activity size={16} />
                <span>Background Audio Detection</span>
              </div>
              <span className="badge-pill">{analysisResult.status}</span>
            </div>
            <p>{analysisResult.message}</p>
            <div className="metrics-grid">
              <MetricCard
                label="Background Voice"
                value={analysisResult.voice_detected ? 'Detected' : 'Not detected'}
                color={analysisResult.voice_detected ? 'yellow' : 'green'}
                icon={Mic}
              />
              <MetricCard
                label="Background Noise"
                value={analysisResult.noise_detected ? 'Detected' : 'Not detected'}
                color={analysisResult.noise_detected ? 'yellow' : 'green'}
                icon={VolumeX}
              />
              <MetricCard label="Noise Level" value={`${analysisResult.noise_level_db} dBFS`} color="blue" />
              <MetricCard label="Signal-to-Noise Ratio" value={`${analysisResult.snr_db} dB`} color="default" />
            </div>
            <table className="signals-table" style={{ marginTop: '0.75rem' }}>
              <tbody>
                <tr>
                  <td>Voice Confidence</td>
                  <td>{Math.round((analysisResult.voice_confidence || 0) * 100)}%</td>
                </tr>
                <tr>
                  <td>Signal Level</td>
                  <td>{analysisResult.details?.dbfs ?? '--'} dBFS</td>
                </tr>
                <tr>
                  <td>Speech-band Energy</td>
                  <td>{analysisResult.details?.speech_band_ratio ?? '--'}</td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <Activity size={16} />
                <span>Background Audio Detection</span>
              </div>
            </div>
            <p>Record or upload audio to check for background voice and elevated ambient noise.</p>
          </div>
        )}
      </div>
    </div>
  );
}
