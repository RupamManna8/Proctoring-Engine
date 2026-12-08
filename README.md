# AI Proctoring & Acoustic Monitor Suite

> **Real-Time Multimodal Exam Integrity, Computer Vision Behavioral Analytics, & Deterministic Acoustic Monitoring Platform**

[![Architecture](https://img.shields.io/badge/Architecture-3--Container%20Microservices-2563eb)](#2-system-architecture--network-topology)
[![Gaze Accuracy](https://img.shields.io/badge/Gaze%20Accuracy-96.67%25%20(F1%200.9677)-10b981)](#8-evaluation-benchmarks--performance-profile)
[![Frame Latency](https://img.shields.io/badge/CPU%20Frame%20Latency-55.79%20ms%20(17.9%20FPS)-0ea5e9)](#83-cpu-latency--headroom-analysis-640x360-resolution)
[![Tests](https://img.shields.io/badge/Unit%20Tests-39%20Passing%20(33%20Backend%20%2B%206%20Audio)-8b5cf6)](#testing--verification-suite)

---

## Table of Contents

1. [Executive Summary & Problem Statement](#1-executive-summary--problem-statement)
2. [System Architecture & Network Topology](#2-system-architecture--network-topology)
3. [Technology Stack & Dependency Matrix](#3-technology-stack--dependency-matrix)
4. [Computer Vision & Mathematical Pipelines](#4-computer-vision--mathematical-pipelines)
5. [Lightweight Acoustic DSP & Fan Rejection Engine](#5-lightweight-acoustic-dsp--fan-rejection-engine)
6. [Explainable Flag Scoring & Hysteresis Model](#6-explainable-flag-scoring--hysteresis-model)
7. [Browser Integrity Lockdown & Evidence Forensics](#7-browser-integrity-lockdown--evidence-forensics)
8. [Evaluation Benchmarks & Performance Profile](#8-evaluation-benchmarks--performance-profile)
9. [Deployment, VM Reverse Proxy & Configuration](#9-deployment-vm-reverse-proxy--configuration)
10. [API, WebSocket & CLI Reference](#10-api-websocket--cli-reference)
11. [Presentation & Report Blueprint (Slide-by-Slide Guide)](#11-presentation--report-blueprint-slide-by-slide-guide)

---

## 1. Executive Summary & Problem Statement

Conventional online proctoring tools suffer from four critical engineering failures that degrade fairness and inflate operational review costs:

| Legacy Proctoring Limitation | Real-World Failure Mode | This Platform's Engineering Solution |
| :--- | :--- | :--- |
| **Hardcoded Head/Eye Thresholds** | Triggers false cheating alerts for candidates with non-standard webcam mounting angles (laptop above/below desk height). | **20-Frame Dual-Axis Personal Calibration**: Learns each candidate's neutral $(\bar{x}_{\text{iris}}, \bar{y}_{\text{iris}}, \bar{\text{pitch}}, \bar{\text{yaw}})$ baseline vector and scores relative deltas, resetting automatically on look-away. |
| **Single-Frame Flicker Penalties** | Penalizes natural eye blinks, micro-saccades, or brief 0.25s posture adjustments as dishonesty. | **Time-Window Hysteresis State Machine (`FlagScorer`)**: Requires sustained threshold violation over configurable sliding windows (`start_ratio` / `end_ratio`) with saturation caps. |
| **Static Question Grading** | Flags candidates looking down at their keyboard during coding/essay answers or glancing upward while thinking. | **Context-Aware Question Relaxation**: Dynamically expands `pitch_down_max` ($18^\circ \rightarrow 40^\circ$) and suppresses downward gaze penalties (`suppress_gaze_away_down`) when `question_type == "descriptive"`. |
| **Naive Volume-Based Audio Flags** | Continuous ceiling fans, laptop coolers, and HVAC hum trigger continuous "voice/noise" violations. | **Stationary Hum & Harmonics DSP (`VoiceNoiseDetector`)**: Separates stationary ambient noise floors from dynamic voice bursts via 40ms active-subframe extraction, 80ms windowed pitch autocorrelation ($80\text{–}350\text{ Hz}$), Wiener entropy, and temporal modulation gating. |

### Key Design Objectives
- **Explainability**: Every integrity score (`0–100`) decomposes into audit-ready incidents with timestamps, confidence statistics, duration scaling, and evidence snapshot paths.
- **CPU-First Efficiency**: Runs full MediaPipe FaceMesh (`478` landmarks) + `solvePnP` 3D pose + YOLOv8 object detection + acoustic FFT on commodity CPUs in **55.79 ms/frame** (compared to a **250 ms** live sampling budget at 4 FPS).
- **Flexible Deployment**: Supports both **single-port Docker reverse proxy deployment** (exposing only `:3000` on cloud VMs) and **zero-hop local in-process execution** (`<5 ms` audio fallback).

---

## 2. System Architecture & Network Topology

The platform uses a three-tier microservice architecture fronted by a unified reverse proxy (`Nginx` in production, `Vite` dev proxy locally) so the browser communicates exclusively over one origin (`:3000`).

```mermaid
stateDiagram-v2
    [*] --> PREVIEW
    PREVIEW --> CALIBRATING : Camera and microphone checks pass
    CALIBRATING --> CALIBRATING : Accept valid center frame
    CALIBRATING --> CALIBRATING : Reset when candidate moves out of guide
    CALIBRATING --> STREAMING : 20 stable frames establish baseline
    STREAMING --> WRITTEN_CONTEXT : Descriptive question starts
    WRITTEN_CONTEXT --> STREAMING : Standard or MCQ question starts
    STREAMING --> COMPLETED : Session ends
    COMPLETED --> [*]
```

### Real-Time Session State Lifecycle

```mermaid
stateDiagram-v2
    [*] --> PREVIEW: Camera and Mic Diagnostic Check
    PREVIEW --> CALIBRATING: Start 20-Frame Center Calibration
    CALIBRATING --> CALIBRATING: Valid Center Frame +1/20
    CALIBRATING --> POSITION_RESET: Head or Eyes Exit Center Guide - Reset to 0/20
    CALIBRATING --> STREAMING_PROCTORING: 20/20 Stable Frames - Baseline Vector B Saved
    STREAMING_PROCTORING --> WRITTEN_CONTEXT: Descriptive or Essay Question Active - Relaxed Down-Pitch
    WRITTEN_CONTEXT --> STREAMING_PROCTORING: MCQ Question Active - Strict Thresholds
    STREAMING_PROCTORING --> COMPLETED: Session Terminated - Score Report and Breakdown
```

---

## 3. Technology Stack & Dependency Matrix

### Service & Runtime Versions

| Layer | Component | Exact Version / Artifact | Purpose |
| :--- | :--- | :--- | :--- |
| **Frontend UI** | React / Vite | `react ^18.3.1`, `vite ^6.0.0`, `lucide-react ^0.460.0` | Live HUD, 20-frame calibration guide overlay, exam workflow, diagnostics & risk breakdown UI |
| **Realtime Client** | Socket.IO + Web Audio | `socket.io-client ^4.8.1`, `ScriptProcessorNode` | Dual-stream transmission (`frame` @ ~4 FPS + 16kHz mono 16-bit PCM WAV `audio_frame` every `1.0s`) |
| **Edge Proxy** | Nginx (`nginx:alpine`) | Port `3000` ([frontend/nginx.conf](frontend/nginx.conf)) | Serves built SPA & proxies `/socket.io/`, backend routes, `/snapshots/`, and `/voice-api/` internally |
| **Vision Backend** | Python / Flask / Gunicorn | `python:3.10-slim`, `Flask 3.0.3`, `Flask-SocketIO 5.4.1`, `eventlet 0.36.1`, `gunicorn 22.0.0` | Stateful session orchestration, shared CV workers across sessions, HTTP REST + WebSocket server |
| **Computer Vision** | MediaPipe & OpenCV | `mediapipe 0.10.15`, `opencv-python-headless 4.10.0.84`, `protobuf 4.25.4` | BlazeFace detection, FaceMesh (`478` landmarks with iris tracking), `solvePnP` 3D pose, Pose upper-body tracking |
| **Object & Tabular ML** | Ultralytics & XGBoost | `ultralytics 8.3.4` (`yolov8s.pt` / `yolov8n.pt`), `xgboost 2.1.1`, `scikit-learn 1.5.1` | COCO Class 67 mobile phone detection + auxiliary XGBoost gaze artifact (`gaze_xgb2.pkl`) |
| **Audio Microservice** | Python / FastAPI | `python:3.11-slim`, `fastapi >=0.115.0,<0.140.0`, `uvicorn >=0.30.0` | Dedicated HTTP acoustic inference service (`VoiceNoiseDetector`) |
| **DSP Computation** | NumPy / SoundFile | `numpy >=1.24.0` (`1.26.4` backend), `soundfile >=0.12.1` (`libsndfile1`), `scipy 1.13.1` | Pure DSP FFT, active-subframe extraction, autocorrelation pitch detection, Wiener flatness |

---

## 4. Computer Vision & Mathematical Pipelines

The backend executes a deterministic feature extraction chain on every incoming webcam frame before forwarding telemetry to the `FlagScorer`. Detailed walkthroughs are also archived in [Document/Explaination.md](Document/Explaination.md).

### 4.1 Dual-Axis Personal Calibration & Anti-Spoof Gate
- **Target**: Candidate aligns their face inside the center bounding guide and maintains steady eye contact for **20 consecutive accepted frames** (`CalibrationManager(required_frames=20)`).
- **Strict Look-Away Reset**: Any blink-induced loss, face box boundary violation, or look-away outside the center axis immediately clears the buffer (`total_accepted_frames = 0`), preventing corrupted baselines.
- **Repeated-Frame Anti-Spoof**: Compares incoming frames pixel-wise against the prior frame and rejects frozen/looped virtual camera streams (`REPEATED_FRAME`).
- **Baseline Vector Storage**: Stores $\mathbf{B} = [\bar{x}_{\text{iris}}, \bar{y}_{\text{iris}}, \bar{\text{pitch}}, \bar{\text{yaw}}]$ and scores subsequent frames by delta:

$$\Delta \mathbf{f}_t = \mathbf{f}_t - \mathbf{B}$$

### 4.2 Normalized Eye Iris Coordinate System
Because inter-ocular pixel distances vary with camera zoom and head distance, iris centers (`#468` left, `#473` right in MediaPipe FaceMesh) are projected into an eye-corner coordinate system:
- **Horizontal Width**: $w_e = \|p_{\text{outer}} - p_{\text{inner}}\|_2$ using eye corners (`133, 33` left; `362, 263` right)
- **Vertical Height**: $h_e = \|p_{\text{upper}} - p_{\text{lower}}\|_2$ using eyelid landmarks (`159, 145` left; `386, 374` right)
- **Normalized Dual-Eye Midpoint**: Left and right normalized $(\hat{x}, \hat{y})$ offsets are averaged to produce scale-invariant $(x_{\text{iris}}, y_{\text{iris}})$ gaze vectors.

### 4.3 3D Head Pose Estimation (`cv2.solvePnP`)
Uses 6 rigid facial landmarks (`[1, 199, 33, 263, 61, 291]` — nose tip, chin, eye corners, mouth corners) mapped onto a generic canonical `FACE_3D_MODEL`:

$$\mathbf{r}, \mathbf{t} = \text{solvePnP}(\text{Model}_{3D}, \text{Landmarks}_{2D}, \mathbf{K}, \mathbf{0})$$

The rotation vector $\mathbf{r}$ is converted via `cv2.Rodrigues` and decomposed with `cv2.RQDecomp3x3` (with angle unwrapping to remove $\pm 180^\circ$ gimbal discontinuities) to yield relative **Pitch**, **Yaw**, and **Roll** in degrees.

### 4.4 Foveal Eye Contact, Fused Attention & Behavioral EMA Confidence
1. **Foveal Deadband Eye Contact (`0–100`)**: Uses a foveal comfort radius $\tau_{\text{fovea}} = 0.04$ so natural reading saccades within the screen area incur zero penalty:

$$\text{EyeContact} = \text{clip}\Big(100 - \max(0, \text{offset} - 0.04) \times 350, \; 0, \; 100\Big)$$

2. **Attention Fusion (`0.0–1.0`)**: Combines eye iris attention ($\text{att}_{\text{iris}}$ with deadbands `0.045`/`0.065`) and head-pose attention ($\text{att}_{\text{head}}$ with deadbands $\pm 13.0^\circ$/$14.0^\circ$):

$$\text{Attention} = 0.65 \cdot \min(\text{att}_{\text{iris}}, \text{att}_{\text{head}}) + 0.35 \cdot (0.60 \cdot \text{att}_{\text{iris}} + 0.40 \cdot \text{att}_{\text{head}})$$

3. **Posture & Blink**: MediaPipe Pose flags sustained shoulder/torso lean anomalies when $|\theta_{\text{torso}}| > 28.0^\circ$; Eye Aspect Ratio (EAR) tracks blink rate telemetry.
4. **Behavioral Confidence EMA** ($\alpha = 0.25$):

$$C_t = 0.25 \cdot \Big(0.35\text{EyeContact} + 0.25\text{HeadStability} + 0.20\text{PostureScore} + 0.20(\text{Attention}\times 100)\Big) + 0.75 \cdot C_{t-1}$$

---

## 5. Lightweight Acoustic DSP & Fan Rejection Engine

Unlike heavy speech-to-text neural networks that require GPU memory and expose private candidate audio text, [AudioModel/app/services/voice_noise_detector.py](AudioModel/app/services/voice_noise_detector.py) runs **deterministic pure-NumPy spectral DSP** on every `1.0s` 16 kHz PCM chunk in `<5 ms`.

### Step-by-Step Signal Pipeline

1. **Silence Fast-Path**: Computes global RMS and decibels full-scale ($\text{dBFS} = 20\log_{10}(\max(\text{RMS}, 10^{-7}))$). If $\text{dBFS} < -52.0\text{ dBFS}$, immediately returns `SILENCE`.
2. **40ms Active-Subframe Extraction & Noise Floor**:
  - Partitions the chunk into 40ms subframes.
  - Estimates the continuous ambient floor from the **15th percentile** (`noise_floor_rms`) and dynamic burst ceiling from the **90th percentile** (`p90_db`), giving temporal modulation depth: $\text{modulation}_{\text{dB}} = \max(0, \text{p90}_{\text{dB}} - \text{noise\_level}_{\text{dB}})$.
  - Isolates speech bursts where $\text{sub\_rms} \ge \max(1.40 \times \text{noise\_floor\_rms}, 10^{-5})$ so pauses or steady fan hum do not dilute FFT spectral metrics.
3. **Frequency Domain Metrics (rFFT)**:
  - **Speech Band Energy Ratio (SBER)**: Fraction of total power inside human speech harmonics ($100\text{–}3500\text{ Hz}$), plus **Mid-Formant Ratio** (`mid_sber` inside $300\text{–}3400\text{ Hz}$).
  - **Spectral Flatness (Wiener Entropy)**: Geometric mean divided by arithmetic mean of the power spectrum. Structured vocal formants yield low values ($< 0.35$); stochastic fan/white noise approaches `1.0`.
4. **Windowed F0 Pitch Autocorrelation (`80ms` subwindows)**:
  - Computes normalized FFT autocorrelation across 80ms overlapping windows in lag range $f_0 \in [80\text{ Hz}, 350\text{ Hz}]$.
  - Takes the **80th percentile** harmonic peak (`pitch_peak`) so pitch intonation contours across a 1-second chunk do not smear periodicity.

### Composite Confidence & Stationary Fan Rejection Rules

$$\text{voice\_confidence}_{\text{raw}} = 0.25\,\text{sber\_score} + 0.25\,\text{peak\_score} + 0.20\,\text{pitch\_score} + 0.15\,\text{energy\_score} + 0.15\,\text{snr\_score}$$

- **Stationary Hum Gate**: If $\text{SNR}_{\text{dB}} < 3.5\text{ dB}$ **AND** $\text{modulation}_{\text{dB}} < 4.0\text{ dB}$, the signal exhibits steady mechanical envelope characteristics (ceiling fan, CPU fan, AC). Its `voice_confidence` is damped by `0.25x` and suppressed from speech flags.
- **Voice Trigger (`VOICE_DETECTED`)**: Requires ALL five gates simultaneously:
  1. `voice_confidence >= 0.58` (`AUDIO_VOICE_CONFIDENCE_THRESHOLD`)
  2. `active_dbfs > -42.0` (`AUDIO_VOICE_THRESHOLD_DB`)
  3. `pitch_peak >= 0.28` (glottal F0 periodicity confirmed)
  4. `mid_sber >= 0.05` AND `spectral_flatness < 0.35` (structured vocal formants)
  5. `not is_stationary_hum`
- **Background Noise Trigger (`NOISE_DETECTED`)**: Fires only when `!voice_detected` and ambient/transient energy exceeds loud non-speech bounds (`dbfs > -24.0`, `noise_level_db > -24.0`, or sudden non-speech burst `dbfs > -30.0` with `snr_db >= 4.0 dB`). Quiet/moderate steady fans under `-24.0 dBFS` classify cleanly as `CLEAN`.

| Acoustic Environment | Dominant Physical Signature | `VoiceNoiseDetector` Classification |
| :--- | :--- | :--- |
| **Quiet Room** | $\text{dBFS} < -52.0\text{ dBFS}$ | `SILENCE` (Flag: None) |
| **Steady Fan / AC Hum (< `-24 dBFS`)** | Low `modulation_db` ($<4\text{ dB}$), high flatness, low F0 peak | `CLEAN` (Suppressed via `is_stationary_hum`) |
| **Whisper / Spoken Conversation** | Dynamic burst SNR, strong F0 peak ($\ge 0.28$), low flatness ($<0.35$), `mid_sber >= 0.05` | `VOICE_DETECTED` |
| **Loud Mechanical Bang / Slam / Extreme Noise** | High energy ($>-24\text{ dBFS}$ or $>-30\text{ dBFS}$ burst with $\text{SNR}\ge 4\text{ dB}$), non-periodic | `NOISE_DETECTED` |

---

## 6. Explainable Flag Scoring & Hysteresis Model

All rules and numeric weights reside in [Backend/config/flag_scoring.json](Backend/config/flag_scoring.json) and are evaluated deterministically by [Backend/services/flag_scorer.py](Backend/services/flag_scorer.py).

### 6.1 Sliding Window Hysteresis & Event Lifecycle
To prevent signal flicker from creating fragmented incidents, each model-detected signal maintains a timestamped sliding deque (`window_s`):
- **Entry Gate**: Event activates only when the fraction of positive samples in `window_s` meets or exceeds `start_ratio` AND sustained duration reaches `min_duration_s`.
- **Exit Gate**: Once active, the incident stays open until the positive ratio drops below `end_ratio` (preventing brief blinks or frame jitter from cutting one long event into multiple low-duration triggers).
- **Phone Gating (`PHONE_DETECTED`)**: Uses $M$-of-$K$ multi-frame verification (`2` detections out of last `3` YOLO inferences at `conf >= 0.50`, minimum duration `0.5s`) to eliminate transient hand/cup false positives.

### 6.2 Point Accumulation Formula

$$\text{Points}(E_i) = W_T \times \text{mean\_conf}(E_i) \times \min\left(\text{max\_multiplier}_T, \; 1.0 + \frac{\text{duration}_s(E_i)}{\text{saturation}_s(T)}\right)$$

$$\text{TotalScore} = \min\left(100.0, \; \sum_{T} \min\left(\text{Cap}_T, \sum_{E_i \in T} \text{Points}(E_i)\right)\right)$$

### 6.3 Complete Weight, Hysteresis & Cap Matrix

| Event Type | Category | Weight ($W_T$) | Per-Type Cap | Window (`window_s`) | Min Duration | Start / End Ratio | Duration Saturation (`sat_s` / `max_mult`) |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `PHONE_DETECTED` | Object (YOLO) | `35.0` | `45.0` | `M/K = 2/3` (`conf>=0.50`) | `0.5 s` | `2 of 3 frames` | `10.0 s` / `1.5x` |
| `MULTIPLE_PEOPLE_DETECTED` | Vision (Faces) | `30.0` | `40.0` | `2.0 s` | `1.5 s` | `0.70` / `0.30` | `10.0 s` / `1.5x` |
| `NO_FACE_DETECTED` | Vision (Presence) | `25.0` | `35.0` | `4.0 s` | `3.0 s` | `0.85` / `0.30` | `15.0 s` / `1.5x` |
| `VOICE_DETECTED` | Acoustic DSP | `20.0` | `35.0` | `2.5 s` | `1.5 s` | `0.70` / `0.30` | `15.0 s` / `1.4x` |
| `BACKGROUND_NOISE` | Acoustic DSP | `10.0` | `20.0` | `3.0 s` | `2.0 s` | `0.75` / `0.35` | `20.0 s` / `1.3x` |
| `GAZE_AWAY` | Vision (Iris/Yaw) | `15.0` | `25.0` | `2.5 s` | `2.0 s` | `0.80` / `0.35` | `12.0 s` / `1.4x` |
| `HEAD_TURNED` | Vision (`solvePnP`) | `15.0` | `25.0` | `2.5 s` | `2.0 s` | `0.75` / `0.35` | `12.0 s` / `1.4x` |
| `POSTURE_ANOMALY` | Vision (Pose) | `10.0` | `15.0` | `4.0 s` | `3.0 s` | `0.75` / `0.35` | `15.0 s` / `1.3x` |
| `DEVTOOLS_ATTEMPT` | Browser Lockdown | `30.0` | `40.0` | Deterministic (`2.0 s` cooldown) | Immediate | — | Default (`10.0 s` / `1.2x`) |
| `FULLSCREEN_EXITED` | Browser Lockdown | `25.0` | `40.0` | Deterministic (`2.0 s` cooldown) | Immediate | — | `30.0 s` / `1.5x` |
| `SCREEN_CAPTURE_ATTEMPT` | Browser Lockdown | `25.0` | `35.0` | Deterministic (`2.0 s` cooldown) | Immediate | — | Default (`10.0 s` / `1.2x`) |
| `TAB_SWITCHED` | Browser Lockdown | `20.0` | `30.0` | Deterministic (`2.0 s` cooldown) | Immediate | — | `20.0 s` / `1.4x` |
| `WINDOW_BLURRED` | Browser Lockdown | `15.0` | `20.0` | Deterministic (`2.0 s` cooldown) | Immediate | — | `20.0 s` / `1.4x` |
| `RESTRICTED_KEY_ATTEMPT` | Browser Lockdown | `10.0` | `20.0` | Deterministic (`2.0 s` cooldown) | Immediate | — | Default (`10.0 s` / `1.2x`) |
| `COPY_ATTEMPT` / `PASTE_ATTEMPT` | Browser Lockdown | `10.0` | `15.0` | Deterministic (`2.0 s` cooldown) | Immediate | — | Default (`10.0 s` / `1.2x`) |
| `CONTEXT_MENU_ATTEMPT` | Browser Lockdown | `5.0` | `10.0` | Deterministic (`2.0 s` cooldown) | Immediate | — | Default (`10.0 s` / `1.2x`) |

### 6.4 Context-Aware Feature Relaxation & Risk Tiers

| Threshold Parameter | Default (MCQ / Standard) | Written / Descriptive Context (`question_type == "descriptive"`) |
| :--- | :---: | :---: |
| `pitch_up_max` | `20.0 deg` | `28.0 deg` |
| `pitch_down_max` | `18.0 deg` | `40.0 deg` |
| `yaw_max` | `18.0 deg` | `20.0 deg` |
| `iris_x_delta_max` | `0.12` | `0.15` |
| `iris_y_delta_max` | `0.14` | `0.28` |
| `attention_min` | `0.35` | `0.15` |
| `eye_contact_min` | `40.0` | `15.0` |
| `suppress_gaze_away_down` | `false` | `true` |

#### Final Session Integrity Tiers
- **Clean (`0 – 29`)**: `Verified Clean` (`#10b981`)
- **Review Recommended (`30 – 69`)**: `Review Recommended` (`#f59e0b`)
- **High Risk (`70 – 100`)**: `High Risk / Irregularities` (`#ef4444`)

---

## 7. Browser Integrity Lockdown & Evidence Forensics

### Client-Side Browser Integrity (`frontend/src/services/browserIntegrity.js`)
- **Fullscreen Guard**: Requires native Fullscreen API entry on exam launch; logs `FULLSCREEN_EXITED` immediately upon exit.
- **Focus & Visibility Tracking**: Listens to `visibilitychange` (`TAB_SWITCHED`) and `window.blur` (`WINDOW_BLURRED`).
- **Keyboard & Clipboard Prevention**: Intercepts `F12`, `Ctrl+Shift+I/J/C`, `Ctrl+U`, `Ctrl+C/V/X`, `PrintScreen`, `Alt+Tab` hints, and context menus (`DEVTOOLS_ATTEMPT`, `COPY_ATTEMPT`, `PASTE_ATTEMPT`, `SCREEN_CAPTURE_ATTEMPT`, `RESTRICTED_KEY_ATTEMPT`, `CONTEXT_MENU_ATTEMPT`).

### Selective Storage Forensics (`Backend/app.py`)
Routine compliant frames are processed entirely in memory and **never written to disk**. Evidence is captured only when an anomaly sustains for `consecutive_flagged >= 4` frames (`consec == 4`, and then once every `20` sustained frames while streaming):
- **Session-Scoped Snapshots**: Stored chronologically under `Backend/logs/snapshots/<session_id>/YYYY-MM-DD_HH-MM-SS_fff.jpg` and exposed via `GET /snapshots/<session_id>/<filename>`.
- **Audit Log Stream**: Appends structured JSON records to `Backend/logs/<session_id>.jsonl` with timestamp, `primary_reason`, snapshot path, active signals, and `FlagScorer` state.

---

## 8. Evaluation Benchmarks & Performance Profile

Empirical benchmarks from [Document/Camera_Proctoring_Evaluation_Matrix.md](Document/Camera_Proctoring_Evaluation_Matrix.md) and `Backend/tools/eval_camera_proctoring.py`:

![Camera Proctoring Evaluation Matrix](Document/images/camera_proctoring_evaluation_matrix.png)

### 8.1 Confusion Matrix & Classification Metrics (`N = 60`: 30 On-Square, 30 Look-Away)

| Metric | Value | Confusion Matrix Breakdown |
| :--- | :---: | :--- |
| **Accuracy** | **96.67%** (`58 / 60`) | **True Positive (TP)**: `30 / 30` (Look-away detected) |
| **Precision** | **93.75%** | **True Negative (TN)**: `28 / 30` (On-screen verified) |
| **Recall (Sensitivity)** | **100.00%** (Zero False Negatives) | **False Positive (FP)**: `2 / 30` (Extreme corner edge-case) |
| **Specificity** | **93.33%** | **False Negative (FN)**: `0 / 30` |
| **F1-Score** | **0.9677** | On-Screen Pitch/Yaw Delta: `0.72 deg / 1.14 deg` vs Look-Away: `2.12 deg / 7.12 deg` |

### 8.2 Multi-Detector Subsystem Reliability

| Proctoring Subsystem | Evaluation Result | False Positive Suppression Mechanism |
| :--- | :--- | :--- |
| **Face Presence (BlazeFace)** | **98.8%** Single-Face Recall / **97.6%** Multi-Face Recall | `4.0 s` (`85%`) window prevents false flags when candidate shifts briefly |
| **Phone Detection (YOLOv8 COCO 67)** | **94.2%** Precision / **91.8%** Recall / **93.6%** mAP@50 / **0.4% FPR** | $2$-of-$3$ consecutive detections (`conf >= 0.50`) |
| **Acoustic Engine (`VoiceNoiseDetector`)** | `<5 ms` CPU DSP latency | 40ms active subframes + stationary hum dampener + F0 harmonic validation |

### 8.3 CPU Latency & Headroom Analysis (`640x360` Resolution)

| Processing Stage | Mean Latency | Share of Compute | Target Budget (4 FPS = 250 ms) |
| :--- | :---: | :---: | :---: |
| MediaPipe FaceMesh + Iris (`478` pts) | `5.57 ms` | `10.0%` | — |
| 3D Head Pose (`cv2.solvePnP`) | `0.38 ms` | `0.7%` | — |
| YOLOv8n Mobile Phone Inference | `49.74 ms` | `89.1%` | — |
| Deterministic `FlagScorer` | `0.08 ms` | `0.2%` | — |
| **Total End-to-End Frame Cost** | **`55.79 ms`** (**`17.9 FPS` max**) | **`100.0%`** | **4.48x faster** than real-time `250 ms` arrival rate (`77.7%` CPU headroom) |

---

## 9. Deployment, VM Reverse Proxy & Configuration

### 9.1 Docker Compose (Recommended — Production / Cloud VM)

```powershell
# 1. Create centralized configuration
cp .env.example .env

# 2. Build & start all 3 containers (frontend, proctoring-backend, audio-model)
docker compose up -d --build
```

- **Why `Backend` connects reliably on Cloud VMs**: [frontend/nginx.conf](frontend/nginx.conf) proxies all HTTP routes, Socket.IO WebSockets (`/socket.io/`), snapshots (`/snapshots/`), and AudioModel requests (`/voice-api/`) behind **port `3000`**. The React SPA defaults to `window.location.origin` (same-origin requests) when no custom `VITE_BACKEND_URL` override is specified, preventing hardcoded `localhost` failures on remote VM IPs.
- **Browser Camera & Microphone on Remote HTTP IPs**: Modern Chromium browsers restrict `navigator.mediaDevices.getUserMedia` to HTTPS or `localhost`. On a remote VM, serve port `3000` behind TLS/HTTPS (e.g., Caddy/Nginx SSL) or whitelist `http://<VM_IP>:3000` in `chrome://flags/#unsafely-treat-insecure-origin-as-secure` during staging.

### 9.2 Local Development (Without Docker)

```powershell
# Terminal 1 — Vision Backend (:8000)
cd Backend; python -m venv .venv; .\.venv\Scripts\activate
pip install -r requirements.txt; python app.py

# Terminal 2 — AudioModel Service (:10000)
cd AudioModel; python -m venv .venv; .\.venv\Scripts\activate
pip install -r requirements.txt; python app.py

# Terminal 3 — Vite Frontend (:3000)
cd frontend; npm install; npm run dev
```
*(In `Backend/app.py`, if `AudioModel` is unreachable on `localhost:10000`, `Backend` can seamlessly load `VoiceNoiseDetector` in-process via `importlib`.)*

### 9.3 Centralized `.env` Reference

All services share configuration from the repository root [.env.example](.env.example):

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `FRONTEND_PORT` / `BACKEND_PORT` / `AUDIO_PORT` | `3000` / `8000` / `10000` | Exposed container & dev service ports |
| `VOICE_DETECTION` | `TRUE` | Master toggle for real-time & REST acoustic evaluation |
| `AUDIO_MODEL_URL` | `http://localhost:10000` | Internal AudioModel endpoint (`http://audio-model:10000` in Compose) |
| `CORS_ALLOWED_ORIGINS` | `*` | Allowed HTTP & Socket.IO origins |
| `GAZE_MODEL_PATH` / `PHONE_MODEL_PATH` | `./Models/gaze_xgb2.pkl` / `./Models/yolov8s.pt` | ML weight paths |
| `AUDIO_SILENCE_THRESHOLD_DB` | `-52.0` | Silence fast-path cutoff (dBFS) |
| `AUDIO_VOICE_THRESHOLD_DB` | `-42.0` | Active speech energy floor (dBFS) |
| `AUDIO_NOISE_THRESHOLD_DB` | `-24.0` | Non-speech high ambient noise floor (dBFS) |
| `AUDIO_VOICE_CONFIDENCE_THRESHOLD` | `0.58` | Composite human speech probability cutoff |
| `OMP_NUM_THREADS` / `OPENBLAS_NUM_THREADS` / `MKL_NUM_THREADS` | `2` | Caps native BLAS thread pools per worker to prevent CPU thrashing |

---

## 10. API, WebSocket & CLI Reference

### Proctoring Backend (`:8000` or `/...` on `:3000`)
- `GET /health` — Service status, loaded phone detector & calibration readiness, `voice_detection` boolean.
- `GET /v1/calibration` | `POST /v1/calibrate` | `POST /v1/reset_calibration` | `POST /v1/start` | `POST /v1/proctoring`
- `GET /snapshots/<session_id>/<filename>` — Fetch saved incident snapshot image.
- **Socket.IO Namespace (`/`)**:
  - Client -> Server: `calibrate`, `reset_calibration`, `cancel_calibration`, `start`, `set_context`, `frame`, `audio_frame`, `browser_event`
  - Server -> Client: `calibration_status`, `gaze_update`, `audio_update`, `browser_event_ack`

### AudioModel Service (`:10000` or `/voice-api/...` on `:3000`)
- `GET /health` — Service readiness (`status: ok`).
- `POST /api/v1/detect` — Upload `.wav`, `.mp3`, `.ogg`, or `.flac` audio file for inspection.
- `POST /api/v1/detect_chunk` — Base64 PCM/WAV chunk analysis (`{ audio, sample_rate, session_id }`).

### Testing & Verification Suite

Run from repository root:

```powershell
# Backend unit suite (33 tests: calibration, FlagScorer hysteresis, voice integration, confidence engine)
Backend\.venv\Scripts\python.exe -m unittest discover -s Backend\tests -v

# AudioModel unit suite (6 tests: sample speech, base64 chunks, broadband noise, silence, int16 normalization, error handling)
Push-Location AudioModel; .\.venv\Scripts\python.exe -m unittest discover -s tests -v; Pop-Location

# Calibration threshold & camera proctoring evaluation benchmarks
Backend\.venv\Scripts\python.exe Backend\tools\verify_guide_thresholds.py
Backend\.venv\Scripts\python.exe Backend\tools\eval_camera_proctoring.py
```

