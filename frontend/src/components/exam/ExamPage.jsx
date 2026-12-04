import React, { useState, useEffect, useRef } from 'react';
import { 
  ShieldCheck, 
  ShieldAlert,
  AlertTriangle, 
  Smartphone, 
  Users, 
  Clock, 
  Send, 
  ChevronLeft, 
  ChevronRight, 
  Eye, 
  Maximize2, 
  Minimize2, 
  CheckCircle2, 
  Video,
  Award,
  PenTool,
  FileText,
  X
} from 'lucide-react';
import { installBrowserIntegrity } from '../../services/browserIntegrity';

const DEMO_QUESTIONS = [
  {
    id: 1,
    type: 'multiple_choice',
    title: 'Data Structures & Algorithms',
    question: 'What is the average time complexity of searching for an element in a balanced Binary Search Tree (BST)?',
    options: [
      { key: 'A', text: 'O(1)' },
      { key: 'B', text: 'O(log n)' },
      { key: 'C', text: 'O(n)' },
      { key: 'D', text: 'O(n log n)' },
    ],
    correctAnswer: 'B',
  },
  {
    id: 2,
    type: 'multiple_choice',
    title: 'Networking & Web Protocols',
    question: 'Which HTTP response status code indicates that the client request lacks valid authentication credentials?',
    options: [
      { key: 'A', text: '400 Bad Request' },
      { key: 'B', text: '401 Unauthorized' },
      { key: 'C', text: '403 Forbidden' },
      { key: 'D', text: '404 Not Found' },
    ],
    correctAnswer: 'B',
  },
  {
    id: 3,
    type: 'multiple_choice',
    title: 'Modern Web Architecture (React)',
    question: 'In React 18+, which Hook is primarily used for handling asynchronous side-effects such as subscriptions and API requests?',
    options: [
      { key: 'A', text: 'useState' },
      { key: 'B', text: 'useContext' },
      { key: 'C', text: 'useEffect' },
      { key: 'D', text: 'useReducer' },
    ],
    correctAnswer: 'C',
  },
  {
    id: 4,
    type: 'multiple_choice',
    title: 'Distributed Systems & Databases',
    question: 'According to the CAP Theorem, which three properties cannot all be simultaneously guaranteed in an asynchronous network?',
    options: [
      { key: 'A', text: 'Consistency, Availability, Partition Tolerance' },
      { key: 'B', text: 'Concurrency, Atomicity, Performance' },
      { key: 'C', text: 'Capacity, Accuracy, Persistence' },
      { key: 'D', text: 'Caching, Authorization, Privacy' },
    ],
    correctAnswer: 'A',
  },
  {
    id: 5,
    type: 'multiple_choice',
    title: 'Database Indexing',
    question: 'Which index data structure is standard in relational databases (such as PostgreSQL & MySQL InnoDB) for fast range queries?',
    options: [
      { key: 'A', text: 'Hash Index' },
      { key: 'B', text: 'B-Tree / B+ Tree' },
      { key: 'C', text: 'Doubly Linked List' },
      { key: 'D', text: 'Bloom Filter' },
    ],
    correctAnswer: 'B',
  },
  {
    id: 6,
    type: 'descriptive',
    minWords: 25,
    title: 'Distributed Architecture (Descriptive)',
    question: 'Compare horizontal and vertical scaling for relational and distributed databases. Under what operational load, data volume, and query patterns should an architecture transition from read-replicas to distributed sharding?',
    placeholder: 'Explain the core architectural differences, trade-offs (latency, consistency, operational overhead), and the trigger criteria for migrating to sharding...',
  },
  {
    id: 7,
    type: 'descriptive',
    minWords: 25,
    title: 'Proctoring Security & Anti-Cheat (Descriptive)',
    question: 'Describe three common client-side tampering vectors in web-based examination proctoring (e.g., virtual webcam injection, secondary HDMI mirroring, headless browser automation) and explain technical countermeasures to detect and mitigate them.',
    placeholder: 'Detail the attack vectors and technical mitigations (MediaStream track verification, multi-display constraints, focus and WebGL fingerprint checks)...',
  },
  {
    id: 8,
    type: 'descriptive',
    minWords: 25,
    title: 'Concurrency & Event Loop (Descriptive)',
    question: 'Explain how the JavaScript / Node.js Event Loop manages microtask queues (Promises, queueMicrotask) vs macrotask phases (Timers, I/O polling, check). How does microtask starvation occur, and how can heavy CPU computation be scheduled without freezing browser frames?',
    placeholder: 'Analyze microtask execution priority, event loop tick phases, starvation scenarios, and non-blocking scheduling patterns (Web Workers, chunked setTimeout, scheduler.yield)...',
  },
];

