import React, { useState } from 'react';
import { Header } from './components/common/Header';
import { ConfigModal } from './components/common/ConfigModal';
import { HomePage } from './components/home/HomePage';
import { CameraCheckModal } from './components/camera/CameraCheckModal';
import { CalibrationPage } from './components/proctoring/CalibrationPage';
import { ExamPage } from './components/exam/ExamPage';
import { ExamReportPage } from './components/exam/ExamReportPage';
import { ProctoringTab } from './components/proctoring/ProctoringTab';
import { VoiceTab } from './components/voice/VoiceTab';
import { CombinedTab } from './components/combined/CombinedTab';
import { useServerHealth } from './hooks/useServerHealth';
import { useProctoring } from './hooks/useProctoring';
import { useVoiceRecorder } from './hooks/useVoiceRecorder';
import { Eye, Target, Mic, Rocket, Sliders, ArrowLeft } from 'lucide-react';

function getDefaultProctoringUrl() {
  const saved = localStorage.getItem('cfg_proctoring_url');
  const isRemote = typeof window !== 'undefined' && !['localhost', '127.0.0.1'].includes(window.location.hostname);
  if (saved && !(isRemote && saved.includes('localhost'))) {
    return saved;
  }
  if (import.meta.env.VITE_PROCTORING_URL) {
    return import.meta.env.VITE_PROCTORING_URL;
  }
  return typeof window !== 'undefined' ? window.location.origin : 'http://localhost:8000';
}

function getDefaultVoiceUrl() {
  const saved = localStorage.getItem('cfg_voice_url');
  const isRemote = typeof window !== 'undefined' && !['localhost', '127.0.0.1'].includes(window.location.hostname);
  if (saved && !(isRemote && saved.includes('localhost'))) {
    return saved;
  }
  if (import.meta.env.VITE_VOICE_URL) {
    return import.meta.env.VITE_VOICE_URL;
  }
  if (typeof window !== 'undefined') {
    return window.location.port === '8000'
      ? `${window.location.protocol}//${window.location.hostname}:10000`
      : `${window.location.origin}/voice-api`;
  }
  return 'http://localhost:10000';
}

