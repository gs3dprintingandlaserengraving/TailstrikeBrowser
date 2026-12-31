// Lightweight pure-Node Ad & Tracker Blocker for TailstrikeBrowser
// Zero external npm dependencies. Carefully allowlists DRM/Widevine/Spotify/Netflix/Disney+ endpoints.

const BLOCKED_DOMAINS = new Set([
  // Major ad networks & exchanges
  'doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'google-analytics.com',
  'googletagmanager.com', 'googletagservices.com', 'adservice.google.com', 'pagead2.googlesyndication.com',
  'adnxs.com', 'adsrvr.org', 'advertising.com', 'admob.com', 'adcolony.com', 'adroll.com',
  'adsafeprotected.com', 'adform.net', 'adtech.de', 'adtechus.com', 'amazon-adsystem.com',
  'criteo.com', 'criteo.net', 'casalemedia.com', 'contextweb.com', 'exoclick.com',
  'indexww.com', 'media.net', 'moatads.com', 'openx.net', 'outbrain.com', 'popads.net',
  'popcash.net', 'propellerads.com', 'pubmatic.com', 'quantserve.com', 'revcontent.com',
  'rubiconproject.com', 'scorecardresearch.com', 'serving-sys.com', 'sharethrough.com',
  'smartadserver.com', 'spotxchange.com', 'taboola.com', 'tapad.com', 'teads.tv',
  'triplelift.com', 'turn.com', 'yieldmo.com', 'zedo.com', '2mdn.net',
  // Trackers & telemetry
  'hotjar.com', 'fullstory.com', 'mixpanel.com', 'segment.io', 'segment.com',
  'amplitude.com', 'branch.io', 'appsflyer.com', 'adjust.com', 'bugsnag.com',
  'chartbeat.com', 'comscore.com', 'crazyegg.com', 'demandbase.com', 'heapanalytics.com',
  'inspectlet.com', 'kissmetrics.com', 'mouseflow.com', 'newrelic.com', 'nr-data.net',
  'omtrdc.net', 'optimizely.com', 'pingdom.net', 'sentry.io', 'snowplowanalytics.com',
  'statcounter.com', 'tiqcdn.com', 'visualwebsiteoptimizer.com', 'yandex.ru'
]);

const BLOCKED_PATH_PATTERNS = [
  /\/ads?\/(banner|pixel|track|impression|beacon|pop|sponsor)/i,
  /\/pagead\//i,
  /\/adserver\//i,
  /\/analytics\.js(\?|$)/i,
  /\/gtm\.js(\?|$)/i
];

// Never interfere with DRM, Widevine, or major streaming playback/license endpoints
const SAFE_ALLOW_DOMAINS = [
  'spotify.com', 'scdn.co', 'spotifycdn.com', 'pscdn.co',
  'netflix.com', 'nflxvideo.net', 'nflxso.net', 'nflximg.net',
  'disneyplus.com', 'disney-plus.net', 'bamgrid.com', 'dssott.com',
  'hulu.com', 'hbomax.com', 'max.com', 'primevideo.com', 'aiv-cdn.net',
  'widevine.com', 'castlabs.com', 'drmtoday.com', 'googleapis.com', 'gstatic.com',
  'youtube.com', 'googlevideo.com', 'ytimg.com', 'twitch.tv', 'ttvnw.net'
];

function extractHost(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function domainMatches(host, target) {
  return host === target || host.endsWith('.' + target);
}

function isProtectedMediaHost(host) {
  if (!host) return false;
  for (const safe of SAFE_ALLOW_DOMAINS) {
    if (domainMatches(host, safe)) return true;
  }
  return false;
}

function isWhitelisted(pageHost, whitelist) {
  if (!pageHost || !Array.isArray(whitelist)) return false;
  const normalized = pageHost.toLowerCase().replace(/^www\./, '');
  for (const entry of whitelist) {
    const clean = String(entry || '').toLowerCase().replace(/^www\./, '').trim();
    if (clean && domainMatches(normalized, clean)) return true;
  }
  return false;
}

function shouldBlockUrl(requestUrl, pageUrl, whitelist = [], enabled = true) {
  if (!enabled) return false;
  if (!requestUrl || typeof requestUrl !== 'string') return false;
  if (!/^https?:\/\//i.test(requestUrl)) return false;

  const reqHost = extractHost(requestUrl);
  const pageHost = extractHost(pageUrl);
  if (!reqHost) return false;

  // Never block if user paused adblock on this site
  if (pageHost && isWhitelisted(pageHost, whitelist)) return false;

  // Never block DRM / Widevine / streaming playback & license endpoints
  if (isProtectedMediaHost(reqHost)) return false;
  if (/widevine|drm|license|eme|fairplay|playready/i.test(requestUrl)) return false;

  // Allow first-party requests
  if (pageHost && (reqHost === pageHost || domainMatches(reqHost, pageHost))) return false;

  // Check curated domain blocklist
  for (const bad of BLOCKED_DOMAINS) {
    if (domainMatches(reqHost, bad)) return true;
  }

  // Check common third-party ad/tracker path patterns
  for (const re of BLOCKED_PATH_PATTERNS) {
    if (re.test(requestUrl)) return true;
  }

  return false;
}

module.exports = {
  BLOCKED_DOMAINS,
  SAFE_ALLOW_DOMAINS,
  extractHost,
  isProtectedMediaHost,
  isWhitelisted,
  shouldBlockUrl
};
