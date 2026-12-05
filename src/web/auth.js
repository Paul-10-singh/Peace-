/*
 * Peace✘ - Discord Bot
 * Developed by Smith.Code
 *
 * WEB DASHBOARD — Discord OAuth2 Authentication & Signed Session Cookies
 *
 * Stateless HMAC-SHA256 signed HttpOnly cookies keep RAM near-zero while
 * ensuring session integrity, CSRF state verification, and strict
 * Server Owner / Administrator / Bot Owner permission gating.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { PermissionFlagsBits } = require('discord.js');
const { isBotOwner } = require('../utils/owners');

const SESSION_COOKIE = 'peacex_session';
const STATE_COOKIE = 'peacex_oauth_state';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const SESSION_COOKIE_PART_BYTES = 3800;
const MAX_SESSION_COOKIE_PARTS = 3;
const MAX_SESSION_TOKEN_BYTES = SESSION_COOKIE_PART_BYTES * MAX_SESSION_COOKIE_PARTS;
const ADMIN_BIT = 0x8n;

let cachedSecret = null;

function getSessionSecret() {
  if (cachedSecret) return cachedSecret;
  if (process.env.DASHBOARD_SESSION_SECRET) {
    cachedSecret = String(process.env.DASHBOARD_SESSION_SECRET);
    return cachedSecret;
  }

  const hmacPath = path.join(__dirname, '..', '..', 'data', 'security.hmac');
  if (fs.existsSync(hmacPath)) {
    const raw = fs.readFileSync(hmacPath, 'utf8').trim();
    if (raw) {
      cachedSecret = crypto.createHmac('sha256', raw).update('peacex-dashboard-session-v1').digest('hex');
      return cachedSecret;
    }
  }

  cachedSecret = crypto.randomBytes(32).toString('hex');
  return cachedSecret;
}

function b64urlDecode(str) {
  const padded = String(str).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

function signPayload(data) {
  const json = JSON.stringify(data);
  const body = `z${zlib.deflateRawSync(Buffer.from(json)).toString('base64url')}`;
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;

  const expected = crypto.createHmac('sha256', getSessionSecret()).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const json = body.startsWith('z')
      ? zlib.inflateRawSync(Buffer.from(body.slice(1), 'base64url')).toString('utf8')
      : b64urlDecode(body);
    const parsed = JSON.parse(json);
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const header = req?.headers?.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function isHttpsRequest(req) {
  const proto = String(req?.headers?.['x-forwarded-proto'] || '').toLowerCase();
  if (proto.includes('https')) return true;
  if (String(process.env.DASHBOARD_URL || '').startsWith('https://')) return true;
  return Boolean(req?.socket?.encrypted);
}

function buildCookieHeader(name, value, { maxAgeSec, httpOnly = true, secure = false } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'SameSite=Lax'];
  if (httpOnly) parts.push('HttpOnly');
  if (secure) parts.push('Secure');
  if (typeof maxAgeSec === 'number') parts.push(`Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`);
  return parts.join('; ');
}

function getBaseOrigin(req) {
  if (process.env.DASHBOARD_URL) {
    return process.env.DASHBOARD_URL.replace(/\/+$/, '');
  }
  const proto = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim() || (req?.socket?.encrypted ? 'https' : 'http');
  const host = req?.headers?.['x-forwarded-host'] || req?.headers?.host || `localhost:${process.env.DASHBOARD_PORT || process.env.PORT || 2903}`;
  return `${proto}://${host}`;
}

function getOAuthConfig(req, client = null) {
  const clientId = process.env.CLIENT_ID || client?.user?.id || '';
  const clientSecret = process.env.DISCORD_CLIENT_SECRET || '';
  const redirectUri = process.env.DISCORD_REDIRECT_URI || `${getBaseOrigin(req)}/auth/callback`;
  return {
    configured: Boolean(clientId && clientSecret),
    clientId,
    clientSecret,
    redirectUri,
  };
}

function getSession(req) {
  const cookies = parseCookies(req);
  let raw = cookies[SESSION_COOKIE];
  if (!raw) {
    const parts = [];
    for (let i = 0; i < MAX_SESSION_COOKIE_PARTS; i += 1) {
      const part = cookies[`${SESSION_COOKIE}_${i}`];
      if (!part) break;
      parts.push(part);
    }
    raw = parts.join('');
  }
  if (!raw) return null;
  return verifyToken(raw);
}

function buildSessionCookieHeaders(token, secure) {
  const cookies = [];
  if (Buffer.byteLength(token) <= SESSION_COOKIE_PART_BYTES) {
    cookies.push(buildCookieHeader(SESSION_COOKIE, token, {
      maxAgeSec: SESSION_TTL_MS / 1000,
      secure,
    }));
    for (let i = 0; i < MAX_SESSION_COOKIE_PARTS; i += 1) {
      cookies.push(buildCookieHeader(`${SESSION_COOKIE}_${i}`, '', { maxAgeSec: 0, secure }));
    }
    return cookies;
  }

  const parts = [];
  for (let offset = 0; offset < token.length; offset += SESSION_COOKIE_PART_BYTES) {
    parts.push(token.slice(offset, offset + SESSION_COOKIE_PART_BYTES));
  }
  if (parts.length > MAX_SESSION_COOKIE_PARTS) {
    throw new Error('Dashboard session data exceeds the browser cookie size limit');
  }

  cookies.push(buildCookieHeader(SESSION_COOKIE, '', { maxAgeSec: 0, secure }));
  for (let i = 0; i < MAX_SESSION_COOKIE_PARTS; i += 1) {
    cookies.push(buildCookieHeader(`${SESSION_COOKIE}_${i}`, parts[i] || '', {
      maxAgeSec: parts[i] ? SESSION_TTL_MS / 1000 : 0,
      secure,
    }));
  }
  return cookies;
}

function createSessionToken(user, guilds) {
  // Keep only dashboard fields to keep the compressed session cookie small.
  const slimGuilds = (Array.isArray(guilds) ? guilds : [])
    .filter((g) => {
      if (!g?.id) return false;
      if (g.owner) return true;
      try {
        return (BigInt(g.permissions || 0) & ADMIN_BIT) !== 0n;
      } catch {
        return false;
      }
    })
    .slice(0, 75)
    .map((g) => ({
      id: g.id,
      name: g.name,
      icon: g.icon || null,
      owner: Boolean(g.owner),
      permissions: String(g.permissions || '0'),
    }));

  const payload = {
    user: {
      id: user.id,
      username: user.username,
      globalName: user.global_name || user.globalName || user.username,
      avatar: user.avatar || null,
    },
    guilds: slimGuilds,
    exp: Date.now() + SESSION_TTL_MS,
  };
  let token = signPayload(payload);
  while (Buffer.byteLength(token) > MAX_SESSION_TOKEN_BYTES && payload.guilds.length > 0) {
    payload.guilds.pop();
    token = signPayload(payload);
  }
  if (Buffer.byteLength(token) > MAX_SESSION_TOKEN_BYTES) {
    throw new Error('Dashboard session data exceeds the browser cookie size limit');
  }
  return token;
}

async function canManageGuild(client, session, guildId) {
  if (!session?.user?.id || !guildId) return false;
  const userId = session.user.id;

  // Global Bot Owners always have access to guilds where the bot resides
  if (isBotOwner(userId)) {
    return Boolean(client?.guilds?.cache?.has(guildId));
  }

  const liveGuild = client?.guilds?.cache?.get(guildId);
  if (liveGuild) {
    if (liveGuild.ownerId === userId) return true;
    const member =
      liveGuild.members?.cache?.get(userId) ||
      (await liveGuild.members?.fetch?.(userId).catch(() => null));
    if (member?.permissions?.has?.(PermissionFlagsBits.Administrator)) {
      return true;
    }
    return false;
  }

  // Fallback to OAuth guild claim if guild isn't cached
  const oauthGuild = (session.guilds || []).find((g) => g.id === guildId);
  if (!oauthGuild) return false;
  if (oauthGuild.owner) return true;
  try {
    return (BigInt(oauthGuild.permissions || 0) & ADMIN_BIT) !== 0n;
  } catch {
    return false;
  }
}

async function handleLogin(req, res, client) {
  const oauth = getOAuthConfig(req, client);
  if (!oauth.configured) {
    res.writeHead(302, { Location: '/?auth_error=missing_secret' });
    res.end();
    return;
  }

  const state = crypto.randomBytes(16).toString('hex');
  const secure = isHttpsRequest(req);
  const stateToken = signPayload({ state, exp: Date.now() + 10 * 60 * 1000 });

  const params = new URLSearchParams({
    client_id: oauth.clientId,
    redirect_uri: oauth.redirectUri,
    response_type: 'code',
    scope: 'identify guilds',
    state,
  });

  res.writeHead(302, {
    'Set-Cookie': buildCookieHeader(STATE_COOKIE, stateToken, { maxAgeSec: 600, secure }),
    Location: `https://discord.com/api/oauth2/authorize?${params.toString()}`,
  });
  res.end();
}

async function handleCallback(req, res, client, urlObj) {
  const oauth = getOAuthConfig(req, client);
  const secure = isHttpsRequest(req);
  const code = urlObj.searchParams.get('code');
  const state = urlObj.searchParams.get('state');
  const error = urlObj.searchParams.get('error');

  if (error) {
    res.writeHead(302, { Location: `/?auth_error=${encodeURIComponent(error)}` });
    res.end();
    return;
  }

  const cookies = parseCookies(req);
  const savedState = verifyToken(cookies[STATE_COOKIE]);
  if (!code || !state || !savedState || savedState.state !== state) {
    res.writeHead(302, { Location: '/?auth_error=invalid_state' });
    res.end();
    return;
  }

  if (!oauth.configured) {
    res.writeHead(302, { Location: '/?auth_error=missing_secret' });
    res.end();
    return;
  }

  try {
    const tokenRes = await fetch('https://discord.com/api/v10/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: oauth.clientId,
        client_secret: oauth.clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: oauth.redirectUri,
      }),
    });

    if (!tokenRes.ok) {
      res.writeHead(302, { Location: '/?auth_error=token_exchange_failed' });
      res.end();
      return;
    }

    const tokenData = await tokenRes.json();
    const headers = { Authorization: `Bearer ${tokenData.access_token}` };

    const [userRes, guildsRes] = await Promise.all([
      fetch('https://discord.com/api/v10/users/@me', { headers }),
      fetch('https://discord.com/api/v10/users/@me/guilds', { headers }),
    ]);

    if (!userRes.ok || !guildsRes.ok) {
      res.writeHead(302, { Location: '/?auth_error=profile_fetch_failed' });
      res.end();
      return;
    }

    const [user, guilds] = await Promise.all([userRes.json(), guildsRes.json()]);
    const sessionToken = createSessionToken(user, guilds);

    res.writeHead(302, {
      'Set-Cookie': [
        ...buildSessionCookieHeaders(sessionToken, secure),
        buildCookieHeader(STATE_COOKIE, '', { maxAgeSec: 0, secure }),
      ],
      Location: '/dashboard',
    });
    res.end();
  } catch {
    res.writeHead(302, { Location: '/?auth_error=oauth_exception' });
    res.end();
  }
}

function handleLogout(req, res) {
  const secure = isHttpsRequest(req);
  res.writeHead(200, {
    'Content-Type': 'application/json',
    'Set-Cookie': [
      buildCookieHeader(SESSION_COOKIE, '', { maxAgeSec: 0, secure }),
      ...Array.from({ length: MAX_SESSION_COOKIE_PARTS }, (_, i) =>
        buildCookieHeader(`${SESSION_COOKIE}_${i}`, '', { maxAgeSec: 0, secure })
      ),
    ],
  });
  res.end(JSON.stringify({ ok: true }));
}

module.exports = {
  SESSION_COOKIE,
  STATE_COOKIE,
  signPayload,
  verifyToken,
  parseCookies,
  getSession,
  buildSessionCookieHeaders,
  createSessionToken,
  getOAuthConfig,
  canManageGuild,
  handleLogin,
  handleCallback,
  handleLogout,
};
