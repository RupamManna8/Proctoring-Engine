import { useState, useEffect, useCallback } from 'react';
import { checkProctoringHealth } from '../services/proctoringApi';
import { checkVoiceHealth } from '../services/voiceApi';

export function useServerHealth(proctoringUrl, voiceUrl, checkVoice = false) {
  const [proctoringOnline, setProctoringOnline] = useState(false);
  const [voiceOnline, setVoiceOnline] = useState(false);
  const [isChecking, setIsChecking] = useState(false);

  const checkHealth = useCallback(async () => {
    setIsChecking(true);
    try {
      const procRes = await checkProctoringHealth(proctoringUrl);
      setProctoringOnline(Boolean(procRes?.ok));

      if (checkVoice && voiceUrl) {
        const voiceRes = await checkVoiceHealth(voiceUrl);
        setVoiceOnline(Boolean(voiceRes?.ok));
      } else {
        setVoiceOnline(false);
      }
    } catch {
      // Ignore health check errors
    } finally {
      setIsChecking(false);
    }
  }, [proctoringUrl, voiceUrl, checkVoice]);

  useEffect(() => {
    checkHealth();
    const interval = setInterval(checkHealth, 10000);
    return () => clearInterval(interval);
  }, [checkHealth]);

  return { proctoringOnline, voiceOnline, isChecking, refetch: checkHealth };
}

