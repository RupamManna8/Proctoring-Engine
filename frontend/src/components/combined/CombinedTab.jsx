import React, { useState, useRef, useEffect } from 'react';
import { InterviewSession } from './InterviewSession';
import { SessionReport } from './SessionReport';
import { Play, Square } from 'lucide-react';
import { detectVoiceAndNoise } from '../../services/voiceApi';

export function CombinedTab({ proctoringState, voiceState, voiceUrl }) {
  const {
    cameraActive,
    isProctoring,
    attentionScore,
    phoneDetected,
    videoRef,
    overlayCanvasRef,
    startCamera,
    toggleProctoring
  } = proctoringState;

  const {
    isRecording,
    recDuration,
    startRecording,
    stopRecording,
  } = voiceState;

  const [sessionActive, setSessionActive] = useState(false);
  const [sessionSecs, setSessionSecs] = useState(0);
  const [integrityScore, setIntegrityScore] = useState(null);
  const [voiceDetected, setVoiceDetected] = useState(null);
  const [noiseDetected, setNoiseDetected] = useState(null);
  const [noiseLevelDb, setNoiseLevelDb] = useState(null);
  const [audioError, setAudioError] = useState(null);
  const [phoneAlertsCount, setPhoneAlertsCount] = useState(0);
  const [verdict, setVerdict] = useState('Pending Session');

  const attentionHistoryRef = useRef([]);
  const timerRef = useRef(null);

  // Track phone and attention during session
  useEffect(() => {
    if (sessionActive) {
      if (attentionScore > 0) {
        attentionHistoryRef.current.push(attentionScore);
      }
      if (phoneDetected) {
        setPhoneAlertsCount(prev => prev + 1);
      }
    }
  }, [sessionActive, attentionScore, phoneDetected]);

  const handleStartSession = async () => {
    setSessionActive(true);
    setSessionSecs(0);
    setPhoneAlertsCount(0);
    attentionHistoryRef.current = [];
    setIntegrityScore(null);
    setVoiceDetected(null);
    setNoiseDetected(null);
    setNoiseLevelDb(null);
    setAudioError(null);
    setVerdict('Session In Progress');

    // Start Camera if not active
    if (!cameraActive) {
      await startCamera();
    }
    // Start Proctoring stream
    if (!isProctoring) {
      toggleProctoring();
    }
    // Start Audio recording
    await startRecording(null);

    timerRef.current = setInterval(() => {
      setSessionSecs(prev => prev + 1);
    }, 1000);
  };

  const handleStopSession = async () => {
    setSessionActive(false);
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    // Stop Proctoring
    if (isProctoring) {
      toggleProctoring();
    }
    const recordedAudio = stopRecording();
    setVerdict('Checking background voice and noise...');

    if (recordedAudio) {
      try {
        const result = await detectVoiceAndNoise(voiceUrl, recordedAudio);
        setVoiceDetected(Boolean(result.voice_detected));
        setNoiseDetected(Boolean(result.noise_detected));
        setNoiseLevelDb(result.noise_level_db ?? null);
      } catch (error) {
        setAudioError(error.message);
      }
    } else {
      setAudioError('No audio was captured during this session.');
    }

    const history = attentionHistoryRef.current;
    const avgAttention = history.length > 0 ? Math.round(history.reduce((a, b) => a + b, 0) / history.length) : 85;
    const finalIntegrity = Math.max(0, avgAttention - (phoneAlertsCount * 25));

    setIntegrityScore(finalIntegrity);
    setVerdict(finalIntegrity >= 70 && phoneAlertsCount === 0 ? 'VERIFIED INTEGRITY' : 'INTEGRITY FLAGGED');
  };

  return (
    <div>
      {/* Hero Header */}
      <div className="combined-hero">
        <h2>Simulated Proctored Candidate Interview</h2>
        <p>
          Monitors camera integrity alongside background voice and noise.
        </p>
        <div className="combined-hero-actions">
          {!sessionActive ? (
            <button className="btn btn-primary" onClick={handleStartSession}>
              <Play size={16} />
              <span>Start Proctored Interview</span>
            </button>
          ) : (
            <button className="btn btn-danger" onClick={handleStopSession}>
              <Square size={16} />
              <span>Stop & Check Background Audio</span>
            </button>
          )}
        </div>
      </div>

      <div className="tab-grid">
        <div className="tab-col-main">
          <InterviewSession
            videoRef={videoRef}
            overlayCanvasRef={overlayCanvasRef}
            cameraActive={cameraActive}
            isRecording={sessionActive}
            durationSec={sessionSecs}
          />
        </div>

        <div className="tab-col-side">
          <SessionReport
            integrityScore={integrityScore}
            voiceDetected={voiceDetected}
            noiseDetected={noiseDetected}
            noiseLevelDb={noiseLevelDb}
            audioError={audioError}
            phoneAlerts={phoneAlertsCount}
            verdict={verdict}
          />
        </div>
      </div>
    </div>
  );
}

