import base64
import unittest
from pathlib import Path

import numpy as np

from app.services.voice_noise_detector import VoiceNoiseDetector


class VoiceNoiseDetectorTests(unittest.TestCase):
    def setUp(self) -> None:
        self.detector = VoiceNoiseDetector()

    def test_detects_voice_in_sample_recording(self) -> None:
        sample_path = Path(__file__).resolve().parents[1] / "harvard.wav"

        result = self.detector.analyze(sample_path)

        self.assertTrue(result["voice_detected"])
        self.assertFalse(result["noise_detected"])
        self.assertEqual(result["status"], "VOICE_DETECTED")

    def test_detects_voice_from_base64_audio_chunk(self) -> None:
        sample_path = Path(__file__).resolve().parents[1] / "harvard.wav"
        audio_chunk = base64.b64encode(sample_path.read_bytes()).decode("ascii")

        result = self.detector.analyze(audio_chunk, sample_rate=16000)

        self.assertTrue(result["voice_detected"])

    def test_detects_stationary_broadband_noise(self) -> None:
        noise = np.random.default_rng(42).normal(0, 0.08, 16000 * 3).astype(np.float32)

        result = self.detector.analyze(noise)

        self.assertFalse(result["voice_detected"])
        self.assertTrue(result["noise_detected"])
        self.assertEqual(result["status"], "NOISE_DETECTED")

    def test_silence_is_reported_without_voice_or_noise(self) -> None:
        result = self.detector.analyze(np.zeros(16000, dtype=np.float32))

        self.assertFalse(result["voice_detected"])
        self.assertFalse(result["noise_detected"])
        self.assertEqual(result["status"], "SILENCE")

    def test_integer_arrays_are_normalized_before_analysis(self) -> None:
        samples = np.full(16000, 3277, dtype=np.int16)

        result = self.detector.analyze(samples)

        self.assertAlmostEqual(result["details"]["dbfs"], -20.0, delta=0.1)

    def test_invalid_audio_raises_a_decode_error(self) -> None:
        with self.assertRaisesRegex(ValueError, "Unsupported or invalid audio file"):
            self.detector.analyze(b"not an audio file", allow_raw_pcm=False)


if __name__ == "__main__":
    unittest.main()
