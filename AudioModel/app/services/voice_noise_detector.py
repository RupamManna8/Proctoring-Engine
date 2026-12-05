from __future__ import annotations

import base64
import binascii
import io
import math
import os
from pathlib import Path
from typing import Any, Optional, Union

import numpy as np
import soundfile as sf


class VoiceNoiseDetector:
    """
    Lightweight background voice and ambient noise detector using NumPy and SoundFile.
    """

    def __init__(
        self,
        silence_threshold_db: Optional[float] = None,
        voice_threshold_db: Optional[float] = None,
        noise_threshold_db: Optional[float] = None,
        voice_confidence_threshold: Optional[float] = None,
    ) -> None:
        self.silence_threshold_db = float(
            silence_threshold_db if silence_threshold_db is not None else os.getenv("AUDIO_SILENCE_THRESHOLD_DB", "-52.0")
        )
        self.voice_threshold_db = float(
            voice_threshold_db if voice_threshold_db is not None else os.getenv("AUDIO_VOICE_THRESHOLD_DB", "-42.0")
        )
        self.noise_threshold_db = float(
            noise_threshold_db if noise_threshold_db is not None else os.getenv("AUDIO_NOISE_THRESHOLD_DB", "-24.0")
        )
        self.voice_confidence_threshold = float(
            voice_confidence_threshold if voice_confidence_threshold is not None else os.getenv("AUDIO_VOICE_CONFIDENCE_THRESHOLD", "0.58")
        )

    def _load_audio(
        self,
        audio_input: Union[str, Path, bytes, np.ndarray, io.BytesIO],
        sample_rate: int = 16000,
        allow_raw_pcm: bool = True,
    ) -> tuple[np.ndarray, int]:
        """Convert any supported audio input into a 1D float32 NumPy array normalized to [-1.0, 1.0]."""
        if sample_rate <= 0:
            raise ValueError("Sample rate must be a positive number")

        if isinstance(audio_input, np.ndarray):
            data = audio_input
            if np.issubdtype(data.dtype, np.integer):
                data = data.astype(np.float32) / float(np.iinfo(data.dtype).max + 1)
            else:
                data = data.astype(np.float32)
            if data.ndim > 1:
                data = np.mean(data, axis=-1)
            return data, sample_rate

        raw_bytes = None

        # Base64 string decode
        if isinstance(audio_input, str):
            encoded_audio = audio_input.split(";base64,", 1)[-1]
            try:
                raw_bytes = base64.b64decode(encoded_audio, validate=True)
                audio_input = io.BytesIO(raw_bytes)
            except (binascii.Error, ValueError):
                # If not base64, assume it's a file path
                audio_input = Path(audio_input)

        if isinstance(audio_input, bytes):
            raw_bytes = audio_input
            audio_input = io.BytesIO(audio_input)

        try:
            data, sr = sf.read(audio_input, dtype="float32")
            if data.ndim > 1:
                data = np.mean(data, axis=-1)
            return data, sr
        except (OSError, RuntimeError, TypeError, ValueError) as audio_error:
            # Support raw 16-bit PCM chunks when a file decoder is not applicable.
            if not allow_raw_pcm:
                raise ValueError("Unsupported or invalid audio file") from audio_error

            if raw_bytes is None:
                if isinstance(audio_input, io.BytesIO):
                    audio_input.seek(0)
                    raw_bytes = audio_input.read()
                elif isinstance(audio_input, Path) and audio_input.is_file():
                    raw_bytes = audio_input.read_bytes()

            if raw_bytes and len(raw_bytes) >= 100:
                payload = raw_bytes
                if len(payload) > 44 and payload[:4] == b"RIFF":
                    payload = payload[44:]
                data16 = np.frombuffer(payload, dtype=np.int16).astype(np.float32) / 32768.0
                if len(data16) > 0 and not np.all(np.isnan(data16)):
                    return data16, sample_rate
            raise ValueError(
                "Unable to decode audio: expected a supported audio file or raw PCM data"
            ) from audio_error

    def analyze(
        self,
        audio_input: Union[str, Path, bytes, np.ndarray, io.BytesIO],
        sample_rate: int = 16000,
        allow_raw_pcm: bool = True,
    ) -> dict[str, Any]:
        """
        Analyze audio input and detect human voice presence, background noise level, and SNR.
        
        Returns:
            dict containing:
                voice_detected (bool)
                voice_confidence (float 0.0 - 1.0)
                noise_detected (bool)
                noise_level_db (float)
                snr_db (float)
                status ("VOICE_DETECTED" | "NOISE_DETECTED" | "VOICE_AND_NOISE" | "CLEAN" | "SILENCE")
                details (dict of acoustic measurements)
                message (str)
        """
        data, sr = self._load_audio(audio_input, sample_rate, allow_raw_pcm)

        n_samples = len(data)
        if n_samples == 0:
            return {
                "voice_detected": False,
                "voice_confidence": 0.0,
                "noise_detected": False,
                "noise_level_db": -60.0,
                "snr_db": 0.0,
                "status": "SILENCE",
                "details": {"rms": 0.0, "dbfs": -100.0},
                "message": "Empty audio buffer",
            }

        # 1. Energy & Root-Mean-Square (RMS)
        rms = float(np.sqrt(np.mean(data ** 2)))
        dbfs = float(20.0 * math.log10(max(rms, 1e-7)))

        # Absolute silence fast-path
        if dbfs < self.silence_threshold_db:
            return {
                "voice_detected": False,
                "voice_confidence": 0.0,
                "noise_detected": False,
                "noise_level_db": round(dbfs, 1),
                "snr_db": 0.0,
                "status": "SILENCE",
                "details": {
                    "rms": round(rms, 6),
                    "dbfs": round(dbfs, 1),
                    "noise_floor_db": round(dbfs, 1),
                    "speech_band_ratio": 0.0,
                    "spectral_flatness": 1.0,
                    "zcr": 0.0,
                },
                "message": "Room is silent",
            }

        # 2. Adaptive Noise Floor & Active Speech Segment Extraction
        # Partition data into 40ms subframes so pauses/fan-hum do not dilute speech cues
        subframe_len = max(1, int(sr * 0.04))
        n_subframes = len(data) // subframe_len
        if n_subframes >= 4:
            subframes = data[: n_subframes * subframe_len].reshape(n_subframes, subframe_len)
            sub_rms = np.sqrt(np.mean(subframes ** 2, axis=1))
            sub_db = 20.0 * np.log10(np.maximum(sub_rms, 1e-7))
            # 15th percentile represents ambient noise floor
            noise_floor_rms = float(np.percentile(sub_rms, 15))
            noise_level_db = float(20.0 * math.log10(max(noise_floor_rms, 1e-7)))
            p90_db = float(np.percentile(sub_db, 90))
            modulation_db = float(max(0.0, p90_db - noise_level_db))
            active_mask = sub_rms >= max(noise_floor_rms * 1.40, 1e-5)
            if np.sum(active_mask) >= 2:
                active_data = subframes[active_mask].reshape(-1)
                active_rms = float(np.sqrt(np.mean(active_data ** 2)))
                active_dbfs = float(20.0 * math.log10(max(active_rms, 1e-7)))
            else:
                active_data = data
                active_dbfs = dbfs
        else:
            noise_level_db = dbfs - 10.0
            modulation_db = 0.0
            active_data = data
            active_dbfs = dbfs

        snr_db = float(max(0.0, active_dbfs - noise_level_db))

        # 3. Fast FFT for Frequency & Spectral Analysis on active segment
        n_active = len(active_data)
        n_fft = 1 << (2 * n_active - 1).bit_length()
        # Cap FFT size for very long clips to maintain sub-15ms speed
        if n_fft > 65536:
            n_fft = 65536
            data_segment = active_data[:n_fft]
        else:
            data_segment = active_data

        fx = np.fft.rfft(data_segment, n=n_fft)
        power = np.abs(fx) ** 2
        freqs = np.fft.rfftfreq(n_fft, 1.0 / sr)

        # 4. Speech Band Energy Ratio (SBER) & Mid-Formant Band (300-3400 Hz)
        speech_mask = (freqs >= 100.0) & (freqs <= 3500.0)
        mid_speech_mask = (freqs >= 300.0) & (freqs <= 3400.0)
        total_power = float(np.sum(power)) + 1e-12
        speech_power = float(np.sum(power[speech_mask]))
        sber = float(speech_power / total_power)
        mid_sber = float(np.sum(power[mid_speech_mask]) / total_power)

        # 5. Spectral Flatness (Wiener Entropy)
        # Flat spectrum = white noise / fan; Peak spectrum = tonal human speech
        log_power = np.log(power + 1e-12)
        geom_mean = np.exp(np.mean(log_power))
        arith_mean = np.mean(power) + 1e-12
        spectral_flatness = float(geom_mean / arith_mean)

        # 6. Windowed FFT-based Pitch Autocorrelation (Fundamental F0: 80 Hz to 350 Hz)
        # 80ms subwindows prevent pitch contour drift across 1s from smearing harmonic peaks
        win_len = max(int(sr * 0.08), 320)
        min_lag = max(1, int(sr / 350.0))
        max_lag_cfg = int(sr / 80.0)
        pitch_peaks = []
        if len(data_segment) >= win_len:
            step = max(1, win_len // 2)
            for start in range(0, len(data_segment) - win_len + 1, step):
                w = data_segment[start : start + win_len]
                w_fft = np.fft.rfft(w, n=2 * len(w))
                corr = np.fft.irfft(w_fft * np.conj(w_fft))[: len(w)]
                norm = float(corr[0]) + 1e-10
                max_lag = min(len(corr) - 1, max_lag_cfg)
                if max_lag > min_lag:
                    pitch_peaks.append(float(np.max(corr[min_lag:max_lag]) / norm))
            pitch_peak = float(np.percentile(pitch_peaks, 80)) if pitch_peaks else 0.0
        else:
            corr = np.fft.irfft(fx * np.conj(fx))[: len(data_segment)]
            norm = float(corr[0]) + 1e-10
            max_lag = min(len(corr) - 1, max_lag_cfg)
            pitch_peak = float(np.max(corr[min_lag:max_lag]) / norm) if max_lag > min_lag else 0.0

        # 7. Zero Crossing Rate (ZCR)
        zcr = float(np.mean(np.abs(np.diff(np.signbit(data)))))

        # 8. Acoustic voice confidence
        # Voice features: speech-band ratio, low spectral flatness, periodic pitch, sufficient dBFS, dynamic SNR
        sber_score = float(np.clip((sber - 0.35) / 0.30, 0.0, 1.0))
        peak_score = float(np.clip((0.35 - spectral_flatness) / 0.30, 0.0, 1.0))
        pitch_score = float(np.clip((pitch_peak - 0.18) / 0.25, 0.0, 1.0))
        energy_score = float(np.clip((active_dbfs - self.voice_threshold_db) / 18.0, 0.0, 1.0))
        snr_score = float(np.clip((snr_db - 2.0) / 8.0, 0.0, 1.0))

        # Stationary sounds (fans, AC, coolers, motor hums) exhibit low temporal modulation across 40ms subframes
        is_stationary_hum = (snr_db < 3.5) and (modulation_db < 4.0)

        voice_confidence = (
            0.25 * sber_score +
            0.25 * peak_score +
            0.20 * pitch_score +
            0.15 * energy_score +
            0.15 * snr_score
        )
        if is_stationary_hum:
            voice_confidence *= 0.25
        voice_confidence = float(np.clip(voice_confidence, 0.0, 1.0))

        # 9. Detection Decision
        # Rejection of continuous stationary noises (fans, AC, coolers, white noise):
        # - Vocal periodicity: Human voice produces harmonic pitch peaks (pitch_peak >= 0.28).
        # - Dynamic modulation: Speech bursts must modulate above the ambient floor (not stationary hum).
        # - Formant concentration: Speech has structured formants in 300-3400 Hz (spectral_flatness < 0.35).
        is_pitch_vocal = pitch_peak >= 0.28
        has_vocal_formants = (mid_sber >= 0.05) and (spectral_flatness < 0.35)

        voice_detected = bool(
            voice_confidence >= self.voice_confidence_threshold and
            active_dbfs > self.voice_threshold_db and
            is_pitch_vocal and
            has_vocal_formants and
            not is_stationary_hum
        )
        
        # Background noise: ignore continuous stationary fans/AC under noise_threshold_db (-24 dBFS);
        # flag only very loud ambient levels OR loud dynamic non-speech bursts (> -30 dBFS with SNR >= 4 dB).
        noise_detected = bool(
            not voice_detected and (
                (dbfs > self.noise_threshold_db) or
                (noise_level_db > self.noise_threshold_db) or
                (dbfs > -30.0 and snr_db >= 4.0)
            )
        )

        # Status categorization
        if voice_detected and noise_detected:
            status = "VOICE_AND_NOISE"
            message = "Both background voice and elevated ambient noise detected"
        elif voice_detected:
            status = "VOICE_DETECTED"
            message = "Human voice or conversation detected in background"
        elif noise_detected:
            status = "NOISE_DETECTED"
            message = f"Elevated background noise detected ({noise_level_db:.1f} dBFS)"
        elif dbfs < self.silence_threshold_db + 4.0:
            status = "SILENCE"
            message = "Room is quiet"
        else:
            status = "CLEAN"
            message = "Normal ambient acoustic environment"

        return {
            "voice_detected": voice_detected,
            "voice_confidence": round(voice_confidence, 3),
            "noise_detected": noise_detected,
            "noise_level_db": round(noise_level_db, 1),
            "snr_db": round(snr_db, 1),
            "status": status,
            "details": {
                "rms": round(rms, 6),
                "dbfs": round(dbfs, 1),
                "noise_floor_db": round(noise_level_db, 1),
                "speech_band_ratio": round(sber, 3),
                "spectral_flatness": round(spectral_flatness, 4),
                "pitch_autocorr": round(pitch_peak, 3),
                "zcr": round(zcr, 3),
            },
            "message": message,
        }
