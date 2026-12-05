import { useState, useRef, useEffect, useCallback } from 'react';
import { calibrateProctoring, resetProctoringCalibration, startProctoringStream, sendProctoringFrame } from '../services/proctoringApi';
import { io } from 'socket.io-client';
import { installBrowserIntegrity } from '../services/browserIntegrity';

// Lightweight 16-bit PCM Mono WAV Encoder for cross-browser acoustic streaming
function encodeWAVBlob(samples, sampleRate = 16000) {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  function writeString(view, offset, string) {
    for (let i = 0; i < string.length; i++) {
      view.setUint8(offset + i, string.charCodeAt(i));
    }
  }

  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // 1 channel (mono)
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate (sr * 1 * 16 / 8)
  view.setUint16(32, 2, true); // Block align (1 * 16 / 8)
  view.setUint16(34, 16, true); // 16-bit
  writeString(view, 36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export function useProctoring(proctoringUrl, sessionId) {
  const [cameraActive, setCameraActive] = useState(false);
  const [mediaStream, setMediaStream] = useState(null);
  const [isProctoring, setIsProctoring] = useState(false);
  const [isCalibrating, setIsCalibrating] = useState(false);
  const [calibrationStatus, setCalibrationStatus] = useState('');
  const [calibrationBaseline, setCalibrationBaseline] = useState(() => {
    try {
      const stored = localStorage.getItem('proctoring_calibrated_baseline');
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });
  const [calibrationTarget, setCalibrationTarget] = useState('center');
  const [status, setStatus] = useState('STANDBY');
  const [attentionScore, setAttentionScore] = useState(0);
  const [confidenceScore, setConfidenceScore] = useState(0);
  const [faceCount, setFaceCount] = useState(0);
  const [phoneCount, setPhoneCount] = useState(0);
  const [phoneDetected, setPhoneDetected] = useState(false);
  const [proctoringWarning, setProctoringWarning] = useState('');
  const [alerts, setAlerts] = useState([]);
  const [behavioralSignals, setBehavioralSignals] = useState({});
  const [rawPayload, setRawPayload] = useState(null);
  const [fps, setFps] = useState(0);
  const [latency, setLatency] = useState(0);
  const [useSocket, setUseSocket] = useState(true);
  const [socketConnected, setSocketConnected] = useState(false);
  const [voiceDetected, setVoiceDetected] = useState(false);
  const [noiseDetected, setNoiseDetected] = useState(false);
  const [audioStatus, setAudioStatus] = useState('QUIET');
  const [guideStatus, setGuideStatus] = useState({
    aligned: false,
    face_inside: false,
    eyes_inside: false,
    code: 'INITIALIZING',
    message: 'Align face and eyes inside the center square'
  });

  const videoRef = useRef(null);
  const masterVideoRef = useRef(null);
  const overlayCanvasRef = useRef(null);
  const captureCanvasRef = useRef(null);
  const streamRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const audioContextRef = useRef(null);
  const audioProcessorRef = useRef(null);
  const audioSourceRef = useRef(null);
  const audioGainRef = useRef(null);
  const calibIntervalRef = useRef(null);
  const proctorIntervalRef = useRef(null);
  const previewIntervalRef = useRef(null);
  const socketRef = useRef(null);
  const frameCountRef = useRef(0);
  const lastFpsTimeRef = useRef(Date.now());
  const isProctoringRef = useRef(false);
  const isCalibratingRef = useRef(false);
  const handleFrameResponseRef = useRef(null);
  const isProcessingRef = useRef(false);
  const lastSendTimeRef = useRef(0);
  const proctoringFullscreenRef = useRef(false);

  isProctoringRef.current = isProctoring;
  isCalibratingRef.current = isCalibrating;

  // Clean up on unmount
  useEffect(() => {
    return () => {
      if (calibIntervalRef.current) clearInterval(calibIntervalRef.current);
      if (proctorIntervalRef.current) clearInterval(proctorIntervalRef.current);
      if (previewIntervalRef.current) clearInterval(previewIntervalRef.current);
      if (streamRef.current) streamRef.current.getTracks().forEach(t => t.stop());
      if (socketRef.current) socketRef.current.disconnect();
      if (audioProcessorRef.current) {
        try { audioProcessorRef.current.disconnect(); } catch (e) {}
        audioProcessorRef.current = null;
      }
      if (audioSourceRef.current) {
        try { audioSourceRef.current.disconnect(); } catch (e) {}
        audioSourceRef.current = null;
      }
      if (audioGainRef.current) {
        try { audioGainRef.current.disconnect(); } catch (e) {}
        audioGainRef.current = null;
      }
      if (audioContextRef.current) {
        try { if (audioContextRef.current.state !== 'closed') audioContextRef.current.close(); } catch (e) {}
        audioContextRef.current = null;
      }
    };
  }, []);

  // Draw bounding boxes on overlay canvas
  const drawOverlay = useCallback((detections, frameWidth = 640, frameHeight = 360) => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!detections) return;

    const scaleX = canvas.width / frameWidth;
    const scaleY = canvas.height / frameHeight;

    // Face boxes (green)
    if (detections.faces && detections.faces.length > 0) {
      detections.faces.forEach((box, i) => {
        const [x1, y1, x2, y2] = box;
        const bx = x1 * scaleX;
        const by = y1 * scaleY;
        const bw = (x2 - x1) * scaleX;
        const bh = (y2 - y1) * scaleY;

        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 3;
        ctx.strokeRect(bx, by, bw, bh);

        ctx.fillStyle = 'rgba(16, 185, 129, 0.85)';
        ctx.fillRect(bx, Math.max(0, by - 22), 80, 22);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 12px Inter, sans-serif';
        ctx.fillText(`Face #${i + 1}`, bx + 6, Math.max(16, by - 6));
      });
    }

    // Phone boxes (pulsing red)
    if (detections.phones && detections.phones.length > 0) {
      detections.phones.forEach((box) => {
        const [x1, y1, x2, y2] = box;
        const bx = x1 * scaleX;
        const by = y1 * scaleY;
        const bw = (x2 - x1) * scaleX;
        const bh = (y2 - y1) * scaleY;

        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 4;
        ctx.strokeRect(bx, by, bw, bh);

        ctx.fillStyle = 'rgba(239, 68, 68, 0.25)';
        ctx.fillRect(bx, by, bw, bh);

        ctx.fillStyle = 'rgba(239, 68, 68, 0.9)';
        ctx.fillRect(bx, Math.max(0, by - 24), 140, 24);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 12px Inter, sans-serif';
        ctx.fillText('⚠️ PHONE DETECTED', bx + 6, Math.max(17, by - 7));
      });
    }
  }, []);

  // Process backend response
  const handleFrameResponse = useCallback((data) => {
    if (!data) return;
    setRawPayload(data);

    const st = data.status || 'STREAMING';
    setStatus(st);
    if (data.ok === false) {
      setCalibrationStatus(data.error || 'Frame processing failed');
      return;
    }

    // Update real-time guide alignment
    if (data.guide) {
      setGuideStatus(data.guide);
    } else if (data.calibration?.guide_aligned !== undefined) {
      setGuideStatus({
        aligned: Boolean(data.calibration.guide_aligned),
        face_inside: Boolean(data.calibration.guide_aligned),
        eyes_inside: Boolean(data.calibration.guide_aligned),
        code: data.calibration.code || 'CALIBRATING',
        message: data.calibration.message || ''
      });
    }

    if (st.includes('CALIBRATING') || st.includes('VERIFYING')) {
      const message = data.calibration?.message;
      if (data.calibration?.target) {
        setCalibrationTarget(data.calibration.target);
      }
      const validFrames = data.calibration?.valid_frames;
      const requiredFrames = data.calibration?.required_frames || 20;
      const clampedFrames = Number.isInteger(validFrames) ? Math.min(requiredFrames, Math.max(0, validFrames)) : 0;
      const progress = Number.isInteger(validFrames)
        ? `CALIBRATING ${clampedFrames}/${requiredFrames}`
        : st;
      setCalibrationStatus(
        message && data.calibration?.code !== 'ACCEPTED'
          ? `${progress} - ${message}`
          : progress
      );
    } else if (isCalibratingRef.current && (st === 'CALIBRATED' || st.startsWith('CALIBRATED') || data.calibration?.status === 'CALIBRATION_APPROVED' || data.baseline)) {
      setCalibrationStatus('CALIBRATED');
      setCalibrationTarget('center');
      setIsCalibrating(false);
      isCalibratingRef.current = false;
      if (data.baseline) {
        setCalibrationBaseline(data.baseline);
        try {
          localStorage.setItem('proctoring_calibrated_baseline', JSON.stringify(data.baseline));
          if (data.calibration) {
            localStorage.setItem('proctoring_calibration_data', JSON.stringify(data.calibration));
          }
        } catch (e) {
          console.warn('Failed to save calibration to localStorage', e);
        }
      }
      // Cleanly stop calibration frame loop immediately
      if (calibIntervalRef.current) {
        clearInterval(calibIntervalRef.current);
        calibIntervalRef.current = null;
      }
    }

    const att = typeof data.score === 'number' ? Math.round(data.score * 100) : 0;
    setAttentionScore(att);

    const conf = typeof data.confidence_score === 'number' ? Math.round(data.confidence_score) : 0;
    setConfidenceScore(conf);

    const faces = data.face_count ?? (data.detections?.faces?.length || 0);
    setFaceCount(faces);

    const phones = data.phone_count ?? (data.detections?.phones?.length || 0);
    setPhoneCount(phones);
    setPhoneDetected(Boolean(data.phone_detected || phones > 0));

    if (data.warning) {
      setProctoringWarning(data.warning);
    } else {
      setProctoringWarning('');
    }

    // Alerts: only accumulate during active proctoring streaming
    if (isProctoringRef.current) {
      const newAlerts = [...(data.alerts || [])];
      if (data.warning) {
        newAlerts.unshift(data.warning);
      }
      if (newAlerts.length > 0) {
        const timeStr = new Date().toLocaleTimeString();
        setAlerts(prev => {
          const updated = [...prev];
          newAlerts.forEach(a => {
            const formatted = a === 'PHONE_DETECTED' ? 'Wireless phone detected in frame' :
                              a === 'MULTIPLE_PEOPLE_DETECTED' ? 'Multiple people detected in view' : a;
            if (!updated.length || updated[0].msg !== formatted || (Date.now() - updated[0].ts > 3000)) {
              updated.unshift({ msg: formatted, time: timeStr, ts: Date.now() });
            }
          });
          return updated.slice(0, 20);
        });
      }
    } else {
      setAlerts([]);
    }

    // Voice & Audio detections from proctoring payload
    if (data.voice_detected !== undefined) setVoiceDetected(Boolean(data.voice_detected));
    if (data.noise_detected !== undefined) setNoiseDetected(Boolean(data.noise_detected));
    if (data.audio_status) setAudioStatus(data.audio_status);

    // Behavioral signals: continuously update if metrics exist in payload
    if (data.eye_contact !== undefined || data.confidence_score !== undefined || data.head_pitch !== undefined || data.voice_detected !== undefined) {
      setBehavioralSignals({
        eyeContact: data.eye_contact,
        headStability: data.head_stability,
        postureScore: data.posture_score,
        sessionActivity: data.session_activity,
        blinkActivity: data.blink_activity,
        headPitch: data.head_pitch,
        headYaw: data.head_yaw,
        posture: data.posture,
        calibration: data.calibration,
        voiceDetected: Boolean(data.voice_detected),
        noiseDetected: Boolean(data.noise_detected),
        audioStatus: data.audio_status || 'QUIET',
        voiceConfidence: data.voice_confidence || 0.0,
        noiseLevelDb: data.noise_level_db ?? -60.0,
      });
    }

    // Draw overlay
    drawOverlay(data.detections, 640, 360);

    // Frame metrics
    frameCountRef.current++;
    const now = Date.now();
    if (now - lastFpsTimeRef.current >= 1000) {
      setFps(frameCountRef.current);
      frameCountRef.current = 0;
      lastFpsTimeRef.current = now;
    }
  }, [drawOverlay]);

  // Keep ref up to date
  handleFrameResponseRef.current = handleFrameResponse;

  // Socket.IO connection lifecycle
  useEffect(() => {
    if (!useSocket) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      setSocketConnected(false);
      return;
    }

    try {
      const socket = io(proctoringUrl, {
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 1000,
        timeout: 10000
      });
      socketRef.current = socket;

      socket.on('connect', () => {
        console.log('[Socket.IO] Connected successfully:', socket.id);
        setSocketConnected(true);
      });

      socket.on('disconnect', (reason) => {
        console.log('[Socket.IO] Disconnected:', reason);
        setSocketConnected(false);
      });

      socket.on('connect_error', (error) => {
        console.warn('[Socket.IO] Connection error:', error.message);
        setSocketConnected(false);
      });

      socket.on('gaze_update', (data) => {
        isProcessingRef.current = false;
        handleFrameResponseRef.current?.(data);
      });

      socket.on('audio_update', (data) => {
        if (data.voice_detected !== undefined) setVoiceDetected(Boolean(data.voice_detected));
        if (data.noise_detected !== undefined) setNoiseDetected(Boolean(data.noise_detected));
        if (data.status) setAudioStatus(data.status);
        setBehavioralSignals((prev) => ({
          ...prev,
          voiceDetected: data.voice_detected !== undefined ? Boolean(data.voice_detected) : prev.voiceDetected,
          noiseDetected: data.noise_detected !== undefined ? Boolean(data.noise_detected) : prev.noiseDetected,
          audioStatus: data.status || prev.audioStatus || 'QUIET',
          voiceConfidence: data.voice_confidence !== undefined ? data.voice_confidence : prev.voiceConfidence,
          noiseLevelDb: data.noise_level_db !== undefined ? data.noise_level_db : prev.noiseLevelDb,
        }));
      });

      return () => {
        socket.disconnect();
        socketRef.current = null;
        setSocketConnected(false);
      };
    } catch (err) {
      console.warn('Socket.IO initialization error:', err);
      setSocketConnected(false);
    }
  }, [useSocket, proctoringUrl]);

  useEffect(() => installBrowserIntegrity({
    sessionId,
    emit: (event) => {
      if (socketRef.current?.connected) socketRef.current.emit('browser_event', event);
    }
  }), [sessionId]);

  // Keep the interview in native fullscreen and block shortcuts that expose
  // other pages or developer tools. Escape cannot be cancelled reliably by
  // browsers, so fullscreen exit is treated as an integrity event.
  useEffect(() => {
    const restrictedKeys = (event) => {
      if (!isProctoringRef.current) return;
      const key = event.key.toLowerCase();
      const blocked = event.key === 'Escape'
        || event.key === 'F12'
        || (event.ctrlKey && event.shiftKey && ['i', 'j', 'c'].includes(key))
        || (event.ctrlKey && ['u', 's', 'p', 'r'].includes(key))
        || (event.metaKey && ['u', 's', 'p', 'r'].includes(key))
        || (event.altKey && ['arrowleft', 'arrowright', 'tab'].includes(key));
      if (blocked) {
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'Escape') {
          setStatus('FULLSCREEN_EXIT_REQUIRED');
        }
      }
    };
    const fullscreenChanged = () => {
      if (isProctoringRef.current && !document.fullscreenElement) {
        proctoringFullscreenRef.current = false;
        setStatus('FULLSCREEN_EXITED');
        setAlerts(prev => [
          { msg: 'Full screen was exited; proctoring has been paused.', time: new Date().toLocaleTimeString(), ts: Date.now() },
          ...prev
        ].slice(0, 20));
        if (proctorIntervalRef.current) {
          clearInterval(proctorIntervalRef.current);
          proctorIntervalRef.current = null;
        }
        isProctoringRef.current = false;
        setIsProctoring(false);
      }
    };
    window.addEventListener('keydown', restrictedKeys, true);
    document.addEventListener('fullscreenchange', fullscreenChanged);
    return () => {
      window.removeEventListener('keydown', restrictedKeys, true);
      document.removeEventListener('fullscreenchange', fullscreenChanged);
    };
  }, []);

  const enterProctoringFullscreen = useCallback(async () => {
    if (document.fullscreenElement) {
      proctoringFullscreenRef.current = true;
      return true;
    }
    try {
      await document.documentElement.requestFullscreen();
      proctoringFullscreenRef.current = true;
      return true;
    } catch (error) {
      setStatus('FULLSCREEN_REQUIRED');
      setAlerts(prev => [
        { msg: 'Allow browser full screen before starting proctoring.', time: new Date().toLocaleTimeString(), ts: Date.now() },
        ...prev
      ].slice(0, 20));
      return false;
    }
  }, []);

  // Capture frame from persistent master video or active video element
  const captureBase64 = useCallback(() => {
    const video = (masterVideoRef.current && masterVideoRef.current.videoWidth > 0)
      ? masterVideoRef.current
      : (videoRef.current && videoRef.current.videoWidth > 0 ? videoRef.current : null);
    if (!video) return null;

    let canvas = captureCanvasRef.current;
    if (!canvas) {
      canvas = document.createElement('canvas');
      captureCanvasRef.current = canvas;
    }

    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.65);
  }, []);

  // Send single frame via Socket or HTTP with concurrency guard
  const processFrame = useCallback(async () => {
    // Avoid packet flooding: wait until the in-flight frame returns or watchdog fires
    if (isProcessingRef.current) {
      if (Date.now() - lastSendTimeRef.current > 1500) {
        isProcessingRef.current = false;
      } else {
        return;
      }
    }

    const frameBase64 = captureBase64();
    if (!frameBase64) return;

    isProcessingRef.current = true;
    lastSendTimeRef.current = Date.now();
    const startTime = performance.now();

    // Prefer Socket.IO when connected for low latency and zero preflight overhead
    if (useSocket && socketRef.current && socketRef.current.connected) {
      socketRef.current.emit('frame', {
        session_id: sessionId,
        frame_base64: frameBase64
      }, (ack) => {
        isProcessingRef.current = false;
        if (ack) {
          setLatency(Math.round(performance.now() - startTime));
          handleFrameResponseRef.current?.(ack);
        }
      });
      return;
    }

    // Fallback to HTTP
    try {
      const result = await sendProctoringFrame(proctoringUrl, sessionId, frameBase64);
      isProcessingRef.current = false;
      setLatency(Math.round(performance.now() - startTime));
      handleFrameResponseRef.current?.(result);
    } catch (err) {
      isProcessingRef.current = false;
      setStatus('FRAME_TRANSMISSION_ERROR');
      setCalibrationStatus(`Frame transmission failed: ${err.message}`);
      setRawPayload({ ok: false, status: 'FRAME_TRANSMISSION_ERROR', error: err.message });
      console.warn('Frame transmission error:', err.message);
    }
  }, [captureBase64, useSocket, sessionId, proctoringUrl]);

  // Keep masterVideoRef synced with mediaStream
  useEffect(() => {
    if (masterVideoRef.current && mediaStream) {
      if (masterVideoRef.current.srcObject !== mediaStream) {
        masterVideoRef.current.srcObject = mediaStream;
      }
      masterVideoRef.current.play().catch(() => {});
    }
  }, [mediaStream]);

  // Start Webcam & Microphone
  const startCamera = useCallback(async () => {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        alert(
          'Camera & microphone API require HTTPS or localhost. On an HTTP VM IP, either serve over HTTPS or add this origin to chrome://flags/#unsafely-treat-insecure-origin-as-secure.'
        );
        return null;
      }
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
          audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false }
        });
      } catch (audioErr) {
        console.warn('Microphone permission denied or device not found, falling back to video-only:', audioErr.message);
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
          audio: false
        });
      }

      streamRef.current = stream;
      setMediaStream(stream);

      // Start periodic 16kHz PCM WAV audio chunk stream using standard Web Audio API
      if (stream.getAudioTracks().length > 0) {
        try {
          const AudioContextClass = window.AudioContext || window.webkitAudioContext;
          if (AudioContextClass) {
            let audioCtx;
            try {
              audioCtx = new AudioContextClass({ sampleRate: 16000 });
            } catch (e) {
              audioCtx = new AudioContextClass();
            }
            audioContextRef.current = audioCtx;

            const audioStream = new MediaStream(stream.getAudioTracks());
            const source = audioCtx.createMediaStreamSource(audioStream);
            audioSourceRef.current = source;

            const scriptNode = audioCtx.createScriptProcessor(4096, 1, 1);
            audioProcessorRef.current = scriptNode;

            let pcmBuffer = [];
            let totalSamples = 0;
            const targetSampleCount = Math.round((audioCtx.sampleRate || 16000) * 1.0);

            scriptNode.onaudioprocess = (e) => {
              if (!isProctoringRef.current || !socketRef.current?.connected) {
                pcmBuffer = [];
                totalSamples = 0;
                return;
              }

              const channelData = e.inputBuffer.getChannelData(0);
              pcmBuffer.push(new Float32Array(channelData));
              totalSamples += channelData.length;

              if (totalSamples >= targetSampleCount) {
                const merged = new Float32Array(totalSamples);
                let offset = 0;
                for (const chunk of pcmBuffer) {
                  merged.set(chunk, offset);
                  offset += chunk.length;
                }
                pcmBuffer = [];
                totalSamples = 0;

                const wavBlob = encodeWAVBlob(merged, audioCtx.sampleRate || 16000);
                const reader = new FileReader();
                reader.onloadend = () => {
                  const b64 = reader.result;
                  if (socketRef.current?.connected && isProctoringRef.current) {
                    socketRef.current.emit('audio_frame', {
                      session_id: sessionId,
                      audio: b64,
                      sample_rate: audioCtx.sampleRate || 16000,
                    });
                  }
                };
                reader.readAsDataURL(wavBlob);
              }
            };

            const silentGain = audioCtx.createGain();
            silentGain.gain.value = 0.0;
            audioGainRef.current = silentGain;
            source.connect(scriptNode);
            scriptNode.connect(silentGain);
            silentGain.connect(audioCtx.destination);

            if (audioCtx.state === 'suspended') {
              audioCtx.resume().catch(() => {});
            }
          }
        } catch (recErr) {
          console.warn('Web Audio API initialization error:', recErr.message);
        }
      }

      if (masterVideoRef.current) {
        masterVideoRef.current.srcObject = stream;
        await masterVideoRef.current.play().catch(() => {});
      }
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }

      setCameraActive(true);
      setStatus('CAMERA_READY');
      return stream;
    } catch (err) {
      alert('Camera access error: ' + err.message);
      return null;
    }
  }, [sessionId]);

  // Stop Webcam & Microphone
  const stopCamera = useCallback(() => {
    if (audioProcessorRef.current) {
      try { audioProcessorRef.current.disconnect(); } catch (e) {}
      audioProcessorRef.current = null;
    }
    if (audioSourceRef.current) {
      try { audioSourceRef.current.disconnect(); } catch (e) {}
      audioSourceRef.current = null;
    }
    if (audioGainRef.current) {
      try { audioGainRef.current.disconnect(); } catch (e) {}
      audioGainRef.current = null;
    }
    if (audioContextRef.current) {
      try { if (audioContextRef.current.state !== 'closed') audioContextRef.current.close(); } catch (e) {}
      audioContextRef.current = null;
    }
    if (mediaRecorderRef.current) {
      try {
        if (mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch (e) {}
      mediaRecorderRef.current = null;
    }
    if (calibIntervalRef.current) {
      clearInterval(calibIntervalRef.current);
      calibIntervalRef.current = null;
    }
    if (proctorIntervalRef.current) {
      clearInterval(proctorIntervalRef.current);
      proctorIntervalRef.current = null;
    }
    if (previewIntervalRef.current) {
      clearInterval(previewIntervalRef.current);
      previewIntervalRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    setMediaStream(null);
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (masterVideoRef.current) {
      masterVideoRef.current.srcObject = null;
    }
    const canvas = overlayCanvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setCameraActive(false);
    setIsProctoring(false);
    isProctoringRef.current = false;
    setIsCalibrating(false);
    isCalibratingRef.current = false;
    setStatus('STANDBY');
  }, []);

  // Reset all stored calibration baseline & status
  const resetCalibration = useCallback(() => {
    try {
      localStorage.removeItem('proctoring_calibrated_baseline');
      localStorage.removeItem('proctoring_calibration_data');
    } catch (e) {
      console.warn('Failed to clear calibration from localStorage', e);
    }
    setCalibrationBaseline(null);
    setCalibrationStatus('STANDBY');
    setCalibrationTarget('center');
    setIsCalibrating(false);
    isCalibratingRef.current = false;
    if (calibIntervalRef.current) {
      clearInterval(calibIntervalRef.current);
      calibIntervalRef.current = null;
    }
    setRawPayload((prev) => (prev ? { ...prev, baseline: null, calibration: null } : null));

    if (useSocket && socketRef.current && socketRef.current.connected) {
      socketRef.current.emit('reset_calibration', { session_id: sessionId });
    } else {
      resetProctoringCalibration(proctoringUrl, sessionId).catch(() => {});
    }
  }, [useSocket, sessionId, proctoringUrl]);

  // Calibrate
  const calibrate = useCallback(async () => {
    // Reset any previous calibration baseline when starting fresh calibration
    try {
      localStorage.removeItem('proctoring_calibrated_baseline');
      localStorage.removeItem('proctoring_calibration_data');
    } catch (e) {}
    setCalibrationBaseline(null);
    setRawPayload((prev) => (prev ? { ...prev, baseline: null, calibration: null } : null));

    isCalibratingRef.current = true;
    setIsCalibrating(true);
    isProctoringRef.current = false;
    setIsProctoring(false);
    setCalibrationStatus('CALIBRATING 0/20');
    setAlerts([]);
    isProcessingRef.current = false;
    lastSendTimeRef.current = 0;

    if (proctorIntervalRef.current) {
      clearInterval(proctorIntervalRef.current);
      proctorIntervalRef.current = null;
    }
    if (previewIntervalRef.current) {
      clearInterval(previewIntervalRef.current);
      previewIntervalRef.current = null;
    }

    // Ensure camera is running
    if (!cameraActive) {
      await startCamera();
    }
    if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
      audioContextRef.current.resume().catch(() => {});
    }

    if (useSocket && socketRef.current && socketRef.current.connected) {
      socketRef.current.emit('calibrate', { session_id: sessionId });
    } else {
      calibrateProctoring(proctoringUrl, sessionId).catch((err) => {
        console.warn('HTTP calibrate trigger warning:', err.message);
      });
    }

    if (calibIntervalRef.current) {
      clearInterval(calibIntervalRef.current);
    }
    // 1 frame per second (1 f/s) during calibration
    calibIntervalRef.current = setInterval(processFrame, 1000);
    // Send immediately
    processFrame();
  }, [proctoringUrl, sessionId, useSocket, cameraActive, startCamera, processFrame]);

  const stopCalibration = useCallback(() => {
    if (calibIntervalRef.current) {
      clearInterval(calibIntervalRef.current);
      calibIntervalRef.current = null;
    }
    if (useSocket && socketRef.current?.connected) {
      socketRef.current.emit('cancel_calibration', { session_id: sessionId });
    }
    setIsCalibrating(false);
    isCalibratingRef.current = false;
    setCalibrationStatus('CALIBRATION_CANCELLED - Full screen is required.');
    setCalibrationTarget('center');
  }, [sessionId, useSocket]);

  // Toggle Proctoring
  const toggleProctoring = useCallback(async () => {
    if (isProctoring) {
      setIsProctoring(false);
      isProctoringRef.current = false;
      if (proctorIntervalRef.current) {
        clearInterval(proctorIntervalRef.current);
        proctorIntervalRef.current = null;
      }
      setStatus('STREAM_PAUSED');
    } else {
      if (!(await enterProctoringFullscreen())) return;
      setAlerts([]);
      setIsProctoring(true);
      isProctoringRef.current = true;
      if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
        audioContextRef.current.resume().catch(() => {});
      }
      if (useSocket && socketRef.current && socketRef.current.connected) {
        socketRef.current.emit('start', { session_id: sessionId });
      } else {
        try {
          await startProctoringStream(proctoringUrl, sessionId);
        } catch (err) {
          console.warn('Start stream signal error:', err);
        }
      }
      if (proctorIntervalRef.current) clearInterval(proctorIntervalRef.current);
      proctorIntervalRef.current = setInterval(processFrame, 250);
    }
  }, [isProctoring, useSocket, proctoringUrl, sessionId, processFrame, enterProctoringFullscreen]);

  // Test single static image
  const testStaticImage = useCallback(async (base64) => {
    setStatus('ANALYZING_IMAGE');
    try {
      const result = await sendProctoringFrame(proctoringUrl, sessionId, base64);
      handleFrameResponseRef.current?.(result);
    } catch (err) {
      alert('Error analyzing test image: ' + err.message);
    }
  }, [proctoringUrl, sessionId]);

  const startProctoringDirectly = useCallback(async () => {
    if (!(await enterProctoringFullscreen())) return;
    setAlerts([]);
    isProctoringRef.current = true;
    setIsProctoring(true);
    isCalibratingRef.current = false;
    setIsCalibrating(false);
    isProcessingRef.current = false;
    lastSendTimeRef.current = 0;

    if (calibIntervalRef.current) {
      clearInterval(calibIntervalRef.current);
      calibIntervalRef.current = null;
    }
    if (previewIntervalRef.current) {
      clearInterval(previewIntervalRef.current);
      previewIntervalRef.current = null;
    }

    if (!cameraActive) {
      await startCamera();
    }
    if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
      audioContextRef.current.resume().catch(() => {});
    }

    if (useSocket && socketRef.current && socketRef.current.connected) {
      socketRef.current.emit('start', { 
        session_id: sessionId,
        baseline: calibrationBaseline 
      });
    } else {
      try {
        await startProctoringStream(proctoringUrl, sessionId);
      } catch (err) {
        console.warn('Start stream signal error:', err);
      }
    }

    if (proctorIntervalRef.current) clearInterval(proctorIntervalRef.current);
    proctorIntervalRef.current = setInterval(processFrame, 250);
    processFrame();
  }, [useSocket, sessionId, proctoringUrl, calibrationBaseline, cameraActive, startCamera, processFrame, enterProctoringFullscreen]);

  // Ensure Web Audio API AudioContext wakes up on any user interaction if browser auto-suspended it
  useEffect(() => {
    const resumeAudio = () => {
      if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
        audioContextRef.current.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', resumeAudio, true);
    window.addEventListener('keydown', resumeAudio, true);
    return () => {
      window.removeEventListener('pointerdown', resumeAudio, true);
      window.removeEventListener('keydown', resumeAudio, true);
    };
  }, []);

  // Standby preview loop: continuously evaluate face & eyes alignment when camera is active and not calibrating/proctoring
  useEffect(() => {
    if (!cameraActive || isProctoring || isCalibrating) {
      if (previewIntervalRef.current) {
        clearInterval(previewIntervalRef.current);
        previewIntervalRef.current = null;
      }
      return;
    }
    if (previewIntervalRef.current) clearInterval(previewIntervalRef.current);
    previewIntervalRef.current = setInterval(() => {
      processFrame();
    }, 350);
    return () => {
      if (previewIntervalRef.current) {
        clearInterval(previewIntervalRef.current);
        previewIntervalRef.current = null;
      }
    };
  }, [cameraActive, isProctoring, isCalibrating, processFrame]);

  const clearAlerts = useCallback(() => setAlerts([]), []);

  return {
    cameraActive,
    mediaStream,
    isProctoring,
    isCalibrating,
    calibrationStatus,
    calibrationBaseline,
    calibrationTarget,
    guideStatus,
    status,
    attentionScore,
    confidenceScore,
    faceCount,
    phoneCount,
    phoneDetected,
    voiceDetected,
    noiseDetected,
    audioStatus,
    proctoringWarning,
    alerts,
    behavioralSignals,
    rawPayload,
    fps,
    latency,
    useSocket,
    setUseSocket,
    socketConnected,
    socketRef,
    sessionId,
    videoRef,
    masterVideoRef,
    overlayCanvasRef,
    startCamera,
    stopCamera,
    calibrate,
    resetCalibration,
    stopCalibration,
    toggleProctoring,
    startProctoringDirectly,
    testStaticImage,
    clearAlerts
  };
}
