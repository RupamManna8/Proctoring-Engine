import React from 'react';
import { AlertTriangle, Trash2, CheckCircle2 } from 'lucide-react';

export function AlertsFeed({ alerts = [], onClear }) {
  return (
    <div className="card">
      <div className="card-header-compact">
        <div className="card-title-compact">
          <AlertTriangle size={15} color="#ef4444" />
          <span>Real-Time Security & Proctoring Alerts</span>
        </div>
        {alerts.length > 0 && (
          <button className="btn-icon-danger" onClick={onClear} title="Clear alerts">
            <Trash2 size={13} />
            <span>Clear</span>
          </button>
        )}
      </div>

      <div className="alerts-list">
        {alerts.length === 0 ? (
          <div className="alerts-empty">
            <CheckCircle2 size={16} color="#10b981" />
            <span>No security violations detected. Video stream integrity is normal.</span>
          </div>
        ) : (
          alerts.map((alert, idx) => (
            <div key={idx} className="alert-item">
              <span className="alert-time">[{alert.time}]</span>
              <span className="alert-msg">⚠️ {alert.msg}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

