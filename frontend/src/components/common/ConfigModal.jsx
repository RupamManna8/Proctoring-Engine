import React, { useState } from 'react';
import { X, Check } from 'lucide-react';

export function ConfigModal({
  isOpen,
  onClose,
  proctoringUrl,
  voiceUrl,
  sessionId,
  onSave
}) {
  const [procUrl, setProcUrl] = useState(proctoringUrl);
  const [vUrl, setVUrl] = useState(voiceUrl);
  const [sId, setSId] = useState(sessionId);

  if (!isOpen) return null;

  const handleSave = (e) => {
    e.preventDefault();
    onSave({
      proctoringUrl: procUrl.trim().replace(/\/$/, ''),
      voiceUrl: vUrl.trim().replace(/\/$/, ''),
      sessionId: sId.trim()
    });
    onClose();
  };

  return (
    <div className="modal-overlay">
      <div className="modal-card">
        <div className="modal-header">
          <h3>Backend Endpoints Configuration</h3>
          <button className="btn-icon" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSave}>
          <div className="form-group">
            <label className="form-label">Proctoring Backend URL (Flask + Socket.IO)</label>
            <input
              type="text"
              className="form-input"
              value={procUrl}
              onChange={(e) => setProcUrl(e.target.value)}
              placeholder="http://localhost:8000"
              required
            />
            <span className="form-hint">Default port is 8000</span>
          </div>

          <div className="form-group">
            <label className="form-label">Voice / AudioModel URL (FastAPI) <span style={{ opacity: 0.6 }}>(Optional)</span></label>
            <input
              type="text"
              className="form-input"
              value={vUrl}
              onChange={(e) => setVUrl(e.target.value)}
              placeholder="http://localhost:10000"
            />
            <span className="form-hint">Default port is 10000. Vision proctoring and calibration run independently if offline.</span>
          </div>

          <div className="form-group">
            <label className="form-label">Session ID</label>
            <input
              type="text"
              className="form-input"
              value={sId}
              onChange={(e) => setSId(e.target.value)}
              required
            />
          </div>

          <div className="modal-actions">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              <Check size={16} /> Save & Apply
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

