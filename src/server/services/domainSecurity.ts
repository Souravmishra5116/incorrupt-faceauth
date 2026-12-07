const WILDCARD_PATTERN = /[*?]/;
const DOMAIN_OR_HOST_PATTERN = /^(localhost|(\d{1,3}\.){3}\d{1,3}|([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63})(:\d{1,5})?$/i;

export interface ParsedAllowlistEntry {
  normalized: string;
  hostname: string;
  origin: string | null;
}

export function normalizeAllowlistEntry(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) {
    return { ok: false, error: 'Domain or origin entry cannot be empty.' };
  }
  if (WILDCARD_PATTERN.test(trimmed)) {
    return {
      ok: false,
      error: "Wildcard domains (such as '*') are not permitted. Specify explicit domains or origins (e.g. app.company.com or https://app.company.com).",
    };
  }
  if (/\s/.test(trimmed)) {
    return { ok: false, error: `Invalid domain or origin '${raw}': whitespace is not allowed.` };
  }

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      if (!parsed.hostname || WILDCARD_PATTERN.test(parsed.hostname)) {
        return { ok: false, error: `Invalid origin URL '${raw}'.` };
      }
      if (!DOMAIN_OR_HOST_PATTERN.test(parsed.host)) {
        return { ok: false, error: `Invalid origin host '${parsed.host}'.` };
      }
      return { ok: true, value: `${parsed.protocol}//${parsed.host}`.toLowerCase() };
    } catch {
      return { ok: false, error: `Invalid origin URL '${raw}'.` };
    }
  }

  // Strip accidental trailing slash/path if user pasted a domain without protocol
  const hostOnly = trimmed.split('/')[0];
  if (!DOMAIN_OR_HOST_PATTERN.test(hostOnly)) {
    return {
      ok: false,
      error: `Invalid domain '${raw}'. Use an explicit domain (e.g. app.company.com) or full origin (e.g. https://app.company.com).`,
    };
  }
  return { ok: true, value: hostOnly };
}

export function validateAndNormalizeAllowlist(
  rawList: unknown
): { ok: true; values: string[] } | { ok: false; error: string } {
  if (rawList === undefined || rawList === null) {
    return { ok: true, values: [] };
  }
  const items: string[] = Array.isArray(rawList)
    ? rawList.map((v) => String(v))
    : typeof rawList === 'string'
      ? rawList.split(',').map((s) => s.trim())
      : [];

  const deduped = new Set<string>();
  for (const item of items) {
    const clean = item.trim();
    if (!clean) continue;
    const parsed = normalizeAllowlistEntry(clean);
    if (!parsed.ok) {
      return parsed;
    }
    deduped.add(parsed.value);
  }
  return { ok: true, values: Array.from(deduped) };
}

export function deriveCandidateDomainFromUrlOrIdentifier(input?: string): string | null {
  if (!input || !input.trim()) return null;
  const trimmed = input.trim();
  if (WILDCARD_PATTERN.test(trimmed)) return null;
  const res = normalizeAllowlistEntry(trimmed);
  return res.ok ? res.value : null;
}

export function buildExplicitWebAllowlist(params: {
  platform: string;
  allowedDomainsInput?: unknown;
  appIdentifier?: string;
  website?: string;
  requestOrigin?: string;
}): { ok: true; allowlist: string[] } | { ok: false; error: string } {
  const parsed = validateAndNormalizeAllowlist(params.allowedDomainsInput);
  if (!parsed.ok) return parsed;

  if (parsed.values.length > 0) {
    return { ok: true, allowlist: parsed.values };
  }

  const derived = new Set<string>();
  const fromIdent = deriveCandidateDomainFromUrlOrIdentifier(params.appIdentifier);
  if (fromIdent && params.platform === 'web') {
    derived.add(fromIdent);
  }
  const fromSite = deriveCandidateDomainFromUrlOrIdentifier(params.website);
  if (fromSite) {
    derived.add(fromSite);
  }
  if (params.platform === 'web' && derived.size === 0 && params.requestOrigin) {
    const fromOrigin = deriveCandidateDomainFromUrlOrIdentifier(params.requestOrigin);
    if (fromOrigin) derived.add(fromOrigin);
  }

  return { ok: true, allowlist: Array.from(derived) };
}

function parseEntry(entry: string): ParsedAllowlistEntry | null {
  const res = normalizeAllowlistEntry(entry);
  if (!res.ok) return null;
  if (res.value.startsWith('http://') || res.value.startsWith('https://')) {
    const u = new URL(res.value);
    return { normalized: res.value, hostname: u.hostname.toLowerCase(), origin: `${u.protocol}//${u.host}`.toLowerCase() };
  }
  const hostname = res.value.split(':')[0].toLowerCase();
  return { normalized: res.value, hostname, origin: null };
}

function extractRequestOrigin(originHeader?: string, refererHeader?: string): { origin: string; hostname: string; host: string } | null {
  const candidate = (originHeader || '').trim() || (refererHeader || '').trim();
  if (!candidate) return null;
  try {
    const u = new URL(candidate);
    return {
      origin: `${u.protocol}//${u.host}`.toLowerCase(),
      hostname: u.hostname.toLowerCase(),
      host: u.host.toLowerCase(),
    };
  } catch {
    return null;
  }
}

export function isWebOriginAuthorized(params: {
  originHeader?: string;
  refererHeader?: string;
  allowlist: string[];
  appIdentifierFallback?: string;
  environment: 'development' | 'production';
}): { allowed: boolean; inspectedOrigin: string; reason: string } {
  // Never trust legacy wildcard entries even if present in historical rows
  const validEntries = params.allowlist
    .map((entry) => parseEntry(entry))
    .filter((entry): entry is ParsedAllowlistEntry => entry !== null);

  if (validEntries.length === 0 && params.appIdentifierFallback) {
    const fallbackEntry = parseEntry(params.appIdentifierFallback);
    if (fallbackEntry) validEntries.push(fallbackEntry);
  }

  const reqOrigin = extractRequestOrigin(params.originHeader, params.refererHeader);

  if (validEntries.length === 0) {
    return {
      allowed: false,
      inspectedOrigin: reqOrigin?.origin || 'none',
      reason: 'No explicit web domain or origin allowlist is configured for this application.',
    };
  }

  if (!reqOrigin) {
    // Production browser keys MUST present an Origin or Referer matching the allowlist
    if (params.environment === 'production') {
      return {
        allowed: false,
        inspectedOrigin: 'missing',
        reason: 'Missing Origin/Referer header for production web SDK request.',
      };
    }
    // In development sandbox, permit non-browser server-to-server tests only when localhost/127.0.0.1 is registered
    const hasLoopback = validEntries.some((e) => e.hostname === 'localhost' || e.hostname === '127.0.0.1');
    return hasLoopback
      ? { allowed: true, inspectedOrigin: 'localhost-sandbox', reason: '' }
      : {
          allowed: false,
          inspectedOrigin: 'missing',
          reason: 'Origin header is required because localhost is not in the application domain allowlist.',
        };
  }

  const matched = validEntries.some((entry) => {
    if (entry.origin) {
      return reqOrigin.origin === entry.origin;
    }
    if (entry.normalized.includes(':')) {
      return reqOrigin.host === entry.normalized;
    }
    return reqOrigin.hostname === entry.hostname;
  });

  if (!matched) {
    return {
      allowed: false,
      inspectedOrigin: reqOrigin.origin,
      reason: `Origin '${reqOrigin.origin}' is not in the application's explicit domain allowlist.`,
    };
  }

  return { allowed: true, inspectedOrigin: reqOrigin.origin, reason: '' };
}
