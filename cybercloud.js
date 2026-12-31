// Zero-dependency CyberCloud E2E Sync & Send Tab client for CyberBrowser
// Uses only Node.js built-ins: http, https, crypto. Identical AES-256-GCM format across Win/Linux/Chromebook.

const http = require('http');
const https = require('https');
const crypto = require('crypto');

const CRYPTO_VERSION = 1;
const SCRYPT_KEYLEN = 32;

function normalizeBaseUrl(raw) {
  const s = String(raw || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) return `http://${s}`;
  return s;
}

function encryptBundle(payloadObj, passphrase) {
  const pass = String(passphrase || '');
  if (!pass) throw new Error('Sync passphrase is required for encryption');
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(pass, salt, SCRYPT_KEYLEN);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payloadObj), 'utf8');
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: CRYPTO_VERSION,
    alg: 'aes-256-gcm',
    kdf: 'scrypt',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: ct.toString('base64')
  };
}

function decryptBundle(bundle, passphrase) {
  const pass = String(passphrase || '');
  if (!pass) throw new Error('Sync passphrase is required for decryption');
  if (!bundle || typeof bundle !== 'object' || !bundle.salt || !bundle.iv || !bundle.tag || !bundle.ct) {
    throw new Error('Invalid encrypted sync bundle');
  }
  const salt = Buffer.from(bundle.salt, 'base64');
  const iv = Buffer.from(bundle.iv, 'base64');
  const tag = Buffer.from(bundle.tag, 'base64');
  const ct = Buffer.from(bundle.ct, 'base64');
  const key = crypto.scryptSync(pass, salt, SCRYPT_KEYLEN);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(ct), decipher.final()]);
  return JSON.parse(plain.toString('utf8'));
}

function requestJson(serverUrl, method, apiPath, { token = '', body = null, timeoutMs = 10000 } = {}) {
  const base = normalizeBaseUrl(serverUrl);
  if (!base) return Promise.resolve({ ok: false, status: 0, error: 'Server URL is empty' });
  let url;
  try {
    url = new URL(apiPath, base + '/');
  } catch {
    return Promise.resolve({ ok: false, status: 0, error: 'Invalid server URL' });
  }
  const mod = url.protocol === 'https:' ? https : http;
  const payload = body !== null ? Buffer.from(JSON.stringify(body), 'utf8') : null;
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (payload) {
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = payload.length;
  }

  return new Promise((resolve) => {
    const req = mod.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: url.pathname + url.search,
        method,
        headers,
        timeout: timeoutMs
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { raw += chunk; });
        res.on('end', () => {
          let parsed = null;
          try { parsed = raw ? JSON.parse(raw) : null; } catch {}
          const status = res.statusCode || 0;
          resolve({
            ok: status >= 200 && status < 300,
            status,
            data: parsed,
            error: status >= 400 ? ((parsed && (parsed.error || parsed.message)) || `HTTP ${status}`) : null
          });
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('Request timed out')));
    req.on('error', (err) => {
      resolve({ ok: false, status: 0, error: err && err.message ? err.message : 'Network error' });
    });
    if (payload) req.write(payload);
    req.end();
  });
}

function healthCheck(serverUrl) {
  return requestJson(serverUrl, 'GET', '/api/health', { timeoutMs: 6000 });
}

function register(serverUrl, { username, password, deviceName, inviteCode }) {
  return requestJson(serverUrl, 'POST', '/api/auth/register', {
    body: { username, password, deviceName, inviteCode: inviteCode || undefined }
  });
}

function login(serverUrl, { username, password, deviceName }) {
  return requestJson(serverUrl, 'POST', '/api/auth/login', {
    body: { username, password, deviceName }
  });
}

function logout(serverUrl, token) {
  return requestJson(serverUrl, 'POST', '/api/auth/logout', { token });
}

function listDevices(serverUrl, token) {
  return requestJson(serverUrl, 'GET', '/api/devices', { token });
}

function pullSync(serverUrl, token) {
  return requestJson(serverUrl, 'GET', '/api/sync', { token });
}

function pushSync(serverUrl, token, { version = 0, encryptedBlob }) {
  return requestJson(serverUrl, 'PUT', '/api/sync', {
    token,
    body: { version, blob: encryptedBlob }
  });
}

function sendTab(serverUrl, token, { targetDeviceId, url, title }) {
  return requestJson(serverUrl, 'POST', '/api/tabs/send', {
    token,
    body: { targetDeviceId: targetDeviceId || 'all', url, title }
  });
}

function getInbox(serverUrl, token) {
  return requestJson(serverUrl, 'GET', '/api/tabs/inbox', { token });
}

function ackTab(serverUrl, token, tabId) {
  return requestJson(serverUrl, 'POST', `/api/tabs/${encodeURIComponent(String(tabId))}/ack`, { token });
}

// Lightweight SSE listener with auto-reconnect
function subscribeEvents(serverUrl, token, { onEvent, onStatus } = {}) {
  let closed = false;
  let activeReq = null;
  let reconnectTimer = null;

  const notifyStatus = (st) => {
    if (typeof onStatus === 'function') onStatus(st);
  };

  const connect = () => {
    if (closed) return;
    const base = normalizeBaseUrl(serverUrl);
    if (!base || !token) return;
    let url;
    try { url = new URL('/api/events', base + '/'); } catch { return; }
    const mod = url.protocol === 'https:' ? https : http;

    activeReq = mod.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: url.pathname + url.search,
        method: 'GET',
        headers: {
          Accept: 'text/event-stream',
          Authorization: `Bearer ${token}`,
          'Cache-Control': 'no-cache'
        }
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          notifyStatus('offline');
          if (!closed) reconnectTimer = setTimeout(connect, 8000);
          return;
        }
        notifyStatus('connected');
        let buf = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          buf += chunk;
          let idx;
          while ((idx = buf.indexOf('\n\n')) !== -1) {
            const rawEvt = buf.slice(0, idx);
            buf = buf.slice(idx + 2);
            let eventName = 'message';
            let dataStr = '';
            for (const line of rawEvt.split(/\r?\n/)) {
              if (line.startsWith('event:')) eventName = line.slice(6).trim();
              else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
            }
            if (typeof onEvent === 'function' && dataStr) {
              let parsed = dataStr;
              try { parsed = JSON.parse(dataStr); } catch {}
              onEvent(eventName, parsed);
            }
          }
        });
        res.on('end', () => {
          if (!closed) {
            notifyStatus('offline');
            reconnectTimer = setTimeout(connect, 5000);
          }
        });
      }
    );
    activeReq.on('error', () => {
      if (!closed) {
        notifyStatus('offline');
        reconnectTimer = setTimeout(connect, 6000);
      }
    });
    activeReq.end();
  };

  connect();

  return {
    close: () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (activeReq) {
        try { activeReq.destroy(); } catch {}
      }
    }
  };
}

module.exports = {
  normalizeBaseUrl,
  encryptBundle,
  decryptBundle,
  requestJson,
  healthCheck,
  register,
  login,
  logout,
  listDevices,
  pullSync,
  pushSync,
  sendTab,
  getInbox,
  ackTab,
  subscribeEvents
};