export function App() {
  const [proctoringUrl, setProctoringUrl] = useState(getDefaultProctoringUrl);
  const [voiceUrl, setVoiceUrl] = useState(getDefaultVoiceUrl);
  const [sessionId, setSessionId] = useState(
    () => localStorage.getItem('cfg_session_id') || `session-${Math.random().toString(36).slice(2, 8)}`
  );

  // Main navigation view state: 'home' | 'calibration' | 'exam' | 'report' | 'debug'
  const [currentView, setCurrentView] = useState('home');
  const [isCameraCheckOpen, setIsCameraCheckOpen] = useState(false);
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [activeDebugTab, setActiveDebugTab] = useState('proctoring');
  const [examReportData, setExamReportData] = useState(null);

  // Only check voice health if in debug voice/combined tab
  const shouldCheckVoice = currentView === 'debug' && (activeDebugTab === 'voice' || activeDebugTab === 'combined');
  const { proctoringOnline, voiceOnline } = useServerHealth(proctoringUrl, voiceUrl, shouldCheckVoice);

  // Proctoring Hook
  const proctoringState = useProctoring(proctoringUrl, sessionId);
  const voiceState = useVoiceRecorder(voiceUrl, proctoringUrl);

  const handleSaveConfig = (newConfig) => {
    setProctoringUrl(newConfig.proctoringUrl);
    setVoiceUrl(newConfig.voiceUrl);
    setSessionId(newConfig.sessionId);

    localStorage.setItem('cfg_proctoring_url', newConfig.proctoringUrl);
    localStorage.setItem('cfg_voice_url', newConfig.voiceUrl);
    localStorage.setItem('cfg_session_id', newConfig.sessionId);
  };

  // 1. Home -> Check Camera
  const handleOpenCheckCamera = () => {
    setIsCameraCheckOpen(true);
  };

  // 2. Home / Check Camera -> Test Proctoring (Calibration)
  const handleStartCalibration = () => {
    setIsCameraCheckOpen(false);
    setCurrentView('calibration');
  };

  // 3. Calibration Completed -> Start Live Exam Session
  const handleStartExamSession = async () => {
    try {
      if (!document.fullscreenElement) {
        if (document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
        }
      }
    } catch (e) {
      console.warn('Native fullscreen request error:', e.message);
    }
    if (proctoringState.startProctoringDirectly) {
      proctoringState.startProctoringDirectly();
    }
    setCurrentView('exam');
  };

  // 4. Exam Submitted -> Show Report
  const handleSubmitExam = (summary) => {
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    } catch (e) {}
    setExamReportData(summary);
    setCurrentView('report');
  };

  // 5. Report -> Back to Home
  const handleBackToHome = () => {
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    } catch (e) {}
    if (proctoringState.stopCamera) {
      proctoringState.stopCamera();
    }
    setExamReportData(null);
    setCurrentView('home');
  };

  const handleRetest = () => {
    setExamReportData(null);
    setCurrentView('calibration');
  };

  return (
    <div className={`app-container ${currentView === 'exam' || currentView === 'calibration' ? 'fullscreen-mode' : ''}`}>
      {/* Show header on Home, Report, and Debug views */}
      {currentView !== 'exam' && currentView !== 'calibration' && (
        <Header
          activeTab={currentView === 'debug' ? activeDebugTab : 'proctoring'}
          proctoringOnline={proctoringOnline}
          voiceOnline={voiceOnline}
          onOpenConfig={() => setIsConfigOpen(true)}
        />
      )}

      {/* Developer Debug Navigation Bar (when debug mode is active) */}
      {currentView === 'debug' && (
        <div className="tabs-bar">
          <div className="tabs-container">
            <button className="tab-item" onClick={() => setCurrentView('home')}>
              <ArrowLeft size={16} />
              <span>Back to Home</span>
            </button>
            <button
              className={`tab-item ${activeDebugTab === 'proctoring' ? 'active' : ''}`}
              onClick={() => setActiveDebugTab('proctoring')}
            >
              <Eye size={17} />
              <span>Vision Raw Debug</span>
            </button>
            <button
              className={`tab-item ${activeDebugTab === 'voice' ? 'active' : ''}`}
              onClick={() => setActiveDebugTab('voice')}
            >
              <Mic size={17} />
              <span>Voice Debug (Port 10000)</span>
            </button>
            <button
              className={`tab-item ${activeDebugTab === 'combined' ? 'active' : ''}`}
              onClick={() => setActiveDebugTab('combined')}
            >
              <Rocket size={17} />
              <span>Combined Session</span>
            </button>
          </div>
        </div>
      )}

      {/* Main View Router */}
      <main className="main-content">
        {/* 1. Home Page */}
        {currentView === 'home' && (
          <HomePage
            onCheckCamera={handleOpenCheckCamera}
            onTestProctoring={handleStartCalibration}
            proctoringOnline={proctoringOnline}
          />
        )}

        {/* 2. Fullscreen Calibration View */}
        {currentView === 'calibration' && (
          <CalibrationPage
            proctoringState={proctoringState}
            onExit={handleBackToHome}
            onStartProctoring={handleStartExamSession}
          />
        )}

        {/* 3. Fullscreen Exam Session with Questions & Live PiP Camera */}
        {currentView === 'exam' && (
          <ExamPage
            proctoringState={proctoringState}
            onSubmitExam={handleSubmitExam}
            onExit={handleBackToHome}
          />
        )}

        {/* 4. Complete Proctoring Report */}
        {currentView === 'report' && (
          <ExamReportPage
            reportData={examReportData}
            onBackToHome={handleBackToHome}
            onRetest={handleRetest}
          />
        )}

        {/* 5. Classic Developer Debug Console */}
        {currentView === 'debug' && (
          <>
            {activeDebugTab === 'proctoring' && (
              <ProctoringTab
                proctoringState={proctoringState}
                onOpenCalibration={() => setCurrentView('calibration')}
              />
            )}
            {activeDebugTab === 'voice' && <VoiceTab voiceState={voiceState} />}
            {activeDebugTab === 'combined' && (
              <CombinedTab
                proctoringState={proctoringState}
                voiceState={voiceState}
                voiceUrl={voiceUrl}
              />
            )}
          </>
        )}
      </main>

      {/* Camera Check Modal */}
      <CameraCheckModal
        isOpen={isCameraCheckOpen}
        onClose={() => setIsCameraCheckOpen(false)}
        proctoringState={proctoringState}
        onStartProctoring={handleStartCalibration}
      />

      {/* Configuration Modal */}
      <ConfigModal
        isOpen={isConfigOpen}
        onClose={() => setIsConfigOpen(false)}
        proctoringUrl={proctoringUrl}
        voiceUrl={voiceUrl}
        sessionId={sessionId}
        onSave={handleSaveConfig}
      />

      {/* Persistent Master Capture Video for uninterrupted AI inference */}
      <video
        ref={proctoringState.masterVideoRef}
        autoPlay
        muted
        playsInline
        style={{
          position: 'fixed',
          top: -9999,
          left: -9999,
          width: 640,
          height: 360,
          opacity: 0,
          pointerEvents: 'none',
          zIndex: -1
        }}
      />

      {/* Subtle Developer Mode Toggle in Footer when on Home */}
      {currentView === 'home' && (
        <footer className="home-footer-dev">
          <button className="dev-toggle-btn" onClick={() => setCurrentView('debug')}>
            <Sliders size={14} />
            <span>Developer Debug Console</span>
          </button>
        </footer>
      )}
    </div>
  );
}

export default App;