export function ExamPage({ proctoringState, onSubmitExam, onExit }) {
  const {
    mediaStream,
    isProctoring,
    startProctoringDirectly,
    attentionScore,
    confidenceScore,
    status,
    alerts,
    phoneCount,
    phoneDetected,
    voiceDetected,
    noiseDetected,
    audioStatus,
    proctoringWarning,
    faceCount,
    behavioralSignals,
    videoRef,
    overlayCanvasRef,
    stopCamera,
    socketRef,
    sessionId
  } = proctoringState;

  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState({});
  const [secondsElapsed, setSecondsElapsed] = useState(0);
  const [isPipMinimized, setIsPipMinimized] = useState(false);
  const [isConfirmSubmitOpen, setIsConfirmSubmitOpen] = useState(false);

  // Fullscreen and Security Alert State
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const [securityToast, setSecurityToast] = useState(null);

  // Active warning banner state with smooth auto-dismiss and fade-out
  const [activeWarning, setActiveWarning] = useState(null);
  const [isWarningFading, setIsWarningFading] = useState(false);
  const warningTimerRef = useRef(null);
  const fadeTimerRef = useRef(null);
  const lastActiveMsgRef = useRef(null);
  const dismissedTimeRef = useRef({});

  useEffect(() => {
    let msg = null;
    if (phoneDetected) {
      msg = 'VIOLATION WARNING: Wireless mobile device detected in camera view!';
    } else if (faceCount > 1) {
      msg = 'SECURITY ALERT: Multiple people detected in view! Please ensure you are alone.';
    } else if (faceCount === 0) {
      msg = 'WARNING: No candidate face visible in camera!';
    } else if (voiceDetected) {
      msg = 'AUDIO WARNING: Background voice or conversation detected in exam room!';
    } else if (noiseDetected) {
      msg = 'AUDIO WARNING: High background noise detected in exam room!';
    } else if (proctoringWarning) {
      msg = proctoringWarning;
    }

    if (msg) {
      const now = Date.now();
      const lastDismissed = dismissedTimeRef.current[msg] || 0;
      // Trigger if new message or if 5s cooldown has passed since last auto-dismissal
      if (msg !== lastActiveMsgRef.current && (now - lastDismissed > 5000)) {
        lastActiveMsgRef.current = msg;
        if (warningTimerRef.current) clearTimeout(warningTimerRef.current);
        if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);

        setActiveWarning(msg);
        setIsWarningFading(false);

        // Auto fade-out after 3.8 seconds so the alert never gets stuck
        warningTimerRef.current = setTimeout(() => {
          setIsWarningFading(true);
          fadeTimerRef.current = setTimeout(() => {
            setActiveWarning(null);
            setIsWarningFading(false);
            dismissedTimeRef.current[msg] = Date.now();
            lastActiveMsgRef.current = null;
          }, 500);
        }, 3800);
      }
    } else {
      // Violation condition cleared (e.g. speech ended, phone removed)
      lastActiveMsgRef.current = null;
      if (warningTimerRef.current) {
        clearTimeout(warningTimerRef.current);
        warningTimerRef.current = null;
      }
      setIsWarningFading(true);
      fadeTimerRef.current = setTimeout(() => {
        setActiveWarning(null);
        setIsWarningFading(false);
      }, 400);
    }

    return () => {
      if (warningTimerRef.current) clearTimeout(warningTimerRef.current);
      if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
    };
  }, [phoneDetected, faceCount, voiceDetected, noiseDetected, proctoringWarning]);

  const handleDismissWarning = () => {
    if (warningTimerRef.current) clearTimeout(warningTimerRef.current);
    if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
    if (activeWarning) {
      dismissedTimeRef.current[activeWarning] = Date.now();
    }
    lastActiveMsgRef.current = null;
    setIsWarningFading(true);
    fadeTimerRef.current = setTimeout(() => {
      setActiveWarning(null);
      setIsWarningFading(false);
    }, 300);
  };

  // Session telemetry accumulation
  const attentionHistoryRef = useRef([]);
  const violationCountsRef = useRef({ phones: 0, multiPeople: 0, distracted: 0 });
  const isSubmittingRef = useRef(false);

  // Reset session telemetry and flag accumulation on mount so exam starts strictly at 0
  useEffect(() => {
    attentionHistoryRef.current = [];
    violationCountsRef.current = { phones: 0, multiPeople: 0, distracted: 0 };
    isSubmittingRef.current = false;
  }, []);

  // Request native fullscreen helper
  const requestFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        if (document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
        } else if (document.documentElement.webkitRequestFullscreen) {
          await document.documentElement.webkitRequestFullscreen();
        } else if (document.documentElement.msRequestFullscreen) {
          await document.documentElement.msRequestFullscreen();
        }
      }
      setIsFullscreen(true);
    } catch (e) {
      console.warn('Native fullscreen request error:', e.message);
    }
  };

  // Ensure fullscreen on component mount
  useEffect(() => {
    if (!document.fullscreenElement) {
      requestFullscreen();
    }
  }, []);

  // Listen to fullscreen changes to trigger lockdown modal if candidate exits
  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Install strict keyboard lockdown & restricted shortcut interceptor
  useEffect(() => {
    const cleanup = installBrowserIntegrity({
      sessionId,
      emit: (event) => {
        if (socketRef?.current?.connected) {
          socketRef.current.emit('browser_event', event);
        }
      },
      onWarning: (msg) => {
        setSecurityToast(msg);
      }
    });
    return cleanup;
  }, [sessionId, socketRef]);

  // Auto-dismiss security toast after 3.5 seconds
  useEffect(() => {
    if (!securityToast) return;
    const t = setTimeout(() => setSecurityToast(null), 3500);
    return () => clearTimeout(t);
  }, [securityToast]);

  // Ensure proctoring streaming is active when ExamPage is mounted
  useEffect(() => {
    if (!isProctoring && startProctoringDirectly) {
      startProctoringDirectly();
    }
  }, [isProctoring, startProctoringDirectly]);

  // Sync mediaStream to proctoring video element for frame capture
  useEffect(() => {
    const video = videoRef.current;
    if (video && mediaStream) {
      if (video.srcObject !== mediaStream) {
        video.srcObject = mediaStream;
      }
      video.play().catch(() => {});
    }
  }, [mediaStream, videoRef]);

  // Notify backend proctoring engine about question context (descriptive vs multiple choice)
  useEffect(() => {
    const q = DEMO_QUESTIONS[currentQuestionIndex];
    if (socketRef?.current?.connected && q) {
      socketRef.current.emit('set_context', {
        session_id: sessionId,
        question_id: q.id,
        question_type: q.type || 'multiple_choice'
      });
    }
  }, [currentQuestionIndex, socketRef, sessionId]);

  // Session timer
  useEffect(() => {
    const timer = setInterval(() => {
      setSecondsElapsed((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Accumulate telemetry
  useEffect(() => {
    if (typeof attentionScore === 'number' && attentionScore > 0) {
      attentionHistoryRef.current.push(attentionScore);
    }
    if (phoneDetected || phoneCount > 0) {
      violationCountsRef.current.phones += 1;
    }
    if (faceCount > 1) {
      violationCountsRef.current.multiPeople += 1;
    }
    if (status === 'DISTRACTED') {
      violationCountsRef.current.distracted += 1;
    }
  }, [attentionScore, phoneDetected, phoneCount, faceCount, status]);

  const formatTimer = (totalSeconds) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const handleSelectOption = (questionId, optionKey) => {
    setAnswers((prev) => ({
      ...prev,
      [questionId]: optionKey,
    }));
  };

  const handleTextAnswer = (questionId, text) => {
    setAnswers((prev) => ({
      ...prev,
      [questionId]: text,
    }));
  };

  const answeredCount = Object.keys(answers).filter(k => {
    const ans = answers[k];
    return typeof ans === 'string' && ans.trim().length > 0;
  }).length;

  const currentQ = DEMO_QUESTIONS[currentQuestionIndex];

  // Submit assessment and compile full proctoring summary
  const handleSubmit = () => {
    isSubmittingRef.current = true;
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    const scores = attentionHistoryRef.current;
    const avgAttention = scores.length
      ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
      : 88;

    // Calculate multiple-choice question score
    const mcQuestions = DEMO_QUESTIONS.filter(q => q.type === 'multiple_choice');
    let correctAnswersCount = 0;
    mcQuestions.forEach((q) => {
      if (answers[q.id] === q.correctAnswer) {
        correctAnswersCount += 1;
      }
    });

    // Compile descriptive question responses
    const descriptiveResponses = DEMO_QUESTIONS
      .filter(q => q.type === 'descriptive')
      .map(q => {
        const text = answers[q.id] || '';
        const words = text.trim().split(/\s+/).filter(Boolean).length;
        return {
          id: q.id,
          title: q.title,
          question: q.question,
          answer: text || '(No written answer provided)',
          wordCount: words,
          meetsCriteria: words >= (q.minWords || 25),
        };
      });

    const descriptiveAnswered = descriptiveResponses.filter(r => r.wordCount > 0).length;

    // Assessment Score calculation (combined MCQ + descriptive completion)
    const mcScore = (correctAnswersCount / mcQuestions.length) * 70;
    const descScore = (descriptiveAnswered / descriptiveResponses.length) * 30;
    const examScorePercent = Math.round(mcScore + descScore);

    // Compute proctoring integrity score
    let integrityScore = 100;
    if (violationCountsRef.current.phones > 0) integrityScore -= 30;
    if (violationCountsRef.current.multiPeople > 0) integrityScore -= 20;
    if (avgAttention < 70) integrityScore -= 15;
    if (violationCountsRef.current.distracted > 10) integrityScore -= 15;
    integrityScore = Math.max(10, Math.min(100, integrityScore));

    let verdict = 'VERIFIED INTEGRITY';
    if (integrityScore < 60) {
      verdict = 'INTEGRITY FLAGGED';
    } else if (integrityScore < 80) {
      verdict = 'CAUTION - IRREGULARITIES NOTED';
    }

    const summary = {
      durationSeconds: secondsElapsed,
      integrityScore,
      verdict,
      avgAttention,
      avgEyeContact: behavioralSignals?.eyeContact ? Math.round(behavioralSignals.eyeContact) : 85,
      headStability: behavioralSignals?.headStability ? Math.round(behavioralSignals.headStability) : 92,
      phoneViolations: violationCountsRef.current.phones,
      multiPeopleViolations: violationCountsRef.current.multiPeople,
      distractedViolations: violationCountsRef.current.distracted,
      answeredCount,
      totalQuestions: DEMO_QUESTIONS.length,
      correctAnswersCount,
      mcQuestionsCount: mcQuestions.length,
      descriptiveResponses,
      descriptiveAnswered,
      examScorePercent,
      alertsLog: alerts,
      flagScore: proctoringState?.rawPayload?.flag_score ?? 0.0,
      flagTier: proctoringState?.rawPayload?.flag_tier ?? 'clean',
      flagTierLabel: proctoringState?.rawPayload?.flag_tier_label ?? 'Verified Clean',
      flagBreakdown: proctoringState?.rawPayload?.flag_breakdown ?? {},
      flagEvents: proctoringState?.rawPayload?.flag_events ?? [],
    };

    if (onSubmitExam) {
      onSubmitExam(summary);
    }
  };

  const currentWordsCount = (answers[currentQ.id] || '').trim().split(/\s+/).filter(Boolean).length;

  return (
    <div className="exam-fullscreen-container">
      {/* =========================================================================
          I. TOP TELEMETRY STATUS BAR
          ========================================================================= */}
      <header className="exam-telemetry-header">
        <div className="exam-top-left">
          <div className="exam-brand-badge">
            <ShieldCheck size={18} className="text-primary" />
            <span className="exam-title font-bold">AI Secure Exam Environment</span>
          </div>
          <span className="exam-status-tag stream-active">
            <span className="pulse-beacon" /> STREAMING
          </span>
        </div>

        {/* Live Proctoring Metrics */}
        <div className="exam-telemetry-cluster">
          {/* Attention Score */}
          <div className="telemetry-pill">
            <span className="telemetry-pill-label">Attention</span>
            <span className={`telemetry-pill-value font-mono ${attentionScore < 50 ? 'text-warning' : 'text-success'}`}>
              {attentionScore}%
            </span>
          </div>

          {/* Eye Contact */}
          <div className="telemetry-pill">
            <span className="telemetry-pill-label">Eye Contact</span>
            <span className="telemetry-pill-value">
              {typeof behavioralSignals?.eyeContact === 'number'
                ? `${Math.round(behavioralSignals.eyeContact)}%`
                : '--'}
            </span>
          </div>

          {/* Head Pose Pitch / Yaw */}
          <div className="telemetry-pill">
            <span className="telemetry-pill-label">Head Pose</span>
            <span className="telemetry-pill-value">
              {typeof behavioralSignals?.headPitch === 'number' && typeof behavioralSignals?.headYaw === 'number'
                ? `${behavioralSignals.headPitch.toFixed(0)}° / ${behavioralSignals.headYaw.toFixed(0)}°`
                : '0° / 0°'}
            </span>
          </div>

          {/* Violations Pill (Phone / Multi-people) */}
          <div className={`telemetry-pill ${phoneDetected || faceCount > 1 ? 'pill-alert-active' : ''}`}>
            <span className="telemetry-pill-label">Integrity Status</span>
            <span className="telemetry-pill-value">
              {phoneDetected ? '⚠️ Phone Detected' : faceCount > 1 ? '⚠️ Multiple Faces' : 'Clear'}
            </span>
          </div>

          {/* Audio / Room Noise Status */}
          <div className={`telemetry-pill ${voiceDetected ? 'pill-alert-active' : noiseDetected ? 'pill-warning-active' : ''}`}>
            <span className="telemetry-pill-label">Audio Monitor</span>
            <span className="telemetry-pill-value">
              {voiceDetected ? '🎙️ Voice Detected' : noiseDetected ? '🔊 Noise' : 'Quiet'}
            </span>
          </div>

          {/* Explainable Flag Risk Tier */}
          <div className={`telemetry-pill ${proctoringState?.rawPayload?.flag_tier === 'high_risk' ? 'pill-alert-active' : proctoringState?.rawPayload?.flag_tier === 'review_recommended' ? 'pill-warning-active' : ''}`}>
            <span className="telemetry-pill-label">Risk Tier</span>
            <span className="telemetry-pill-value font-mono">
              {proctoringState?.rawPayload?.flag_score !== undefined
                ? `${proctoringState.rawPayload.flag_score} pts (${proctoringState.rawPayload.flag_tier_label || 'Clean'})`
                : '0.0 pts (Clean)'}
            </span>
          </div>

          {/* Exam Timer */}
          <div className="telemetry-pill timer-pill">
            <Clock size={14} className="text-muted" />
            <span className="telemetry-pill-value font-mono">{formatTimer(secondsElapsed)}</span>
          </div>
        </div>

        {/* IV. TOP RIGHT: SUBMIT EXAM BUTTON */}
        <div className="exam-top-right">
          <button
            className="btn btn-success btn-glow btn-submit-exam"
            onClick={() => setIsConfirmSubmitOpen(true)}
            title="Complete & Submit Exam"
          >
            <Send size={16} />
            <span>Submit Exam</span>
          </button>
        </div>
      </header>

      {/* Real-time Alert Warning Ribbon with smooth auto-fade and dismiss */}
      {activeWarning && (
        <div className={`exam-alert-banner ${isWarningFading ? 'banner-fading' : ''}`}>
          <AlertTriangle size={18} />
          <span>{activeWarning}</span>
          <button 
            type="button" 
            className="exam-alert-dismiss" 
            onClick={handleDismissWarning}
            title="Dismiss warning"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* =========================================================================
          II. MAIN CONTENT: QUESTIONS AREA
          ========================================================================= */}
      <main className="exam-main-content">
        <div className="exam-content-wrapper">
          {/* Question Stepper / Navigator Bar */}
          <div className="exam-stepper-bar">
            <div className="stepper-title">
              <span>Questions Progress</span>
              <span className="stepper-count">
                {answeredCount} of {DEMO_QUESTIONS.length} Completed
              </span>
            </div>
            <div className="stepper-buttons">
              {DEMO_QUESTIONS.map((q, idx) => {
                const isAnswered = answers[q.id] && answers[q.id].toString().trim().length > 0;
                return (
                  <button
                    key={q.id}
                    className={`stepper-btn ${idx === currentQuestionIndex ? 'stepper-current' : ''} ${isAnswered ? 'stepper-answered' : ''}`}
                    onClick={() => setCurrentQuestionIndex(idx)}
                    title={`Question ${q.id}: ${q.type === 'descriptive' ? 'Written Response' : 'Multiple Choice'}`}
                  >
                    <span>{q.id}</span>
                    {q.type === 'descriptive' && <span className="stepper-type-dot" title="Descriptive question" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Question Card */}
          <div className="exam-question-card">
            <div className="question-header">
              <span className="question-category-tag">
                {currentQ.type === 'descriptive' ? (
                  <span className="flex items-center gap-1">
                    <PenTool size={13} /> {currentQ.title}
                  </span>
                ) : (
                  currentQ.title
                )}
              </span>
              <span className="question-index-tag">
                Question {currentQuestionIndex + 1} of {DEMO_QUESTIONS.length} ({currentQ.type === 'descriptive' ? 'Descriptive / Written' : 'Multiple Choice'})
              </span>
            </div>

            <h2 className="question-text">{currentQ.question}</h2>

            {/* A. Descriptive Written Response Area */}
            {currentQ.type === 'descriptive' ? (
              <div className="exam-descriptive-container">
                <div className="descriptive-instructions">
                  <PenTool size={15} className="text-primary" />
                  <span>
                    Compose your detailed written answer below. Explain architectural concepts, trade-offs, and criteria. Minimum recommended:{' '}
                    <strong>{currentQ.minWords || 25} words</strong>. (Direct pasting is restricted to ensure original composition).
                  </span>
                </div>

                <textarea
                  className="exam-descriptive-textarea"
                  rows={9}
                  placeholder={currentQ.placeholder || 'Type your detailed answer or code analysis here...'}
                  value={answers[currentQ.id] || ''}
                  onChange={(e) => handleTextAnswer(currentQ.id, e.target.value)}
                  onPaste={(e) => {
                    e.preventDefault();
                    setSecurityToast('Pasting is restricted to maintain exam authenticity. Please type your answer directly.');
                  }}
                />

                <div className="descriptive-stats-bar">
                  <div className="word-count-badge">
                    <span>Words: </span>
                    <strong className={currentWordsCount >= (currentQ.minWords || 25) ? 'text-success' : 'text-warning'}>
                      {currentWordsCount}
                    </strong>
                    <span> / {currentQ.minWords || 25} recommended</span>
                    {currentWordsCount >= (currentQ.minWords || 25) && (
                      <CheckCircle2 size={14} className="text-success inline-icon ml-1" />
                    )}
                  </div>
                  <div className="char-count-tag">
                    {(answers[currentQ.id] || '').length} characters
                  </div>
                </div>
              </div>
            ) : (
              /* B. Multiple Choice Options List */
              <div className="question-options-list">
                {currentQ.options.map((opt) => {
                  const isSelected = answers[currentQ.id] === opt.key;
                  return (
                    <label
                      key={opt.key}
                      className={`option-card ${isSelected ? 'option-selected' : ''}`}
                      onClick={() => handleSelectOption(currentQ.id, opt.key)}
                    >
                      <div className="option-indicator">
                        <span className="option-key">{opt.key}</span>
                      </div>
                      <span className="option-text">{opt.text}</span>
                      {isSelected && <CheckCircle2 size={18} className="option-check-icon" />}
                    </label>
                  );
                })}
              </div>
            )}

            {/* Question Navigation Footer */}
            <div className="question-nav-footer">
              <button
                className="btn btn-secondary"
                disabled={currentQuestionIndex === 0}
                onClick={() => setCurrentQuestionIndex((prev) => prev - 1)}
              >
                <ChevronLeft size={16} />
                <span>Previous</span>
              </button>

              <div className="question-nav-middle">
                {answers[currentQ.id] && answers[currentQ.id].toString().trim().length > 0 ? (
                  <span className="status-saved-tag">
                    <CheckCircle2 size={14} className="text-success" />
                    <span>Response saved</span>
                  </span>
                ) : (
                  <span className="status-pending-tag">Unanswered</span>
                )}
              </div>

              {currentQuestionIndex < DEMO_QUESTIONS.length - 1 ? (
                <button
                  className="btn btn-primary"
                  onClick={() => setCurrentQuestionIndex((prev) => prev + 1)}
                >
                  <span>Next</span>
                  <ChevronRight size={16} />
                </button>
              ) : (
                <button
                  className="btn btn-success btn-glow"
                  onClick={() => setIsConfirmSubmitOpen(true)}
                >
                  <Send size={16} />
                  <span>Review & Submit</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* =========================================================================
          III. BOTTOM RIGHT CORNER: PICTURE-IN-PICTURE MINIMAL CAMERA VIEW
          ========================================================================= */}
      <aside className={`exam-pip-camera-view ${isPipMinimized ? 'pip-minimized' : ''} ${phoneDetected || faceCount > 1 ? 'pip-alert' : status === 'FOCUSED' ? 'pip-focused' : ''}`}>
        <div className="pip-header">
          <div className="pip-title-group">
            <span className="pip-recording-dot" />
            <span className="pip-title">LIVE PROCTOR</span>
          </div>
          <button
            className="pip-minimize-btn"
            onClick={() => setIsPipMinimized((prev) => !prev)}
            title={isPipMinimized ? 'Expand Camera View' : 'Minimize View'}
          >
            {isPipMinimized ? <Maximize2 size={14} /> : <Minimize2 size={14} />}
          </button>
        </div>

        <div className="pip-video-container" style={{ display: isPipMinimized ? 'none' : 'block' }}>
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className="pip-video-element"
          />
          {/* Real-time overlay status badge */}
          <div className="pip-status-overlay">
            <span className={`pip-status-tag ${status === 'FOCUSED' ? 'pip-tag-focused' : 'pip-tag-warning'}`}>
              {status || 'STREAMING'}
            </span>
          </div>
        </div>
      </aside>

      {/* =========================================================================
          IV. FULLSCREEN LOCKDOWN OVERLAY (IF EXITED)
          ========================================================================= */}
      {!isFullscreen && !isSubmittingRef.current && (
        <div className="exam-lockdown-overlay">
          <div className="lockdown-modal-card">
            <div className="lockdown-icon-wrap">
              <AlertTriangle size={36} className="text-warning" />
            </div>
            <h2 className="lockdown-title">Fullscreen Required</h2>
            <p className="lockdown-desc">
              This examination is running under active proctoring lockdown. Fullscreen mode is required to maintain assessment integrity and prevent external window access.
            </p>
            <div className="lockdown-notice-box">
              <span>⚠️ Notice: Leaving fullscreen has been logged in your proctoring audit trail.</span>
            </div>
            <button className="btn btn-primary btn-lg btn-glow" onClick={requestFullscreen}>
              <Maximize2 size={18} />
              <span>Resume Fullscreen Mode</span>
            </button>
          </div>
        </div>
      )}

      {/* Security Toast Notification for restricted keys / shortcuts */}
      {securityToast && (
        <div className="exam-security-toast">
          <ShieldAlert size={18} className="toast-icon text-warning" />
          <span className="toast-message">{securityToast}</span>
        </div>
      )}

      {/* Submit Confirmation Dialog */}
      {isConfirmSubmitOpen && (
        <div className="modal-backdrop modal-submit-confirmation">
          <div className="modal-card confirm-submit-card">
            <div className="modal-header">
              <div className="modal-title-group">
                <div className="modal-icon-badge">
                  <Award size={24} />
                </div>
                <div>
                  <h3 className="modal-title">Confirm Exam Submission</h3>
                  <p className="modal-subtitle">
                    Progress: <strong>{answeredCount}</strong> of <strong>{DEMO_QUESTIONS.length}</strong> questions answered
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setIsConfirmSubmitOpen(false)}
                title="Cancel and continue exam"
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-body">
              {answeredCount < DEMO_QUESTIONS.length ? (
                <div className="warning-notice">
                  <AlertTriangle size={20} className="text-warning flex-shrink-0" />
                  <div>
                    <strong>Unanswered Questions Remaining</strong>
                    <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.84rem', opacity: 0.9 }}>
                      You have {DEMO_QUESTIONS.length - answeredCount} unanswered question(s). You can go back to complete them or submit now.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="success-notice">
                  <CheckCircle2 size={18} className="text-success flex-shrink-0" />
                  <span>All questions answered! Ready to generate your final evaluation score report.</span>
                </div>
              )}
              <p className="confirm-text">
                Submitting will conclude your live proctoring session, compute your behavioral attention telemetry, and redirect you to your verified score certificate.
              </p>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setIsConfirmSubmitOpen(false)}
              >
                <ChevronLeft size={16} />
                <span>Back to Questions</span>
              </button>
              <button
                type="button"
                className="btn btn-success btn-glow"
                onClick={() => {
                  setIsConfirmSubmitOpen(false);
                  handleSubmit();
                }}
              >
                <Send size={16} />
                <span>Confirm & View Score</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
