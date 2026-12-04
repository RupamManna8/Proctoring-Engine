import React from 'react';
import { MetricCard } from '../common/MetricCard';
import { Eye, ShieldAlert, Users, Smartphone, AlertTriangle } from 'lucide-react';

export function VisionMetrics({
  status,
  attentionScore,
  confidenceScore,
  faceCount,
  phoneCount,
  phoneDetected
}) {
  const isAlert = phoneDetected || status.includes('PHONE') || status.includes('ALERT') || faceCount > 1;
  const isFocused = status.includes('FOCUSED');
  const isDistracted = status.includes('DISTRACTED');

  let statusClass = 'status-default';
  if (isAlert) statusClass = 'status-alert';
  else if (isFocused) statusClass = 'status-focused';
  else if (isDistracted) statusClass = 'status-distracted';
  else if (status.includes('CALIBRAT')) statusClass = 'status-calibrating';

  return (
    <div className="vision-metrics">
      {/* Large Status Display */}
      <div className={`status-banner ${statusClass}`}>
        <div>
          <div className="status-banner-label">Proctoring State</div>
          <div className="status-banner-title">{status.replace(/_/g, ' ')}</div>
        </div>
        {isAlert && (
          <div className="status-pill-alert">
            <AlertTriangle size={15} />
            <span>SECURITY ALERT</span>
          </div>
        )}
      </div>

      {/* Grid of Key Metric Cards */}
      <div className="metrics-grid">
        <MetricCard
          label="Attention Score"
          value={`${attentionScore}%`}
          color={attentionScore > 65 ? 'green' : attentionScore > 30 ? 'yellow' : 'red'}
          icon={Eye}
        />
        <MetricCard
          label="Confidence"
          value={`${confidenceScore}%`}
          color="blue"
          icon={ShieldAlert}
        />
        <MetricCard
          label="Faces Detected"
          value={faceCount}
          color={faceCount === 1 ? 'green' : faceCount > 1 ? 'red' : 'default'}
          icon={Users}
        />
        <MetricCard
          label="Phones in View"
          value={phoneCount}
          color={phoneCount > 0 ? 'red' : 'green'}
          icon={Smartphone}
        />
      </div>
    </div>
  );
}

