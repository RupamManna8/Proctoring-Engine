import { useState, useRef, useEffect, useCallback } from 'react';
import { encodeWAV } from '../services/wavEncoder';
import { detectVoiceAndNoise, fetchSampleAudio } from '../services/voiceApi';

export function useVoiceRecorder(voiceUrl, proctoringUrl) {
  const [isRecording, setIsRecording] = useState(false);
  const [recDuration, setRecDuration] = useState(0);
  const [audioBlob, setAudioBlob] = useState(null);
  const [audioFile, setAudioFile] = useState(null);
  const [audioUrl, setAudioUrl] = useState(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisResult, setAnalysisResult] = useState(null);
  const [analysisError, setAnalysisError] = useState(null);

  const audioContextRef = useRef(null);
  const streamRef = useRef(null);
  const processorRef = useRef(null);
  const pcmSamplesRef = useRef([]);
  const timerIntervalRef = useRef(null);
  const animFrameRef = useRef(null);

  // Clean up object URL on unmount or new audio
  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
      }
    };
  }, [audioUrl]);

  const startRecording = useCallback(async (visualizerCanvas) => {
    try {
      setAnalysisError(null);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const audioCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
      audioContextRef.current = audioCtx;

      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);

      pcmSamplesRef.current = [];
      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      processor.onaudioprocess = (e) => {
        const channelData = e.inputBuffer.getChannelData(0);
        for (let i = 0; i < channelData.length; i++) {
          pcmSamplesRef.current.push(channelData[i]);
        }
      };

      source.connect(processor);
      processor.connect(audioCtx.destination);
      processorRef.current = processor;

      // Start Visualizer Canvas
      if (visualizerCanvas) {
        const ctx = visualizerCanvas.getContext('2d');
        const bufferLength = analyser.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);

        const draw = () => {
          animFrameRef.current = requestAnimationFrame(draw);
          analyser.getByteTimeDomainData(dataArray);

          ctx.fillStyle = '#090a10';
          ctx.fillRect(0, 0, visualizerCanvas.width, visualizerCanvas.height);

          ctx.lineWidth = 2;
          ctx.strokeStyle = '#6366f1';
          ctx.beginPath();

          const sliceWidth = visualizerCanvas.width / bufferLength;
          let x = 0;

          for (let i = 0; i < bufferLength; i++) {
            const v = dataArray[i] / 128.0;
            const y = (v * visualizerCanvas.height) / 2;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
            x += sliceWidth;
          }

          ctx.lineTo(visualizerCanvas.width, visualizerCanvas.height / 2);
          ctx.stroke();
        };
        draw();
      }

      setIsRecording(true);
      setRecDuration(0);
      const startTime = Date.now();
      timerIntervalRef.current = setInterval(() => {
        setRecDuration(Math.floor((Date.now() - startTime) / 1000));
      }, 500);

    } catch (err) {
      setAnalysisError('Microphone permission denied or unavailable: ' + err.message);
    }
  }, []);

  const stopRecording = useCallback(() => {
    setIsRecording(false);
    if (timerIntervalRef.current) {
      clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }

    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }

    let recordedAudio = null;
    if (pcmSamplesRef.current.length > 0) {
      const sampleRate = audioContextRef.current ? audioContextRef.current.sampleRate : 16000;
      const wav = encodeWAV(pcmSamplesRef.current, sampleRate);
      recordedAudio = wav;
      setAudioBlob(wav);
      setAudioFile(null);
      const newUrl = URL.createObjectURL(wav);
      setAudioUrl(newUrl);
    }
    return recordedAudio;
  }, []);

  const setLoadedFile = useCallback((file) => {
    setAudioFile(file);
    setAudioBlob(null);
    setAudioUrl(URL.createObjectURL(file));
    setAnalysisError(null);
  }, []);

  const loadSample = useCallback(async () => {
    try {
      setAnalysisError(null);
      const file = await fetchSampleAudio(proctoringUrl, voiceUrl);
      setLoadedFile(file);
    } catch (err) {
      setAnalysisError(err.message);
    }
  }, [proctoringUrl, voiceUrl, setLoadedFile]);

  const analyze = useCallback(async () => {
    const target = audioFile || audioBlob;
    if (!target) return;

    setIsAnalyzing(true);
    setAnalysisError(null);
    try {
      const result = await detectVoiceAndNoise(voiceUrl, target);
      setAnalysisResult(result);
    } catch (err) {
      setAnalysisError(err.message);
    } finally {
      setIsAnalyzing(false);
    }
  }, [audioFile, audioBlob, voiceUrl]);

  return {
    isRecording,
    recDuration,
    audioBlob,
    audioFile,
    audioUrl,
    isAnalyzing,
    analysisResult,
    analysisError,
    startRecording,
    stopRecording,
    setLoadedFile,
    loadSample,
    analyze
  };
}

