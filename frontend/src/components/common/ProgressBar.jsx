import React from 'react';

export function ProgressBar({ label, value, max = 100, color = 'primary', showPercent = true }) {
  const percentage = Math.min(100, Math.max(0, Math.round((value / max) * 100)));

  return (
    <div className="progress-container">
      <div className="progress-header">
        <span>{label}</span>
        {showPercent && <strong>{percentage}%</strong>}
      </div>
      <div className="progress-track">
        <div
          className={`progress-fill ${color}`}
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
}

