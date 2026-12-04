/**
 * Secure Browser Integrity & Lockdown Guardian
 * Enforces fullscreen and blocks prohibited proctoring shortcuts:
 * - F12, Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+Shift+C (DevTools)
 * - Ctrl+U (View Page Source)
 * - Ctrl+P (Print)
 * - Ctrl+S (Save)
 * - F5, Ctrl+R (Reload)
 * - Ctrl+C, Ctrl+V, Ctrl+X (Copy/Paste/Cut)
 * - PrintScreen (Screen Capture)
 * - Right-click context menu
 * - Focus loss and Tab switching
 */

export function installBrowserIntegrity({ sessionId, emit, onWarning }) {
  const triggerViolation = (eventType, warningMessage, metadata = {}) => {
    if (onWarning && warningMessage) {
      onWarning(warningMessage);
    }
    if (emit) {
      emit({
        event: eventType,
        session_id: sessionId,
        timestamp: new Date().toISOString(),
        metadata
      });
    }
  };

  // 1. Keyboard Lockdown: Intercept restricted keys
  const keydownHandler = (e) => {
    const isCtrlOrMeta = e.ctrlKey || e.metaKey;

    // F12 -> DevTools
    if (e.key === 'F12') {
      e.preventDefault();
      e.stopPropagation();
      triggerViolation('DEVTOOLS_ATTEMPT', 'F12 Developer Tools shortcut is prohibited during the exam.', { key: 'F12' });
      return false;
    }

    // Ctrl+Shift+I / J / C -> DevTools Inspect
    if (isCtrlOrMeta && e.shiftKey && ['i', 'j', 'c'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      e.stopPropagation();
      triggerViolation('DEVTOOLS_ATTEMPT', 'Developer Tools inspection shortcut is prohibited.', { key: e.key });
      return false;
    }

    // Ctrl+U -> View Page Source
    if (isCtrlOrMeta && e.key.toLowerCase() === 'u') {
      e.preventDefault();
      e.stopPropagation();
      triggerViolation('RESTRICTED_KEY_ATTEMPT', 'Viewing source code is disabled during proctored exams.', { key: 'Ctrl+U' });
      return false;
    }

    // Ctrl+P -> Print
    if (isCtrlOrMeta && e.key.toLowerCase() === 'p') {
      e.preventDefault();
      e.stopPropagation();
      triggerViolation('RESTRICTED_KEY_ATTEMPT', 'Printing pages is prohibited.', { key: 'Ctrl+P' });
      return false;
    }

    // Ctrl+S -> Save Page
    if (isCtrlOrMeta && e.key.toLowerCase() === 's') {
      e.preventDefault();
      e.stopPropagation();
      triggerViolation('RESTRICTED_KEY_ATTEMPT', 'Saving pages is prohibited.', { key: 'Ctrl+S' });
      return false;
    }

    // F5 or Ctrl+R -> Reload
    if (e.key === 'F5' || (isCtrlOrMeta && e.key.toLowerCase() === 'r')) {
      e.preventDefault();
      e.stopPropagation();
      triggerViolation('RESTRICTED_KEY_ATTEMPT', 'Page reload is disabled during active exam session.', { key: e.key });
      return false;
    }

    // Copy / Paste / Cut shortcuts
    if (isCtrlOrMeta && ['c', 'v', 'x'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      e.stopPropagation();
      const action = e.key.toLowerCase() === 'c' ? 'Copy' : e.key.toLowerCase() === 'v' ? 'Paste' : 'Cut';
      triggerViolation(
        action === 'Paste' ? 'PASTE_ATTEMPT' : 'COPY_ATTEMPT',
        `${action} shortcut (Ctrl+${e.key.toUpperCase()}) is disabled to maintain academic integrity.`,
        { action }
      );
      return false;
    }

    // PrintScreen -> Screen capture attempt
    if (e.key === 'PrintScreen' || e.code === 'PrintScreen') {
      e.preventDefault();
      e.stopPropagation();
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText('');
        }
      } catch {}
      triggerViolation('SCREEN_CAPTURE_ATTEMPT', 'Screenshot / PrintScreen capture is disabled during proctoring.', { key: 'PrintScreen' });
      return false;
    }

    // Alt key or Meta key -> warning on potential app switch
    if (e.key === 'Alt' || e.key === 'Meta') {
      triggerViolation('RESTRICTED_KEY_ATTEMPT', 'System navigation key pressed. Stay focused on the exam screen.', { key: e.key });
    }
  };

  // 2. Right-click context menu disable
  const contextMenuHandler = (e) => {
    e.preventDefault();
    e.stopPropagation();
    triggerViolation('CONTEXT_MENU_ATTEMPT', 'Right-click context menu is disabled during the exam.');
    return false;
  };

  // 3. Copy / Paste / Cut event blocking
  const copyHandler = (e) => {
    e.preventDefault();
    triggerViolation('COPY_ATTEMPT', 'Copying content from exam screen is prohibited.');
  };

  const pasteHandler = (e) => {
    e.preventDefault();
    triggerViolation('PASTE_ATTEMPT', 'Pasting content into exam fields is prohibited.');
  };

  const cutHandler = (e) => {
    e.preventDefault();
    triggerViolation('COPY_ATTEMPT', 'Cutting content is prohibited.');
  };

  // 4. Tab visibility & focus change
  const visibilityHandler = () => {
    if (document.hidden) {
      triggerViolation('TAB_SWITCHED', 'SECURITY ALERT: Tab switched away from exam!', { visibility: document.visibilityState });
    } else {
      triggerViolation('TAB_VISIBLE', '', { visibility: document.visibilityState });
    }
  };

  const blurHandler = () => {
    triggerViolation('WINDOW_BLURRED', 'Focus lost: Window or app switch detected!');
  };

  const focusHandler = () => {
    triggerViolation('WINDOW_FOCUSED', '');
  };

  // 5. Fullscreen exit detection
  const fullscreenHandler = () => {
    const isFs = Boolean(document.fullscreenElement);
    triggerViolation(
      isFs ? 'FULLSCREEN_ENTERED' : 'FULLSCREEN_EXITED',
      isFs ? '' : 'CRITICAL WARNING: Fullscreen mode exited!'
    );
  };

  // 6. Prevent accidential navigation / tab close
  const beforeUnloadHandler = (e) => {
    e.preventDefault();
    e.returnValue = 'An active proctored exam is in progress. Leaving will forfeit your exam session.';
    return e.returnValue;
  };

  // Attach all listeners with capturing where appropriate
  window.addEventListener('keydown', keydownHandler, true);
  document.addEventListener('contextmenu', contextMenuHandler, true);
  document.addEventListener('copy', copyHandler, true);
  document.addEventListener('paste', pasteHandler, true);
  document.addEventListener('cut', cutHandler, true);
  document.addEventListener('visibilitychange', visibilityHandler);
  window.addEventListener('blur', blurHandler);
  window.addEventListener('focus', focusHandler);
  document.addEventListener('fullscreenchange', fullscreenHandler);
  window.addEventListener('beforeunload', beforeUnloadHandler);

  return () => {
    window.removeEventListener('keydown', keydownHandler, true);
    document.removeEventListener('contextmenu', contextMenuHandler, true);
    document.removeEventListener('copy', copyHandler, true);
    document.removeEventListener('paste', pasteHandler, true);
    document.removeEventListener('cut', cutHandler, true);
    document.removeEventListener('visibilitychange', visibilityHandler);
    window.removeEventListener('blur', blurHandler);
    window.removeEventListener('focus', focusHandler);
    document.removeEventListener('fullscreenchange', fullscreenHandler);
    window.removeEventListener('beforeunload', beforeUnloadHandler);
  };
}
