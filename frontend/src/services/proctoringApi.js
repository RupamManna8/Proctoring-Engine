/**
 * Proctoring Backend API service
 */

async function throwApiError(res, action) {
  let detail = '';
  try {
    const body = await res.json();
    detail = body.error || body.message || body.status || '';
  } catch {
    detail = await res.text().catch(() => '');
  }
  throw new Error(`${action} failed with status ${res.status}${detail ? `: ${detail}` : ''}`);
}

export async function checkProctoringHealth(baseUrl) {
  try {
    const res = await fetch(`${baseUrl}/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(3500)
    });
    if (!res.ok) return { ok: false, status: res.status };
    const data = await res.json();
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

export async function calibrateProctoring(baseUrl, sessionId) {
  const res = await fetch(`${baseUrl}/v1/calibrate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session_id: sessionId })
  });
  if (!res.ok) await throwApiError(res, 'Calibration request');
  return await res.json();
}

export async function resetProctoringCalibration(baseUrl, sessionId) {
  const res = await fetch(`${baseUrl}/v1/reset_calibration`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session_id: sessionId })
  });
  if (!res.ok) await throwApiError(res, 'Reset calibration request');
  return await res.json();
}

export async function startProctoringStream(baseUrl, sessionId, baseline = null) {
  const payload = { session_id: sessionId };
  if (baseline) payload.baseline = baseline;

  const res = await fetch(`${baseUrl}/v1/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!res.ok) await throwApiError(res, 'Start request');
  return await res.json();
}

export async function sendProctoringFrame(baseUrl, sessionId, frameBase64) {
  const res = await fetch(`${baseUrl}/v1/proctoring`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      session_id: sessionId,
      frame_base64: frameBase64
    })
  });
  if (!res.ok) await throwApiError(res, 'Frame processing request');
  return await res.json();
}

