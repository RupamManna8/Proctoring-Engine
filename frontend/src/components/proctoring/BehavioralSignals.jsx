import React from 'react';
import { Activity } from 'lucide-react';

export function BehavioralSignals({ signals = {} }) {
  const {
    eyeContact,
    headStability,
    postureScore,
    sessionActivity,
    blinkActivity,
    headPitch,
    headYaw
  } = signals;

  const isLive = typeof eyeContact === 'number';
  const formatPct = (val) => (typeof val === 'number' && !isNaN(val) ? `${Math.round(val)}%` : '--');

  return (
    <div className="card">
      <div className="card-header-compact" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div className="card-title-compact">
          <Activity size={16} />
          <span>Behavioral Confidence Engine Signals</span>
        </div>
        {isLive && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#10b981', fontWeight: 600 }}>
            <span style={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: '#10b981', display: 'inline-block', boxShadow: '0 0 6px #10b981' }} />
            REALTIME
          </span>
        )}
      </div>

      <table className="signals-table">
        <tbody>
          <tr>
            <td>Eye Contact Score</td>
            <td><strong>{formatPct(eyeContact)}</strong></td>
          </tr>
          <tr>
            <td>Head Stability</td>
            <td><strong>{formatPct(headStability)}</strong></td>
          </tr>
          <tr>
            <td>Posture Alignment</td>
            <td><strong>{formatPct(postureScore)}</strong></td>
          </tr>
          <tr>
            <td>Session Activity</td>
            <td><strong>{sessionActivity || 'INSUFFICIENT_DATA'}</strong></td>
          </tr>
          <tr>
            <td>Blink Activity</td>
            <td><strong>{formatPct(blinkActivity)}</strong></td>
          </tr>
          <tr>
            <td>Head Pose (Pitch / Yaw)</td>
            <td>
              <strong>
                {typeof headPitch === 'number' && typeof headYaw === 'number'
                  ? `${headPitch >= 0 ? '+' : ''}${headPitch.toFixed(1)}° / ${headYaw >= 0 ? '+' : ''}${headYaw.toFixed(1)}°`
                  : '0.0° / 0.0°'}
              </strong>
            </td>
          </tr>
          <tr>
            <td>Acoustic Voice Activity</td>
            <td>
              <strong style={{ color: signals.voiceDetected ? '#ef4444' : '#10b981' }}>
                {signals.voiceDetected ? 'Voice / Talking Detected' : 'Quiet'}
              </strong>
            </td>
          </tr>
          <tr>
            <td>Background Noise Monitor</td>
            <td>
              <strong style={{ color: signals.noiseDetected ? '#f59e0b' : '#6b7280' }}>
                {signals.noiseDetected ? `Elevated Noise (${signals.noiseLevelDb ?? -60} dBFS)` : 'Normal Ambient'}
              </strong>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
