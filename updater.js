// Lightweight pure-Node semver, GitHub Releases updater & asset downloader for TailstrikeBrowser
// Zero external npm dependencies.

const fs = require('fs');
const path = require('path');
const https = require('https');

const PLACEHOLDER_REPO_RE = /OWNER\/REPO/i;

function parseSemver(ver) {
  const clean = String(ver || '').trim().replace(/^v/i, '').split(/[+-]/)[0];
  const parts = clean.split('.').map((n) => parseInt(n, 10));
  return [
    Number.isFinite(parts[0]) ? parts[0] : 0,
    Number.isFinite(parts[1]) ? parts[1] : 0,
    Number.isFinite(parts[2]) ? parts[2] : 0
  ];
}

// Returns 1 if a > b, -1 if a < b, 0 if equal
function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] > pb[i]) return 1;
    if (pa[i] < pb[i]) return -1;
  }
  return 0;
}

function isPlaceholderRepo(repoOrUrl) {
  const raw = String(repoOrUrl || '').trim();
  return !raw || PLACEHOLDER_REPO_RE.test(raw);
}

function resolveReleaseApiUrl(repoOrUrl) {
  const raw = String(repoOrUrl || '').trim();
  if (!raw || PLACEHOLDER_REPO_RE.test(raw)) return null;
  if (/^https:\/\//i.test(raw)) return raw;
  // Support "owner/repo" shorthand for GitHub Releases
  if (/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(raw)) {
    return `https://api.github.com/repos/${raw}/releases/latest`;
  }
  return null;
}

function selectPlatformAsset(assets, platform = process.platform, arch = process.arch) {
  if (!Array.isArray(assets) || !assets.length) return null;
  const usable = assets.filter((a) => a && typeof a.name === 'string' && /^https:\/\//i.test(a.browser_download_url || ''));
  if (!usable.length) return null;

  const isArm = String(arch).toLowerCase().includes('arm');
  const score = (asset) => {
    const n = asset.name.toLowerCase();
    let s = -1;
    if (platform === 'win32') {
      if (n.endsWith('.exe')) s = n.includes('setup') ? 100 : 80;
    } else if (platform === 'linux') {
      if (n.endsWith('.appimage')) s = 90;
      else if (n.endsWith('.deb')) s = 85;
      if (s > 0) {
        if (isArm && (n.includes('arm64') || n.includes('aarch64'))) s += 20;
        if (!isArm && (n.includes('x86_64') || n.includes('amd64') || n.includes('x64'))) s += 20;
      }
    } else if (platform === 'darwin') {
      if (n.endsWith('.dmg')) s = 90;
    }
    return s;
  };

  let best = null;
  let bestScore = -1;
  for (const a of usable) {
    const sc = score(a);
    if (sc > bestScore) {
      best = a;
      bestScore = sc;
    }
  }
  if (!best) return null;
  return {
    name: best.name,
    url: best.browser_download_url,
    size: Number(best.size) || 0
  };
}

function fetchJson(url, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': 'TailstrikeBrowser-Updater',
          'Accept': 'application/vnd.github+json, application/json'
        },
        timeout: timeoutMs
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          fetchJson(res.headers.location, timeoutMs).then(resolve, reject);
          return;
        }
        if (res.statusCode && res.statusCode >= 400) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode}`));
          return;
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch {
            reject(new Error('Invalid JSON response from update feed'));
          }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('Update check timed out')));
    req.on('error', reject);
  });
}

function downloadReleaseAsset({ url, destPath, onProgress, timeoutMs = 120000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!url || !/^https:\/\//i.test(url)) {
      reject(new Error('Invalid HTTPS download URL'));
      return;
    }
    if (!destPath) {
      reject(new Error('Missing destination file path'));
      return;
    }

    const run = (targetUrl, redirects = 0) => {
      if (redirects > 5) {
        reject(new Error('Too many redirects while downloading update'));
        return;
      }
      const req = https.get(
        targetUrl,
        {
          headers: { 'User-Agent': 'TailstrikeBrowser-Updater' },
          timeout: timeoutMs
        },
        (res) => {
          if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            res.resume();
            run(res.headers.location, redirects + 1);
            return;
          }
          if (res.statusCode && res.statusCode >= 400) {
            res.resume();
            reject(new Error(`Download failed (HTTP ${res.statusCode})`));
            return;
          }
          const total = parseInt(res.headers['content-length'] || '0', 10) || 0;
          let received = 0;
          fs.mkdirSync(path.dirname(destPath), { recursive: true });
          const out = fs.createWriteStream(destPath);
          res.on('data', (chunk) => {
            received += chunk.length;
            if (typeof onProgress === 'function') {
              const percent = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : null;
              onProgress({ received, total, percent });
            }
          });
          res.pipe(out);
          out.on('finish', () => {
            out.close(() => resolve({ ok: true, filePath: destPath, size: received }));
          });
          out.on('error', (err) => {
            try { fs.unlinkSync(destPath); } catch {}
            reject(err);
          });
        }
      );
      req.on('timeout', () => {
        req.destroy(new Error('Update download timed out'));
        try { fs.unlinkSync(destPath); } catch {}
      });
      req.on('error', (err) => {
        try { fs.unlinkSync(destPath); } catch {}
        reject(err);
      });
    };

    run(url, 0);
  });
}

async function checkForUpdates({ repoOrUrl = '', fallbackRepo = '', currentVersion = '1.0.0', platform = process.platform, arch = process.arch } = {}) {
  const effectiveRepo = !isPlaceholderRepo(repoOrUrl) ? String(repoOrUrl).trim() : String(fallbackRepo || '').trim();
  const apiUrl = resolveReleaseApiUrl(effectiveRepo);
  if (!apiUrl) {
    return {
      ok: true,
      configured: false,
      currentVersion,
      status: 'unconfigured',
      message: 'Set your GitHub repo (owner/repo) in Settings → Updates or package.json tailstrike.githubRepo to enable automatic updates.'
    };
  }
  try {
    const data = await fetchJson(apiUrl);
    const latest = String(data.tag_name || data.version || '').trim();
    if (!latest) {
      return {
        ok: false,
        configured: true,
        currentVersion,
        status: 'error',
        message: 'Release feed did not include a version tag.'
      };
    }
    const cmp = compareSemver(latest, currentVersion);
    const asset = selectPlatformAsset(data.assets, platform, arch);
    const downloadUrl = data.html_url || data.url || '';
    const notes = typeof data.body === 'string'
      ? data.body.slice(0, 800)
      : (typeof data.notes === 'string' ? data.notes.slice(0, 800) : '');
    return {
      ok: true,
      configured: true,
      repo: effectiveRepo,
      currentVersion,
      latestVersion: latest.replace(/^v/i, ''),
      updateAvailable: cmp > 0,
      status: cmp > 0 ? 'available' : 'up-to-date',
      downloadUrl: /^https?:\/\//i.test(downloadUrl) ? downloadUrl : '',
      asset,
      notes,
      message: cmp > 0 ? `Update available: v${latest.replace(/^v/i, '')}` : `Up to date (v${currentVersion})`
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      repo: effectiveRepo,
      currentVersion,
      status: 'error',
      message: err && err.message ? err.message : 'Unable to reach update server.'
    };
  }
}

module.exports = {
  parseSemver,
  compareSemver,
  isPlaceholderRepo,
  resolveReleaseApiUrl,
  selectPlatformAsset,
  downloadReleaseAsset,
  checkForUpdates
};
