import React from 'react';
import { Camera, ShieldCheck, Target, ArrowRight, Eye, Smartphone, Cpu, CheckCircle, Activity, Sparkles } from 'lucide-react';

export function HomePage({ onCheckCamera, onTestProctoring, proctoringOnline }) {
  return (
    <div className="home-container">
      {/* Hero Header */}
      <div className="home-hero">
        <div className="home-badge">
          <Sparkles size={14} className="text-primary" />
          <span>Next-Gen Vision AI Proctoring System</span>
        </div>
        <h1 className="home-title">
          Smart Interview & Exam <span className="text-gradient">Proctoring</span>
        </h1>
        <p className="home-description">
          High-precision automated candidate evaluation powered by real-time Gaze Calibration, 
          YOLOv8 Phone Detection, Head Pose Estimation, and behavioral integrity analysis.
        </p>

        {/* Server Status Pill */}
        <div className="home-status-banner">
          <span className={`status-dot ${proctoringOnline ? 'status-online' : 'status-offline'}`} />
          <span className="status-label">
            Vision Backend (Port 8000): <strong>{proctoringOnline ? 'Operational & Ready' : 'Connecting...'}</strong>
          </span>
        </div>
      </div>

      {/* The Two Main Action Cards Required */}
      <div className="home-actions-grid">
        {/* Option 1: Check Camera */}
        <div className="action-card check-camera-card" onClick={onCheckCamera}>
          <div className="card-ambient-glow glow-blue" />
          <div className="action-card-header">
            <div className="action-icon-box box-blue">
              <Camera size={28} />
            </div>
            <span className="card-step-tag">Diagnostics</span>
          </div>

          <div className="action-card-content">
            <h2 className="action-card-title">Check Camera</h2>
            <p className="action-card-desc">
              Test your webcam video feed, verify lighting conditions, and validate face framing 
              inside the alignment guide before entering the test session.
            </p>

            <ul className="action-feature-list">
              <li>
                <CheckCircle size={15} className="text-success" />
                <span>Camera feed & resolution test</span>
              </li>
              <li>
                <CheckCircle size={15} className="text-success" />
                <span>Center square alignment validation</span>
              </li>
              <li>
                <CheckCircle size={15} className="text-success" />
                <span>Lighting & exposure diagnostics</span>
              </li>
            </ul>
          </div>

          <div className="action-card-footer">
            <button className="btn btn-secondary btn-lg w-full">
              <Camera size={18} />
              <span>Launch Camera Check</span>
            </button>
          </div>
        </div>

        {/* Option 2: Test Proctoring */}
        <div className="action-card test-proctoring-card" onClick={onTestProctoring}>
          <div className="card-ambient-glow glow-purple" />
          <div className="action-card-header">
            <div className="action-icon-box box-purple">
              <ShieldCheck size={28} />
            </div>
            <span className="card-step-tag tag-primary">Recommended</span>
          </div>

          <div className="action-card-content">
            <h2 className="action-card-title">Test Proctoring</h2>
            <p className="action-card-desc">
              Enter the full proctoring experience. Calibrate your gaze baseline in fullscreen mode, 
              take the live assessment with real-time AI supervision, and receive an instant integrity report.
            </p>

            <ul className="action-feature-list">
              <li>
                <CheckCircle size={15} className="text-success" />
                <span>Face & eye guide square calibration</span>
              </li>
              <li>
                <CheckCircle size={15} className="text-success" />
                <span>Fullscreen assessment with live AI telemetry</span>
              </li>
              <li>
                <CheckCircle size={15} className="text-success" />
                <span>Instant comprehensive proctoring report</span>
              </li>
            </ul>
          </div>

          <div className="action-card-footer">
            <button className="btn btn-primary btn-lg btn-glow w-full">
              <Target size={18} />
              <span>Start Test Proctoring</span>
              <ArrowRight size={18} />
            </button>
          </div>
        </div>
      </div>

      {/* Feature Highlights Grid */}
      <div className="home-features-bar">
        <div className="feature-pill">
          <Eye size={16} className="text-primary" />
          <span>Iris Gaze Tracking</span>
        </div>
        <div className="feature-pill">
          <Smartphone size={16} className="text-primary" />
          <span>YOLOv8 Phone Detection</span>
        </div>
        <div className="feature-pill">
          <Activity size={16} className="text-primary" />
          <span>Head Pose Telemetry</span>
        </div>
        <div className="feature-pill">
          <Cpu size={16} className="text-primary" />
          <span>Sub-50ms Inference</span>
        </div>
      </div>
    </div>
  );
}
