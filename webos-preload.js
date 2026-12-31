const { contextBridge, ipcRenderer } = require('electron');

// Expose safe WebOS bridges ONLY when viewing the local WebOS page.
if (
  window.location.protocol === 'file:' &&
  window.location.pathname.toLowerCase().endsWith('/webos.html')
) {
  contextBridge.exposeInMainWorld('gxWebOS', {
    isElectron: true,
    setFrames: (enabled) => ipcRenderer.send('webos:set-frames', Boolean(enabled)),
    syncMediaIndex: (files) => ipcRenderer.send('webos:media-index', Array.isArray(files) ? files : []),
    openInMediaPlayer: (payload) => ipcRenderer.send('webos:play-media', payload),
    onRequestMedia: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const listener = (_event, req) => callback(req);
      ipcRenderer.on('webos:request-media', listener);
      return () => ipcRenderer.removeListener('webos:request-media', listener);
    }
  });
}

// Lightweight login detection on http:/https: pages ONLY.
// Sends candidate credentials to main process to ask user before saving; never logs plaintext passwords.
if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
  const isVisible = (el) => {
    if (!el || el.disabled) return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && (el.offsetWidth > 0 || el.offsetHeight > 0);
  };

  const findUsernameNear = (pwInput, scope) => {
    const root = scope || document;
    const selectors = [
      'input[autocomplete="username"]',
      'input[type="email"]',
      'input[name*="email" i]',
      'input[id*="email" i]',
      'input[name*="user" i]',
      'input[id*="user" i]',
      'input[name*="login" i]',
      'input[id*="login" i]'
    ];
    for (const sel of selectors) {
      const candidate = root.querySelector(sel);
      if (candidate && isVisible(candidate) && candidate.value && candidate.value.trim()) {
        return candidate.value.trim();
      }
    }
    const textInputs = Array.from(root.querySelectorAll('input[type="text"], input:not([type])')).filter(isVisible);
    let best = '';
    for (const inp of textInputs) {
      if (inp.compareDocumentPosition(pwInput) & Node.DOCUMENT_POSITION_FOLLOWING) {
        if (inp.value && inp.value.trim()) best = inp.value.trim();
      }
    }
    return best;
  };

  let lastSentKey = '';
  let lastSentAt = 0;

  const reportPasswordFrom = (pwInput, scope) => {
    if (!pwInput || !pwInput.value || pwInput.value.length === 0) return;
    const password = pwInput.value;
    const username = findUsernameNear(pwInput, scope);
    const origin = window.location.origin || '';
    const key = `${origin}|${username}|${password.length}`;
    const now = Date.now();
    if (key === lastSentKey && now - lastSentAt < 2500) return;
    lastSentKey = key;
    lastSentAt = now;
    try {
      ipcRenderer.send('passwords:detected', {
        origin,
        url: window.location.href,
        username,
        password
      });
    } catch {}
  };

  window.addEventListener('submit', (e) => {
    const form = e.target;
    if (!form || typeof form.querySelectorAll !== 'function') return;
    const pwInputs = Array.from(form.querySelectorAll('input[type="password"]')).filter((el) => el.value && el.value.length > 0);
    if (pwInputs.length > 0) {
      reportPasswordFrom(pwInputs[pwInputs.length - 1], form);
    }
  }, true);

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const el = e.target;
    if (!el || el.tagName !== 'INPUT' || (el.type || '').toLowerCase() !== 'password') return;
    if (!el.value || el.value.length === 0) return;
    reportPasswordFrom(el, el.form || document);
  }, true);
}
