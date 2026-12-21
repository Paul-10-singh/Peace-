/*
 * Peace✘ - Discord Bot
 * Developed by Smith.Code
 *
 * WEB DASHBOARD — Live REST API Bridge
 *
 * Reads & mutates the EXACT SAME in-memory caches, settings store, SQLite DB,
 * and Discord.js Client used by slash commands — ensuring zero-lag bidirectional
 * sync between Discord and the Web Dashboard.
 */

const fs = require('fs');
const path = require('path');
const { ChannelType, EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const { get, set } = require('../utils/settings');
const { isBotOwner } = require('../utils/owners');
const { getSession, getOAuthConfig, canManageGuild } = require('./auth');
const antiBot = require('../security/antiBot');
const imageGuard = require('../security/intel/imageGuard');
const trap = require('../security/trap');
const welcomeUtil = require('../utils/welcome');

const MAX_BODY_BYTES = 6 * 1024 * 1024; // 6 MB for base64 scam image uploads

function json(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function inviteUrl(client, guildId = null) {
  const appId = process.env.CLIENT_ID || client?.user?.id || '';
  if (!appId) return null;
  const base = `https://discord.com/oauth2/authorize?client_id=${appId}&permissions=8&scope=bot%20applications.commands`;
  return guildId ? `${base}&guild_id=${guildId}` : base;
}

function isTextChannelObj(ch) {
  if (!ch) return false;
  return ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement || ch.type === 0 || ch.type === 5;
}

function getGuildChannelsAndRoles(guild) {
  const channels = [];
  if (guild?.channels?.cache) {
    for (const ch of guild.channels.cache.values()) {
      if (isTextChannelObj(ch)) {
        channels.push({ id: ch.id, name: ch.name, type: ch.type, position: ch.rawPosition ?? ch.position ?? 0 });
      }
    }
    channels.sort((a, b) => a.position - b.position);
  }

  const roles = [];
  if (guild?.roles?.cache) {
    for (const r of guild.roles.cache.values()) {
      if (r.id !== guild.id && !r.managed) {
        roles.push({ id: r.id, name: r.name, color: r.hexColor || '#ffffff', position: r.position ?? 0 });
      }
    }
    roles.sort((a, b) => b.position - a.position);
  }

  return { channels, roles };
}

function serializeOverview(client, guild) {
  const guildId = guild.id;
  const security = get(guildId, 'security') || {};
  const welcome = get(guildId, 'welcome') || {};
  const farewell = get(guildId, 'farewell') || {};
  const trapCfg = get(guildId, 'trap') || {};
  const logs = get(guildId, 'logs') || {};
  const autorole = get(guildId, 'autorole') || {};
  const verification = get(guildId, 'verification') || {};

  const blockedImgs = imageGuard.list(guildId) || [];
  const totalScamHits = blockedImgs.reduce((sum, item) => sum + (item.hits || 0), 0);
  const whitelistedBots = antiBot.listWhitelistedBots(guildId) || [];

  const { channels, roles } = getGuildChannelsAndRoles(guild);

  let vcActive = 0;
  try {
    if (guild.voiceStates?.cache) {
      vcActive = [...guild.voiceStates.cache.values()].filter((vs) => vs.channelId && !vs.member?.user?.bot).length;
    }
  } catch {}

  const protections = [
    Boolean(security.enabled),
    Boolean(security.antiLink?.enabled),
    Boolean(security.antiLink?.blockScam !== false),
    Boolean(security.antiSpam?.enabled),
    Boolean(security.antiNuke?.enabled),
    Boolean(security.antiBot?.enabled !== false),
    Boolean(security.antiRaid?.enabled),
    Boolean(trapCfg.enabled && trapCfg.channelId),
  ];
  const score = Math.round((protections.filter(Boolean).length / protections.length) * 100);

  return {
    guild: {
      id: guild.id,
      name: guild.name,
      iconUrl: typeof guild.iconURL === 'function' ? guild.iconURL({ extension: 'png', size: 256 }) : null,
      memberCount: guild.memberCount || 0,
      ownerId: guild.ownerId,
      vcActive,
      securityScore: score,
      totalScamHits,
    },
    channels,
    roles,
    settings: {
      security,
      welcome,
      farewell,
      trap: trapCfg,
      logs,
      autorole,
      verification,
    },
    whitelistedBots,
    blockedImages: blockedImgs.slice(0, 50),
  };
}

async function handleApiRequest(req, res, client, urlObj) {
  const pathname = urlObj.pathname;
  const method = req.method || 'GET';

  // CSRF Origin Guard on state-changing requests
  if (method !== 'GET' && method !== 'HEAD') {
    const origin = req.headers.origin;
    const host = req.headers.host;
    if (origin && host) {
      try {
        const originHost = new URL(origin).host;
        if (originHost !== host) {
          return json(res, 403, { error: 'Origin mismatch' });
        }
      } catch {
        return json(res, 403, { error: 'Invalid origin' });
      }
    }
  }

  // 1) Public Telemetry / Stats
  if (pathname === '/api/stats' && method === 'GET') {
    const guilds = client?.guilds?.cache;
    let totalMembers = 0;
    if (guilds) {
      for (const g of guilds.values()) {
        totalMembers += g.memberCount || 0;
      }
    }
    const globalScams = imageGuard.list(null) || [];
    const totalScamHits = globalScams.reduce((s, img) => s + (img.hits || 0), 0);
    const oauth = getOAuthConfig(req, client);

    return json(res, 200, {
      bot: {
        tag: client?.user?.tag || 'Peace✘ ᴾᴿᴼ',
        username: client?.user?.username || 'Peace✘',
        avatarUrl: typeof client?.user?.displayAvatarURL === 'function'
          ? client.user.displayAvatarURL({ extension: 'png', size: 256 })
          : null,
        ping: typeof client?.ws?.ping === 'number' && client.ws.ping >= 0 ? Math.round(client.ws.ping) : 24,
        uptimeMs: client?.uptime || 0,
        commandCount: client?.commands?.size || 99,
        guildCount: guilds ? guilds.size : 0,
        userCount: totalMembers,
        blockedScamTemplates: globalScams.length,
        totalScamHits,
        supportUrl: process.env.SUPPORT_URL || 'https://discord.gg/BcHWDYggSC',
        inviteUrl: inviteUrl(client),
      },
      auth: {
        oauthConfigured: oauth.configured,
        redirectUri: oauth.redirectUri,
      },
    });
  }

  // 1b) Public Commands Reference Catalog (for /docs)
  if (pathname === '/api/commands' && method === 'GET') {
    const categories = {};
    const flattenSubcommands = (options = []) => {
      const entries = [];
      for (const option of options) {
        if (option.type === 1) {
          entries.push({
            name: option.name,
            description: option.description || '',
          });
        } else if (option.type === 2) {
          for (const sub of option.options || []) {
            entries.push({
              name: `${option.name} ${sub.name}`,
              description: sub.description || '',
            });
          }
        }
      }
      return entries;
    };
    const addCmd = (cat, cmdObj) => {
      const key = cat || 'general';
      if (!categories[key]) categories[key] = [];
      const j = typeof cmdObj?.data?.toJSON === 'function' ? cmdObj.data.toJSON() : cmdObj;
      if (!j?.name) return;
      categories[key].push({
        name: j.name,
        description: j.description || '',
        subcommands: flattenSubcommands(j.options || []),
      });
    };

    if (client?.commands && typeof client.commands.values === 'function' && client.commands.size > 0) {
      for (const cmd of client.commands.values()) {
        addCmd(cmd.__folder || 'utility', cmd);
      }
    } else {
      const cmdsDir = path.join(__dirname, '..', 'commands');
      if (fs.existsSync(cmdsDir)) {
        for (const dir of fs.readdirSync(cmdsDir, { withFileTypes: true })) {
          if (!dir.isDirectory()) continue;
          const folder = path.join(cmdsDir, dir.name);
          for (const file of fs.readdirSync(folder)) {
            if (!file.endsWith('.js')) continue;
            try {
              const mod = require(path.join(folder, file));
              if (mod?.data?.name) addCmd(dir.name, mod);
            } catch {}
          }
        }
      }
    }

    for (const key of Object.keys(categories)) {
      categories[key].sort((a, b) => a.name.localeCompare(b.name));
    }

    return json(res, 200, { categories });
  }

  // 2) Current Authenticated User + Manageable Guilds
  if (pathname === '/api/me' && method === 'GET') {
    const session = getSession(req);
    if (!session?.user) {
      return json(res, 401, { error: 'Not authenticated' });
    }

    const userId = session.user.id;
    const botOwner = isBotOwner(userId);
    const liveGuilds = client?.guilds?.cache;
    const resultGuilds = [];
    const seen = new Set();

    // Include OAuth manageable guilds first
    for (const og of session.guilds || []) {
      seen.add(og.id);
      const live = liveGuilds?.get(og.id);
      resultGuilds.push({
        id: og.id,
        name: live?.name || og.name,
        iconUrl: live?.iconURL?.({ extension: 'png', size: 256 }) ||
          (og.icon ? `https://cdn.discordapp.com/icons/${og.id}/${og.icon}.png?size=256` : null),
        botInGuild: Boolean(live),
        memberCount: live?.memberCount || null,
        owner: Boolean(og.owner || live?.ownerId === userId),
        inviteUrl: inviteUrl(client, og.id),
      });
    }

    // Global Bot Owner also sees all servers the bot is currently in
    if (botOwner && liveGuilds) {
      for (const lg of liveGuilds.values()) {
        if (seen.has(lg.id)) continue;
        resultGuilds.push({
          id: lg.id,
          name: lg.name,
          iconUrl: lg.iconURL?.({ extension: 'png', size: 256 }) || null,
          botInGuild: true,
          memberCount: lg.memberCount || 0,
          owner: lg.ownerId === userId,
          botOwnerAccess: true,
          inviteUrl: inviteUrl(client, lg.id),
        });
      }
    }

    // Sort: Bot-present servers first, then alphabetically
    resultGuilds.sort((a, b) => Number(b.botInGuild) - Number(a.botInGuild) || a.name.localeCompare(b.name));

    return json(res, 200, {
      user: {
        ...session.user,
        avatarUrl: session.user.avatar
          ? `https://cdn.discordapp.com/avatars/${session.user.id}/${session.user.avatar}.png?size=256`
          : null,
        isBotOwner: botOwner,
      },
      guilds: resultGuilds,
    });
  }

  // 3) Guild-Scoped Routes: /api/guilds/:guildId/...
  const guildMatch = pathname.match(/^\/api\/guilds\/(\d{17,20})(?:\/(.*))?$/);
  if (!guildMatch) {
    return false;
  }

  const session = getSession(req);
  if (!session?.user) {
    return json(res, 401, { error: 'Authentication required' });
  }

  const guildId = guildMatch[1];
  const subpath = guildMatch[2] || 'overview';

  const guild = client?.guilds?.cache?.get(guildId);
  if (!guild) {
    return json(res, 404, { error: 'Peace✘ is not in this server yet. Invite the bot first.' });
  }

  const authorized = await canManageGuild(client, session, guildId);
  if (!authorized) {
    return json(res, 403, { error: 'Only Server Owners and Administrators can manage this server.' });
  }

  // GET /api/guilds/:id/overview
  if (subpath === 'overview' && method === 'GET') {
    return json(res, 200, serializeOverview(client, guild));
  }

  // POST /api/guilds/:id/security
  if (subpath === 'security' && method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const cfg = get(guildId, 'security') || {};

      if (typeof body.enabled === 'boolean') cfg.enabled = body.enabled;
      if (typeof body.autoWarn === 'boolean') cfg.autoWarn = body.autoWarn;
      if (['warn', 'timeout', 'kick'].includes(body.action)) cfg.action = body.action;
      if (typeof body.warnThreshold === 'number') {
        cfg.warnThreshold = Math.max(1, Math.min(10, Math.round(body.warnThreshold)));
      }

      if (body.antiLink && typeof body.antiLink === 'object') {
        cfg.antiLink = { ...(cfg.antiLink || { enabled: false, allow: [], blockScam: true }) };
        if (typeof body.antiLink.enabled === 'boolean') cfg.antiLink.enabled = body.antiLink.enabled;
        if (typeof body.antiLink.blockScam === 'boolean') cfg.antiLink.blockScam = body.antiLink.blockScam;
        if (Array.isArray(body.antiLink.allow)) {
          cfg.antiLink.allow = body.antiLink.allow.map((d) => String(d).trim().toLowerCase()).filter(Boolean).slice(0, 100);
        }
      }

      if (body.antiSpam && typeof body.antiSpam === 'object') {
        cfg.antiSpam = { ...(cfg.antiSpam || { enabled: false, maxMessages: 5, intervalMs: 5000 }) };
        if (typeof body.antiSpam.enabled === 'boolean') cfg.antiSpam.enabled = body.antiSpam.enabled;
        if (typeof body.antiSpam.maxMessages === 'number') {
          cfg.antiSpam.maxMessages = Math.max(2, Math.min(20, Math.round(body.antiSpam.maxMessages)));
        }
        if (typeof body.antiSpam.intervalMs === 'number') {
          cfg.antiSpam.intervalMs = Math.max(1000, Math.min(30000, Math.round(body.antiSpam.intervalMs)));
        }
      }

      if (body.antiBot && typeof body.antiBot === 'object') {
        cfg.antiBot = { ...(cfg.antiBot || { enabled: true, whitelistedBots: [], strikes: {} }) };
        if (typeof body.antiBot.enabled === 'boolean') cfg.antiBot.enabled = body.antiBot.enabled;
      }

      if (body.antiNuke && typeof body.antiNuke === 'object') {
        cfg.antiNuke = { ...(cfg.antiNuke || { enabled: false, punishment: 'ban', lockdown: true }) };
        if (typeof body.antiNuke.enabled === 'boolean') cfg.antiNuke.enabled = body.antiNuke.enabled;
        if (typeof body.antiNuke.lockdown === 'boolean') cfg.antiNuke.lockdown = body.antiNuke.lockdown;
        if (['ban', 'kick', 'strip'].includes(body.antiNuke.punishment)) cfg.antiNuke.punishment = body.antiNuke.punishment;
      }

      if (body.antiRaid && typeof body.antiRaid === 'object') {
        cfg.antiRaid = { ...(cfg.antiRaid || { enabled: false, maxJoins: 8, windowMs: 10000 }) };
        if (typeof body.antiRaid.enabled === 'boolean') cfg.antiRaid.enabled = body.antiRaid.enabled;
        if (typeof body.antiRaid.maxJoins === 'number') {
          cfg.antiRaid.maxJoins = Math.max(3, Math.min(100, Math.round(body.antiRaid.maxJoins)));
        }
        if (typeof body.antiRaid.windowMs === 'number') {
          cfg.antiRaid.windowMs = Math.max(3000, Math.min(120000, Math.round(body.antiRaid.windowMs)));
        }
      }

      if (Array.isArray(body.words)) {
        cfg.words = body.words.map((w) => String(w).trim().toLowerCase()).filter(Boolean).slice(0, 200);
      }

      set(guildId, 'security', cfg);
      return json(res, 200, { ok: true, security: cfg });
    } catch (err) {
      return json(res, 400, { error: err.message });
    }
  }

  // POST /api/guilds/:id/antibot/whitelist
  if (subpath === 'antibot/whitelist' && method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const botId = String(body.botId || '').trim();
      const reason = body.reason ? String(body.reason).trim().slice(0, 100) : null;
      if (!/^\d{17,20}$/.test(botId)) {
        return json(res, 400, { error: 'Enter a valid 17-20 digit Discord Bot ID.' });
      }
      const botUser = await client.users.fetch(botId).catch(() => ({ id: botId, username: `Bot-${botId.slice(-4)}` }));
      const adminUser = { id: session.user.id, username: session.user.username, tag: session.user.username };
      const resData = await antiBot.whitelistBot(client, guild, botUser, adminUser, reason);
      return json(res, 200, { ok: true, ...resData, whitelistedBots: antiBot.listWhitelistedBots(guildId) });
    } catch (err) {
      return json(res, 400, { error: err.message });
    }
  }

  // DELETE /api/guilds/:id/antibot/whitelist/:botId
  const unwhitelistMatch = subpath.match(/^antibot\/whitelist\/(\d{17,20})$/);
  if (unwhitelistMatch && method === 'DELETE') {
    const ok = antiBot.unwhitelistBot(guildId, unwhitelistMatch[1]);
    return json(res, ok ? 200 : 404, { ok, whitelistedBots: antiBot.listWhitelistedBots(guildId) });
  }

  // POST /api/guilds/:id/antibot/reset-strikes
  if (subpath === 'antibot/reset-strikes' && method === 'POST') {
    const body = await readJsonBody(req).catch(() => ({}));
    antiBot.clearAdminStrikes(guildId, body.adminId || null);
    return json(res, 200, { ok: true });
  }

  // GET /api/guilds/:id/scamguard
  if (subpath === 'scamguard' && method === 'GET') {
    return json(res, 200, { images: imageGuard.list(guildId) || [] });
  }

  // POST /api/guilds/:id/scamguard (URL or data:image base64 upload)
  if (subpath === 'scamguard' && method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const label = body.label ? String(body.label).trim().slice(0, 80) : null;
      let result;

      if (body.imageBase64) {
        const b64 = String(body.imageBase64).replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
        const buffer = Buffer.from(b64, 'base64');
        if (!buffer.length) {
          return json(res, 400, { error: 'Empty image buffer' });
        }
        result = await imageGuard.blockFromBuffer(guildId, buffer, {
          label,
          addedBy: session.user.id,
        });
      } else if (body.url) {
        result = await imageGuard.blockFromUrl(guildId, String(body.url).trim(), {
          label,
          addedBy: session.user.id,
        });
      } else {
        return json(res, 400, { error: 'Provide either an image URL or upload an image file.' });
      }

      return json(res, 200, { ok: true, ...result, images: imageGuard.list(guildId) || [] });
    } catch (err) {
      return json(res, 400, { error: err.message });
    }
  }

  // DELETE /api/guilds/:id/scamguard/:imageId
  const scamDelMatch = subpath.match(/^scamguard\/([a-zA-Z0-9_-]+)$/);
  if (scamDelMatch && method === 'DELETE') {
    const ok = imageGuard.remove(guildId, scamDelMatch[1]);
    return json(res, ok ? 200 : 404, { ok, images: imageGuard.list(guildId) || [] });
  }

  // POST /api/guilds/:id/trap
  if (subpath === 'trap' && method === 'POST') {
    try {
      const body = await readJsonBody(req);
      if (body.enabled === false) {
        trap.disableTrapChannel(guildId);
        return json(res, 200, { ok: true, trap: get(guildId, 'trap') });
      }

      const channelId = String(body.channelId || '').trim();
      const ch = guild.channels?.cache?.get(channelId);
      if (!ch || !ch.isTextBased?.()) {
        return json(res, 400, { error: 'Please select a valid text channel for the trap.' });
      }

      await trap.setupTrapChannel(client, guild, ch, session.user);
      return json(res, 200, { ok: true, trap: get(guildId, 'trap') });
    } catch (err) {
      return json(res, 400, { error: err.message });
    }
  }

  // POST /api/guilds/:id/trap/revive/:userId
  const trapReviveMatch = subpath.match(/^trap\/revive\/(\d{17,20})$/);
  if (trapReviveMatch && method === 'POST') {
    const targetId = trapReviveMatch[1];
    const member = await guild.members?.fetch?.(targetId).catch(() => null);
    if (member && typeof member.timeout === 'function') {
      await member.timeout(null, `Peace✘ Dashboard Revive by ${session.user.username}`).catch(() => {});
    }
    const trapCfg = get(guildId, 'trap') || {};
    const nextTrapped = { ...(trapCfg.trappedUsers || {}) };
    delete nextTrapped[targetId];
    set(guildId, 'trap', { ...trapCfg, trappedUsers: nextTrapped });
    return json(res, 200, { ok: true, trap: get(guildId, 'trap') });
  }

  // POST /api/guilds/:id/welcome
  if (subpath === 'welcome' && method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const cur = get(guildId, 'welcome') || {};
      const next = { ...cur };
      if (typeof body.enabled === 'boolean') next.enabled = body.enabled;
      if (body.channelId !== undefined) next.channelId = body.channelId || null;
      if (typeof body.dmEnabled === 'boolean') next.dmEnabled = body.dmEnabled;
      if (body.customDmText !== undefined) next.customDmText = body.customDmText || null;
      set(guildId, 'welcome', next);
      return json(res, 200, { ok: true, welcome: next });
    } catch (err) {
      return json(res, 400, { error: err.message });
    }
  }

  // POST /api/guilds/:id/welcome/test
  if (subpath === 'welcome/test' && method === 'POST') {
    const cur = get(guildId, 'welcome') || {};
    const ch = welcomeUtil.resolveWelcomeChannel(guild, cur);
    if (!ch) {
      return json(res, 400, { error: 'Please choose & save a Welcome Channel first.' });
    }
    const member = await guild.members?.fetch?.(session.user.id).catch(() => null);
    const payload = welcomeUtil.buildWelcomePayload({ guild, member: member || { id: session.user.id, user: session.user } });
    await ch.send(payload);
    return json(res, 200, { ok: true, channelId: ch.id });
  }

  // POST /api/guilds/:id/exit
  if (subpath === 'exit' && method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const cur = get(guildId, 'farewell') || {};
      const next = { ...cur };
      if (typeof body.enabled === 'boolean') next.enabled = body.enabled;
      if (body.channelId !== undefined) next.channelId = body.channelId || null;
      set(guildId, 'farewell', next);
      return json(res, 200, { ok: true, farewell: next });
    } catch (err) {
      return json(res, 400, { error: err.message });
    }
  }

  // POST /api/guilds/:id/exit/test
  if (subpath === 'exit/test' && method === 'POST') {
    const cur = get(guildId, 'farewell') || {};
    const ch = welcomeUtil.resolveExitChannel(guild, cur);
    if (!ch) {
      return json(res, 400, { error: 'Please choose & save an Exit Channel first.' });
    }
    const member = await guild.members?.fetch?.(session.user.id).catch(() => null);
    const roles = member?.roles?.cache ? [...member.roles.cache.values()].filter((r) => r.id !== guild.id) : [];
    const payload = welcomeUtil.buildExitPayload({
      guild,
      user: member?.user || session.user,
      member,
      roles,
      memberCount: guild.memberCount,
    });
    await ch.send(payload);
    return json(res, 200, { ok: true, channelId: ch.id });
  }

  // POST /api/guilds/:id/logs
  if (subpath === 'logs' && method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const cur = get(guildId, 'logs') || {};
      const allowedKeys = ['security', 'moderation', 'message', 'entry', 'exit', 'voice', 'role', 'server'];
      for (const k of allowedKeys) {
        if (body[k] !== undefined) cur[k] = body[k] || null;
      }
      set(guildId, 'logs', cur);
      return json(res, 200, { ok: true, logs: cur });
    } catch (err) {
      return json(res, 400, { error: err.message });
    }
  }

  // POST /api/guilds/:id/embed-send
  if (subpath === 'embed-send' && method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const channelId = String(body.channelId || '').trim();
      const ch = guild.channels?.cache?.get(channelId);
      if (!ch || !ch.isTextBased?.()) {
        return json(res, 400, { error: 'Select a valid text channel.' });
      }
      const title = String(body.title || '').trim().slice(0, 256);
      const description = String(body.description || '').trim().slice(0, 4000);
      if (!title && !description) {
        return json(res, 400, { error: 'Provide a title or description for your embed card.' });
      }

      let color = 0xff5a1f;
      if (body.color && /^#?[0-9a-fA-F]{6}$/.test(String(body.color))) {
        color = parseInt(String(body.color).replace('#', ''), 16);
      }

      const embed = new EmbedBuilder().setColor(color).setTimestamp();
      if (title) embed.setTitle(title);
      if (description) embed.setDescription(description);
      if (body.footer) embed.setFooter({ text: String(body.footer).slice(0, 200) });
      if (body.imageUrl && /^https?:\/\//i.test(String(body.imageUrl))) {
        embed.setImage(String(body.imageUrl).trim());
      }

      await ch.send({ embeds: [embed] });
      return json(res, 200, { ok: true, channelId: ch.id });
    } catch (err) {
      return json(res, 400, { error: err.message });
    }
  }

  return json(res, 404, { error: 'API endpoint not found' });
}

module.exports = { handleApiRequest, serializeOverview };
