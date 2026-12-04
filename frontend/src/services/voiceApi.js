/**
 * Voice / AudioModel API service
 */

export async function checkVoiceHealth(baseUrl) {
  if (!baseUrl) return { ok: false };
  try {
    const res = await fetch(`${baseUrl}/health`, {
      method: 'GET',
      mode: 'cors',
      signal: AbortSignal.timeout(2000)
    });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      return { ok: true, ...data };
    }
  } catch {
    return { ok: false };
  }
  return { ok: false };
}

export async function detectVoiceAndNoise(baseUrl, fileOrBlob) {
  const formData = new FormData();
  const filename = fileOrBlob.name || 'recorded_audio.wav';
  formData.append('file', fileOrBlob, filename);

  const res = await fetch(`${baseUrl}/api/v1/detect`, {
    method: 'POST',
    headers: {
      Accept: 'application/json'
    },
    body: formData
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errorMsg = payload?.detail?.message || payload?.detail || payload?.error?.message || payload?.error || `Detection failed (${res.status})`;
    throw new Error(errorMsg);
  }

  return payload;
}

export async function fetchSampleAudio(proctoringUrl, voiceUrl) {
  // Try proctoring backend first then voice backend
  let res = await fetch(`${proctoringUrl}/sample-audio`).catch(() => null);
  if (!res || !res.ok) {
    res = await fetch(`${voiceUrl}/sample-audio`).catch(() => null);
  }

  if (res && res.ok) {
    const blob = await res.blob();
    return new File([blob], 'harvard.wav', { type: 'audio/wav' });
  }

  throw new Error('Sample audio not found on either backend');
}

