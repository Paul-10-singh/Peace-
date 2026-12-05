import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const http = require('http');
const { PermissionFlagsBits } = require('discord.js');
const settings = require('../../src/utils/settings');
const antiBot = require('../../src/security/antiBot');
const auth = require('../../src/web/auth');
const { createDashboardServer } = require('../../src/web/server');

async function startTestServer(mockClient) {
  const server = createDashboardServer(mockClient);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

describe('Peace✘ 3D Web Dashboard & Discord Live Sync API', () => {
  const guildId = '1340379968571576341';
  const ownerId = '1202689641757806602';
  const adminId = '555666777888999000';
  const normalId = '111000111000111000';
  const trapChId = '998877665544332211';
  const welChId = '887766554433221100';

  let server;
  let baseUrl;
  let sentChannelMessages;
  let ownerDms;

  beforeEach(async () => {
    sentChannelMessages = [];
    ownerDms = [];

    settings.set(guildId, 'security', {
      enabled: false,
      antiLink: { enabled: false, allow: [], blockScam: true },
      antiSpam: { enabled: false, maxMessages: 5, intervalMs: 5000 },
      antiBot: { enabled: true, whitelistedBots: [], strikes: {} },
    });
    settings.set(guildId, 'welcome', { enabled: true, channelId: null });
    settings.set(guildId, 'farewell', { enabled: true, channelId: null });
    settings.set(guildId, 'trap', { enabled: false, channelId: null, messageId: null, trappedUsers: {} });

    const mockTrapChannel = {
      id: trapChId,
      name: 'scam-trap',
      type: 0,
      isTextBased: () => true,
      send: vi.fn(async (p) => {
        sentChannelMessages.push({ channelId: trapChId, payload: p });
        return { id: 'msg_trap_web_1' };
      }),
    };

    const mockWelChannel = {
      id: welChId,
      name: 'welcome',
      type: 0,
      isTextBased: () => true,
      send: vi.fn(async (p) => {
        sentChannelMessages.push({ channelId: welChId, payload: p });
        return { id: 'msg_wel_web_1' };
      }),
    };

    const mockOwnerUser = {
      id: ownerId,
      username: 'Owner',
      send: vi.fn(async (p) => {
        ownerDms.push(p);
        return true;
      }),
    };

    const mockGuild = {
      id: guildId,
      name: 'TNC OFFICIAL',
      ownerId,
      memberCount: 1120,
      iconURL: () => 'https://cdn.example.com/icon.png',
      channels: {
        cache: new Map([
          [trapChId, mockTrapChannel],
          [welChId, mockWelChannel],
        ]),
      },
      roles: {
        cache: new Map([
          [guildId, { id: guildId, name: '@everyone' }],
          ['role_vip', { id: 'role_vip', name: 'VIP', hexColor: '#ff5a1f', position: 5, managed: false }],
        ]),
      },
      members: {
        cache: new Map([
          [ownerId, { id: ownerId, permissions: { has: () => true } }],
          [adminId, { id: adminId, permissions: { has: (p) => p === PermissionFlagsBits.Administrator } }],
          [normalId, { id: normalId, permissions: { has: () => false } }],
        ]),
        fetch: vi.fn(async (id) => mockGuild.members.cache.get(id) || null),
      },
    };

    const mockClient = {
      user: {
        id: '999888777666555444',
        tag: 'Peace✘#4001',
        username: 'Peace✘',
        displayAvatarURL: () => 'https://cdn.example.com/bot.png',
      },
      ws: { ping: 21 },
      uptime: 50000,
      commands: { size: 99 },
      guilds: { cache: new Map([[guildId, mockGuild]]) },
      users: {
        fetch: vi.fn(async (id) => {
          if (id === ownerId) return mockOwnerUser;
          return { id, username: `Bot-${id.slice(-4)}`, tag: `Bot#${id.slice(-4)}` };
        }),
      },
    };

    ({ server, baseUrl } = await startTestServer(mockClient));
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('serves the 3D landing HTML, styles, and public /api/stats telemetry', async () => {
    const htmlRes = await fetch(`${baseUrl}/`);
    expect(htmlRes.status).toBe(200);
    const html = await htmlRes.text();
    expect(html).toContain('Zero-Trust Discord Defense');

    const cssRes = await fetch(`${baseUrl}/styles.css`);
    expect(cssRes.status).toBe(200);

    const statsRes = await fetch(`${baseUrl}/api/stats`);
    expect(statsRes.status).toBe(200);
    const stats = await statsRes.json();
    expect(stats.bot.guildCount).toBe(1);
    expect(stats.bot.userCount).toBe(1120);
    expect(stats.bot.commandCount).toBe(99);
  });

  it('verifies HMAC session tokens and rejects tampered cookies', () => {
    const token = auth.createSessionToken(
      { id: adminId, username: 'AdminUser' },
      [{ id: guildId, name: 'TNC OFFICIAL', owner: false, permissions: String(PermissionFlagsBits.Administrator) }]
    );

    const verified = auth.verifyToken(token);
    expect(verified).not.toBeNull();
    expect(verified.user.id).toBe(adminId);

    const tampered = `${token.slice(0, -2)}xx`;
    expect(auth.verifyToken(tampered)).toBeNull();
  });

  it('blocks unauthenticated and non-admin users from guild endpoints (401 / 403)', async () => {
    const unauth = await fetch(`${baseUrl}/api/guilds/${guildId}/overview`);
    expect(unauth.status).toBe(401);

    const normalToken = auth.createSessionToken({ id: normalId, username: 'Normal' }, []);
    const forbidden = await fetch(`${baseUrl}/api/guilds/${guildId}/overview`, {
      headers: { Cookie: `${auth.SESSION_COOKIE}=${encodeURIComponent(normalToken)}` },
    });
    expect(forbidden.status).toBe(403);
  });

  it('syncs Security toggles, Anti-Bot whitelist, Honeypot Trap, and Welcome setup directly with bot state', async () => {
    const adminToken = auth.createSessionToken(
      { id: adminId, username: 'AceAdmin' },
      [{ id: guildId, name: 'TNC OFFICIAL', owner: false, permissions: String(PermissionFlagsBits.Administrator) }]
    );
    const headers = {
      'Content-Type': 'application/json',
      Cookie: `${auth.SESSION_COOKIE}=${encodeURIComponent(adminToken)}`,
    };

    // 1. Toggle Master Security via Website -> immediately updates settings.get() used by Discord
    const secRes = await fetch(`${baseUrl}/api/guilds/${guildId}/security`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ enabled: true, antiSpam: { enabled: true, maxMessages: 7 } }),
    });
    expect(secRes.status).toBe(200);
    expect(settings.get(guildId, 'security').enabled).toBe(true);
    expect(settings.get(guildId, 'security').antiSpam.maxMessages).toBe(7);

    // 2. Whitelist Bot ID via Website -> syncs to antiBot & sends Owner Markdown Card DM
    const wbRes = await fetch(`${baseUrl}/api/guilds/${guildId}/antibot/whitelist`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ botId: '123456789012345678', reason: 'Dashboard Approved' }),
    });
    expect(wbRes.status).toBe(200);
    expect(antiBot.isBotWhitelisted(guildId, '123456789012345678')).toBe(true);
    expect(ownerDms).toHaveLength(1);
    expect(ownerDms[0].content).toContain('Dashboard Approved');

    // 3. Arm Trap Channel via Website -> updates settings + posts Warning Card in Discord channel
    const trapRes = await fetch(`${baseUrl}/api/guilds/${guildId}/trap`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ channelId: trapChId, enabled: true }),
    });
    expect(trapRes.status).toBe(200);
    expect(settings.get(guildId, 'trap').enabled).toBe(true);
    expect(settings.get(guildId, 'trap').channelId).toBe(trapChId);
    expect(sentChannelMessages.some((m) => m.channelId === trapChId)).toBe(true);

    // 4. Configure Welcome Channel via Website -> updates settings + sends test Components V2 card
    const welRes = await fetch(`${baseUrl}/api/guilds/${guildId}/welcome`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ channelId: welChId, enabled: true }),
    });
    expect(welRes.status).toBe(200);
    expect(settings.get(guildId, 'welcome').channelId).toBe(welChId);

    const testWelRes = await fetch(`${baseUrl}/api/guilds/${guildId}/welcome/test`, {
      method: 'POST',
      headers,
      body: '{}',
    });
    expect(testWelRes.status).toBe(200);
    expect(sentChannelMessages.some((m) => m.channelId === welChId)).toBe(true);
  });
});
