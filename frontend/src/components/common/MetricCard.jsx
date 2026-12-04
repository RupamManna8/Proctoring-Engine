import React from 'react';

export function MetricCard({ label, value, subtext, color = 'default', icon: Icon }) {
  return (
    <div className={`metric-box ${color}`}>
      <div className="metric-header">
        <span className="metric-label">{label}</span>
        {Icon && <Icon size={14} className="metric-icon" />}
      </div>
      <div className="metric-value">{value}</div>
      {subtext && <div className="metric-subtext">{subtext}</div>}
    </div>
  );
}

