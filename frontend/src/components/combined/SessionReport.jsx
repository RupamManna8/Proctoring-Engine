import React from 'react';
import { Activity, Award, Mic, ShieldCheck, Smartphone, VolumeX } from 'lucide-react';
import { MetricCard } from '../common/MetricCard';

export function SessionReport({
  integrityScore,
  voiceDetected,
  noiseDetected,
  noiseLevelDb,
  audioError,
  phoneAlerts,
  verdict
}) {
  const getVerdictClass = (value) => {
    if (value === 'VERIFIED INTEGRITY') return 'pill-green';
    if (value === 'INTEGRITY FLAGGED') return 'pill-red';
    return 'pill-blue';
  };

  return (
    <div className="card">
      <div className="card-header">
        <div className="card-title">
          <Award size={16} />
          <span>Session Monitoring Summary</span>
        </div>
        <span className={`badge-pill ${getVerdictClass(verdict)}`}>{verdict}</span>
      </div>

      <div className="metrics-grid">
        <MetricCard
          label="Proctoring Integrity"
          value={integrityScore !== null ? `${integrityScore}%` : '--'}
          color={integrityScore !== null && integrityScore >= 75 ? 'green' : 'red'}
          icon={ShieldCheck}
        />
        <MetricCard
          label="Background Voice"
          value={voiceDetected === null ? '--' : voiceDetected ? 'Detected' : 'Not detected'}
          color={voiceDetected ? 'yellow' : 'green'}
          icon={Mic}
        />
        <MetricCard
          label="Background Noise"
          value={noiseDetected === null ? '--' : noiseDetected ? 'Detected' : 'Not detected'}
          color={noiseDetected ? 'yellow' : 'green'}
          icon={VolumeX}
        />
        <MetricCard
          label="Noise Level"
          value={noiseLevelDb === null ? '--' : `${noiseLevelDb} dBFS`}
          color="blue"
          icon={Activity}
        />
        <MetricCard
          label="Phone Violations"
          value={phoneAlerts}
          color={phoneAlerts > 0 ? 'red' : 'green'}
          icon={Smartphone}
        />
      </div>

      {audioError && <p className="error-banner">{audioError}</p>}
    </div>
  );
}
