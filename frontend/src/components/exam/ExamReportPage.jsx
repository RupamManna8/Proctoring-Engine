import React from 'react';
import { 
  Award, 
  ShieldCheck, 
  CheckCircle2, 
  XCircle, 
  AlertTriangle, 
  Clock, 
  Eye, 
  Smartphone, 
  Users, 
  Home, 
  RotateCcw,
  FileText,
  Activity
} from 'lucide-react';

export function ExamReportPage({ reportData, onBackToHome, onRetest }) {
  if (!reportData) return null;

  const {
    durationSeconds = 0,
    integrityScore = 100,
    verdict = 'VERIFIED INTEGRITY',
    avgAttention = 90,
    avgEyeContact = 88,
    headStability = 94,
    phoneViolations = 0,
    multiPeopleViolations = 0,
    distractedViolations = 0,
    answeredCount = 0,
    totalQuestions = 8,
    correctAnswersCount = 0,
    descriptiveResponses = [],
    descriptiveAnswered = 0,
    examScorePercent = 0,
    alertsLog = [],
    flagScore = 0,
    flagTier = 'clean',
    flagTierLabel = 'Clean / Low Risk',
    flagBreakdown = {},
    flagEvents = [],
  } = reportData;

  const formatDuration = (totalSeconds) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins}m ${secs}s`;
  };

  const isVerified = integrityScore >= 80;
  const isFlagged = integrityScore < 60;

  return (
    <div className="report-page-container">
      <div className="report-card">
        {/* Report Top Header */}
        <header className="report-header">
          <div className="report-header-left">
            <span className="report-kicker">Assessment & Integrity Certificate</span>
            <h1 className="report-main-title">Candidate Proctoring Evaluation Report</h1>
            <p className="report-subtext">
              Generated automatically by Vision AI Proctoring System based on continuous gaze baseline, 
              head orientation, and real-time behavioral telemetry.
            </p>
          </div>

          <div className="report-header-right">
            <button 
              type="button" 
              className="btn-back-home-top" 
              onClick={onBackToHome}
              title="Return to home screen"
            >
              <Home size={16} />
              <span>Back to Home</span>
            </button>
            <div className={`report-verdict-badge ${isVerified ? 'verdict-verified' : isFlagged ? 'verdict-flagged' : 'verdict-caution'}`}>
              <ShieldCheck size={20} />
              <span>{verdict}</span>
            </div>
            <span className="report-time-tag">
              <Clock size={14} /> Duration: {formatDuration(durationSeconds)}
            </span>
          </div>
        </header>

        {/* Executive Summary Metrics Grid */}
        <div className="report-metrics-grid">
          {/* 1. Integrity Score */}
          <div className="report-metric-card">
            <div className="metric-top">
              <span className="metric-label">Proctoring Integrity</span>
              <ShieldCheck size={20} className={isVerified ? 'text-success' : 'text-danger'} />
            </div>
            <div className={`metric-value ${isVerified ? 'text-success' : 'text-danger'}`}>
              {integrityScore}%
            </div>
            <span className="metric-hint">Overall exam compliance score</span>
          </div>

          {/* 2. Exam Score */}
          <div className="report-metric-card">
            <div className="metric-top">
              <span className="metric-label">Assessment Score</span>
              <Award size={20} className="text-primary" />
            </div>
            <div className="metric-value text-primary">
              {examScorePercent}%
            </div>
            <span className="metric-hint">{correctAnswersCount} of {totalQuestions} Questions Correct</span>
          </div>

          {/* 3. Average Attention */}
          <div className="report-metric-card">
            <div className="metric-top">
              <span className="metric-label">Average Attention</span>
              <Eye size={20} className="text-primary" />
            </div>
            <div className="metric-value">
              {avgAttention}%
            </div>
            <span className="metric-hint">Continuous screen fixation</span>
          </div>

          {/* 4. Eye Contact */}
          <div className="report-metric-card">
            <div className="metric-top">
              <span className="metric-label">Eye Contact Consistency</span>
              <Activity size={20} className="text-success" />
            </div>
            <div className="metric-value">
              {avgEyeContact}%
            </div>
            <span className="metric-hint">Baseline alignment fidelity</span>
          </div>
        </div>

        {/* Detailed Breakdown Sections */}
        <div className="report-details-grid">
          {/* Left Column: Security Violations Breakdown */}
          <div className="details-section">
            <h2 className="details-heading">
              <ShieldCheck size={18} className="text-primary" />
              <span>Security & Anomaly Breakdown</span>
            </h2>

            <div className="violation-items-list">
              <div className="violation-row">
                <div className="violation-info">
                  <Smartphone size={18} className={phoneViolations > 0 ? 'text-danger' : 'text-success'} />
                  <span>Wireless Phone Detections</span>
                </div>
                <span className={`violation-count ${phoneViolations > 0 ? 'count-alert' : 'count-clean'}`}>
                  {phoneViolations} {phoneViolations === 1 ? 'incident' : 'incidents'}
                </span>
              </div>

              <div className="violation-row">
                <div className="violation-info">
                  <Users size={18} className={multiPeopleViolations > 0 ? 'text-danger' : 'text-success'} />
                  <span>Multiple People in Frame</span>
                </div>
                <span className={`violation-count ${multiPeopleViolations > 0 ? 'count-alert' : 'count-clean'}`}>
                  {multiPeopleViolations} {multiPeopleViolations === 1 ? 'incident' : 'incidents'}
                </span>
              </div>

              <div className="violation-row">
                <div className="violation-info">
                  <Eye size={18} className={distractedViolations > 5 ? 'text-warning' : 'text-success'} />
                  <span>Looking Away / Prolonged Inattention</span>
                </div>
                <span className={`violation-count ${distractedViolations > 5 ? 'count-warning' : 'count-clean'}`}>
                  {distractedViolations} instances
                </span>
              </div>

              <div className="violation-row">
                <div className="violation-info">
                  <Activity size={18} className="text-success" />
                  <span>Head Posture Stability</span>
                </div>
                <span className="violation-count count-clean">
                  {headStability}% stable
                </span>
              </div>
            </div>
          </div>

          {/* Right Column: Assessment Performance Summary */}
          <div className="details-section">
            <h2 className="details-heading">
              <FileText size={18} className="text-primary" />
              <span>Assessment Summary</span>
            </h2>

            <div className="assessment-summary-box">
              <div className="summary-stat-row">
                <span className="stat-label">Total Questions:</span>
                <span className="stat-value">{totalQuestions}</span>
              </div>
              <div className="summary-stat-row">
                <span className="stat-label">Questions Answered:</span>
                <span className="stat-value">{answeredCount} of {totalQuestions}</span>
              </div>
              <div className="summary-stat-row">
                <span className="stat-label">Correct Answers:</span>
                <span className="stat-value text-success font-bold">{correctAnswersCount}</span>
              </div>
              <div className="summary-stat-row">
                <span className="stat-label">Final Grade:</span>
                <span className="stat-value text-primary font-bold">{examScorePercent}%</span>
              </div>
              <div className="summary-stat-row">
                <span className="stat-label">Integrity Status:</span>
                <span className={`stat-value font-bold ${isVerified ? 'text-success' : 'text-danger'}`}>
                  {isVerified ? 'Passed Verification' : 'Requires Human Review'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Explainable AI Proctoring Audit Trail */}
        <div className="report-explainability-section">
          <div className="explain-header-row">
            <div>
              <h2 className="details-heading" style={{ borderBottom: 'none', marginBottom: '0.25rem', paddingBottom: 0 }}>
                <Activity size={18} className="text-primary" />
                <span>Explainable AI Risk Engine & Audit Trail</span>
              </h2>
              <span className="report-subtext" style={{ fontSize: '0.85rem' }}>
                Deterministic temporal smoothing with calibrated head-pose baseline and context-aware suppression.
              </span>
            </div>
            <div className={`explain-score-pill ${flagTier === 'high_risk' ? 'tier-pill-risk' : flagTier === 'review_recommended' ? 'tier-pill-review' : 'tier-pill-clean'}`}>
              <ShieldCheck size={16} />
              <span className="explain-score-val">{flagScore}</span>
              <span>/ 100 Risk Score ({flagTierLabel})</span>
            </div>
          </div>

          {/* Breakdown cards */}
          {flagBreakdown && Object.keys(flagBreakdown).length > 0 && (
            <div className="explain-breakdown-grid">
              {Object.entries(flagBreakdown).map(([key, data]) => (
                <div key={key} className="explain-detector-card">
                  <span className="explain-det-name">{key.replace(/_/g, ' ')}</span>
                  <span className="explain-det-pts">{data.points || 0} pts</span>
                  <span className="explain-det-events">
                    {data.event_count || 0} {data.event_count === 1 ? 'event' : 'events'}
                    {data.capped ? ' (Capped)' : ''}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Incident Event Timeline */}
          {flagEvents && flagEvents.length > 0 ? (
            <div className="events-table-wrapper">
              <table className="explain-events-table">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Start</th>
                    <th>Duration</th>
                    <th>Mean Conf</th>
                    <th>Reason / Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {flagEvents.map((evt, idx) => (
                    <tr key={idx}>
                      <td style={{ fontWeight: 600, color: '#f8fafc' }}>{evt.type}</td>
                      <td>{evt.start_ts ? `${evt.start_ts.toFixed(1)}s` : '0.0s'}</td>
                      <td>{evt.duration_s ? `${evt.duration_s.toFixed(1)}s` : '0.0s'}</td>
                      <td>{evt.mean_conf ? `${Math.round(evt.mean_conf * 100)}%` : '100%'}</td>
                      <td style={{ color: '#94a3b8' }}>{evt.reason || 'Anomaly detected'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div style={{ color: '#64748b', fontSize: '0.85rem', fontStyle: 'italic', padding: '0.5rem 0' }}>
              No critical integrity anomaly events recorded during this session.
            </div>
          )}
        </div>

        {/* Written Descriptive Responses Section */}
        {descriptiveResponses && descriptiveResponses.length > 0 && (
          <div className="report-descriptive-section">
            <h2 className="details-heading">
              <FileText size={18} className="text-primary" />
              <span>Written Descriptive Responses ({descriptiveAnswered} of {descriptiveResponses.length} Completed)</span>
            </h2>

            <div className="report-descriptive-list">
              {descriptiveResponses.map((item) => (
                <div key={item.id} className="report-descriptive-card">
                  <div className="descriptive-card-header">
                    <span className="card-question-title">Q{item.id}: {item.title}</span>
                    <span className={`card-word-badge ${item.meetsCriteria ? 'badge-success' : 'badge-warning'}`}>
                      {item.wordCount} words {item.meetsCriteria ? '✓ Standard met' : '(Needs expansion)'}
                    </span>
                  </div>
                  <p className="card-question-prompt">{item.question}</p>
                  <div className="card-answer-box">
                    <span className="answer-box-label">Candidate Written Response:</span>
                    <p className="answer-box-text">{item.answer}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Action Buttons: V. BACK TO HOME BUTTON */}
        <footer className="report-action-footer">
          <button className="btn btn-primary btn-lg btn-glow" onClick={onBackToHome}>
            <Home size={18} />
            <span>Back to Home</span>
          </button>
          {onRetest && (
            <button className="btn btn-secondary btn-lg" onClick={onRetest}>
              <RotateCcw size={18} />
              <span>Retake Test Proctoring</span>
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
