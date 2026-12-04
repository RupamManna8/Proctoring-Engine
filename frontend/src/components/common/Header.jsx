import React from 'react';
import { Shield, Settings, Activity, CheckCircle2, AlertCircle } from 'lucide-react';

export function Header({ activeTab, proctoringOnline, voiceOnline, onOpenConfig }) {
  const isAudioRelevant = activeTab === 'voice' || activeTab === 'combined';

  return (
    <header className="header">
      <div className="header-container">
        <div className="logo-group">
          <div className="logo-badge">
            <Shield size={20} />
          </div>
          <div>
            <h1 className="app-title">
              AI Proctoring & Voice Test Suite <span className="badge-dev">Modular React</span>
            </h1>
            <p className="app-subtitle">Computer Vision & Speech Intelligence Evaluation Console</p>
          </div>
        </div>

        <div className="server-status-bar">
          {/* Proctoring Status Pill */}
          <div
            className={`server-pill ${proctoringOnline ? 'online' : 'offline'}`}
            onClick={onOpenConfig}
            title="Click to configure Proctoring Backend URL"
          >
            <span className={`status-dot ${proctoringOnline ? 'online' : 'offline'}`} />
            <span>Vision (8000): <strong>{proctoringOnline ? 'Online' : 'Offline'}</strong></span>
          </div>

          {/* Voice Status Pill - only shown when relevant, or marked standalone */}
          {isAudioRelevant ? (
            <div
              className={`server-pill ${voiceOnline ? 'online' : 'offline'}`}
              onClick={onOpenConfig}
              title="Click to configure Voice Backend URL"
            >
              <span className={`status-dot ${voiceOnline ? 'online' : 'offline'}`} />
              <span>Voice (10000): <strong>{voiceOnline ? 'Online' : 'Offline'}</strong></span>
            </div>
          ) : (
            <div
              className="server-pill"
              style={{ background: 'rgba(99, 102, 241, 0.1)', borderColor: 'rgba(99, 102, 241, 0.3)' }}
              title="Vision Proctoring & Calibration run 100% standalone without AudioModel"
            >
              <span className="status-dot online" />
              <span>Camera Mode: <strong>Standalone</strong></span>
            </div>
          )}

          {/* Settings Button */}
          <button className="btn-icon" onClick={onOpenConfig} title="Configure Endpoints">
            <Settings size={15} />
            <span>Endpoints</span>
          </button>
        </div>
      </div>
    </header>
  );
}

