/*
 * Peace✘ - Discord Bot
 * Developed by Smith.Code
 *
 * SECURITY — ANTI-BOT PROTECTION (Zero-Trust Bot Defense)
 *
 * Core Policy:
 * 1. Server Owner & Global Bot Owners can add ANY bot freely with zero restrictions.
 * 2. Administrators can add bots ONLY if the bot's ID has been whitelisted beforehand.
 * 3. When an Admin whitelists a bot, an instant clean Markdown Card DM (non-embed)
 *    is sent to the Server Owner with server name, admin info, and bot info.
 * 4. If an unwhitelisted bot is added by an Admin or external script:
 *    - The unauthorized bot is kicked immediately (Zero Reaction Time).
 *    - Admin Strike 1: Warning DM issued (Strike 1/3).
 *    - Admin Strike 2: Final Warning DM issued (Strike 2/3).
 *    - Admin Strike 3: Administrator is KICKED from the server!
 *    - Server Owner receives an immediate threat interception DM card.
 */

const { AuditLogEvent } = require('discord.js');
const { get, set } = require('../utils/settings');
const { isBotOwner } = require('../utils/owners');
const { sendLog } = require('../utils/logging');

function updateSecurity(guildId, fn) {
  const cfg = get(guildId, 'security') || {};
  fn(cfg);
  set(guildId, 'security', cfg);
  return cfg;
}

/**
 * Format the Server Owner Whitelist Notice as a clean Markdown Card (non-embed).
 */
function formatOwnerWhitelistCard({ guild, admin, bot, reason = null }) {
  const ts = Math.floor(Date.now() / 1000);
  const adminName = admin.tag || admin.username || 'Administrator';
  const botName = bot.tag || bot.username || 'Bot';

  return (
    `╭─── 🛡️ **Peace✘ Anti-Bot — Whitelist Notice** ───\n` +
    `│ \n` +
    `│ 🤖 **Bot Pre-Approved for Addition**\n` +
    `│ An administrator has whitelisted a bot to join your server.\n` +
    `│ \n` +
    `│ 📌 **Server:** **${guild.name}** (\`${guild.id}\`)\n` +
    `│ 👤 **Whitelisted By:** **${adminName}** (\`${admin.id}\`)\n` +
    `│ 🤖 **Bot Approved:** **${botName}** (\`${bot.id}\`)\n` +
    (reason ? `│ 📝 **Reason:** \`${reason}\`\n` : '') +
    `│ 🕒 **Action Time:** <t:${ts}:F> (<t:${ts}:R>)\n` +
    `│ \n` +
    `│ ℹ️ *Only whitelisted bots or bots added directly by you (Server Owner) can join.*\n` +
    `│ *Unauthorized bot additions will be kicked immediately.*\n` +
    `╰──────────────────────────────────────────`
  );
}

/**
 * Format the Admin Strike Warning Card as a clean Markdown Card (non-embed).
 */
function formatAdminWarningCard({ guild, admin, bot, strike }) {
  const botName = bot.tag || bot.username || 'Unauthorized Bot';
  return (
    `╭─── ⚠️ **Peace✘ Anti-Bot — Security Violation** ───\n` +
    `│ \n` +
    `│ 🚨 **Unauthorized Bot Addition Blocked**\n` +
    `│ You attempted to add **${botName}** (\`${bot.id}\`) to **${guild.name}** without whitelisting it first.\n` +
    `│ \n` +
    `│ • **Action Taken:** The unauthorized bot was **kicked immediately**.\n` +
    `│ • **Your Strike Status:** **Strike ${strike}/3** ${strike === 2 ? '⚠️ **(FINAL WARNING)**' : ''}\n` +
    `│ \n` +
    `│ ⚠️ **Important Policy:**\n` +
    `│ > Administrators must whitelist bot IDs before inviting them via \`/antibot\`.\n` +
    `│ > Reaching **Strike 3** will result in an **automatic kick** from the server.\n` +
    `╰──────────────────────────────────────────`
  );
}

/**
 * Format the Admin Kicked Notice as a clean Markdown Card (non-embed).
 */
function formatAdminKickedCard({ guild, admin, bot }) {
  const botName = bot.tag || bot.username || 'Unauthorized Bot';
  return (
    `╭─── ⛔ **Peace✘ Anti-Bot — Account Removed** ───\n` +
    `│ \n` +
    `│ 🚨 **3-Strike Limit Exceeded: Administrator Kicked**\n` +
    `│ You have been removed from **${guild.name}** for repeatedly adding unapproved bots (\`${botName}\`).\n` +
    `│ \n` +
    `│ • **Total Violations:** 3/3 Unauthorized Additions\n` +
    `│ • **Enforcement:** Zero-Trust Account Neutralization\n` +
    `│ \n` +
    `│ 🛡️ *If your account was compromised or token-logged, please change your password and 2FA immediately.*\n` +
    `╰──────────────────────────────────────────`
  );
}

/**
 * Format the Server Owner Threat Interception Card as a clean Markdown Card (non-embed).
 */
function formatOwnerBotBlockedCard({ guild, admin, bot, strike = 1, adminKicked = false }) {
  const ts = Math.floor(Date.now() / 1000);
  const botName = bot.tag || bot.username || 'Unauthorized Bot';
  const adminStr = admin ? `**${admin.tag || admin.username}** (\`${admin.id}\`)` : '`Unknown / External Script`';

  return (
    `╭─── 🚨 **Peace✘ Anti-Bot — Threat Intercepted** ───\n` +
    `│ \n` +
    `│ 🛑 **Unauthorized Bot Addition Intercepted**\n` +
    `│ A bot was added without prior whitelist approval and has been **kicked immediately**.\n` +
    `│ \n` +
    `│ 📌 **Server:** **${guild.name}** (\`${guild.id}\`)\n` +
    `│ 🤖 **Blocked Bot:** **${botName}** (\`${bot.id}\`)\n` +
    `│ 👤 **Invited By:** ${adminStr}\n` +
    `│ ⚠️ **Inviter Strike:** **Strike ${strike}/3** ${adminKicked ? '➔ 🚨 **ADMIN KICKED FROM SERVER**' : '*(Warning issued)*'}\n` +
    `│ 🕒 **Intercepted At:** <t:${ts}:F> (<t:${ts}:R>)\n` +
    `│ \n` +
    `│ 🛡️ *Zero-Trust Defense: Server protected from rogue additions.*\n` +
    `╰──────────────────────────────────────────`
  );
}

/**
 * Check if a bot ID is currently whitelisted in the guild.
 */
function isBotWhitelisted(guildId, botId) {
  if (!guildId || !botId) return false;
  const cfg = get(guildId, 'security') || {};
  const list = cfg.antiBot?.whitelistedBots || [];
  return list.some((b) => (typeof b === 'string' ? b === botId : b.id === botId));
}

/**
 * Retrieve the full list of whitelisted bots in the guild.
 */
function listWhitelistedBots(guildId) {
  if (!guildId) return [];
  const cfg = get(guildId, 'security') || {};
  return cfg.antiBot?.whitelistedBots || [];
}

/**
 * Add a bot to the guild's whitelist and send the Server Owner DM card.
 */
async function whitelistBot(client, guild, botUser, adminUser, reason = null) {
  if (!guild?.id || !botUser?.id) {
    throw new Error('Invalid guild or bot user provided');
  }

  const botId = botUser.id;
  const botName = botUser.tag || botUser.username || `Bot-${botId.slice(-4)}`;
  const adminId = adminUser.id;
  const adminName = adminUser.tag || adminUser.username || `Admin-${adminId.slice(-4)}`;
  const now = Date.now();

  let alreadyWhitelisted = false;
  let entry = null;

  updateSecurity(guild.id, (cfg) => {
    cfg.antiBot = cfg.antiBot || { enabled: true, whitelistedBots: [], strikes: {} };
    cfg.antiBot.whitelistedBots = cfg.antiBot.whitelistedBots || [];

    const existingIdx = cfg.antiBot.whitelistedBots.findIndex(
      (b) => (typeof b === 'string' ? b === botId : b.id === botId)
    );

    if (existingIdx !== -1) {
      alreadyWhitelisted = true;
      entry = typeof cfg.antiBot.whitelistedBots[existingIdx] === 'string'
        ? { id: botId, name: botName, addedBy: adminId, addedByName: adminName, addedAt: now, reason }
        : cfg.antiBot.whitelistedBots[existingIdx];
    } else {
      entry = {
        id: botId,
        name: botName,
        addedBy: adminId,
        addedByName: adminName,
        addedAt: now,
        reason: reason || null,
      };
      cfg.antiBot.whitelistedBots.push(entry);
    }
  });

  // Send the clean Markdown Card DM to Server Owner (if admin is not the owner)
  const ownerId = guild.ownerId;
  if (ownerId && ownerId !== adminId && client?.users?.fetch) {
    try {
      const owner = await client.users.fetch(ownerId).catch(() => null);
      if (owner && typeof owner.send === 'function') {
        const cardMessage = formatOwnerWhitelistCard({ guild, admin: adminUser, bot: botUser, reason });
        await owner.send({ content: cardMessage }).catch(() => {});
      }
    } catch {}
  }

  return { success: true, alreadyWhitelisted, entry };
}

/**
 * Remove a bot from the guild's whitelist.
 */
function unwhitelistBot(guildId, botId) {
  if (!guildId || !botId) return false;
  let removed = false;

  updateSecurity(guildId, (cfg) => {
    cfg.antiBot = cfg.antiBot || { enabled: true, whitelistedBots: [], strikes: {} };
    const initialLen = (cfg.antiBot.whitelistedBots || []).length;
    cfg.antiBot.whitelistedBots = (cfg.antiBot.whitelistedBots || []).filter(
      (b) => (typeof b === 'string' ? b !== botId : b.id !== botId)
    );
    if (cfg.antiBot.whitelistedBots.length < initialLen) {
      removed = true;
    }
  });

  return removed;
}

/**
 * Record a strike against an Administrator who invited an unapproved bot.
 * Returns { strike: number, kicked: boolean }.
 */
function recordAdminStrike(guildId, adminId, botId) {
  let strikeCount = 1;

  updateSecurity(guildId, (cfg) => {
    cfg.antiBot = cfg.antiBot || { enabled: true, whitelistedBots: [], strikes: {} };
    cfg.antiBot.strikes = cfg.antiBot.strikes || {};

    const cur = cfg.antiBot.strikes[adminId] || { count: 0, lastAt: 0, violations: [] };
    cur.count = (cur.count || 0) + 1;
    cur.lastAt = Date.now();
    cur.violations = cur.violations || [];
    cur.violations.push({ botId, at: Date.now() });

    cfg.antiBot.strikes[adminId] = cur;
    strikeCount = cur.count;
  });

  return { strike: strikeCount, kicked: strikeCount >= 3 };
}

/**
 * Clear strikes for a specific administrator or all administrators.
 */
function clearAdminStrikes(guildId, adminId = null) {
  updateSecurity(guildId, (cfg) => {
    cfg.antiBot = cfg.antiBot || { enabled: true, whitelistedBots: [], strikes: {} };
    if (adminId) {
      if (cfg.antiBot.strikes) delete cfg.antiBot.strikes[adminId];
    } else {
      cfg.antiBot.strikes = {};
    }
  });
}

/**
 * Retrieve strikes for an administrator.
 */
function getAdminStrikes(guildId, adminId) {
  const cfg = get(guildId, 'security') || {};
  return cfg.antiBot?.strikes?.[adminId]?.count || 0;
}

const handledBots = new Set();

function clearHandledBots() {
  handledBots.clear();
}

/**
 * Core Bot Join Interception Engine:
 * Evaluates a joining bot member against Zero-Trust Anti-Bot policies.
 */
async function handleBotJoin(client, member) {
  if (!member?.user?.bot || !member.guild) {
    return { action: 'ignored' };
  }
  if (handledBots.has(member.id)) {
    return { action: 'duplicate' };
  }
  handledBots.add(member.id);
  const _timer = setTimeout(() => handledBots.delete(member.id), 10_000);
  if (typeof _timer.unref === 'function') _timer.unref();

  const guild = member.guild;
  const cfg = get(guild.id, 'security') || {};

  // If Anti-Bot protection is disabled for this server, do nothing
  if (cfg.antiBot?.enabled === false) {
    return { action: 'disabled' };
  }

  // 1. Resolve inviter from Discord Audit Logs
  let inviter = null;
  if (guild.fetchAuditLogs) {
    try {
      const audit = await guild.fetchAuditLogs({
        type: AuditLogEvent.BotAdd,
        limit: 5,
      }).catch(() => null);

      if (audit?.entries) {
        // Look for matching entry within the last 30 seconds
        const match = audit.entries.find((entry) => {
          const targetMatches = entry.targetId === member.id || entry.target?.id === member.id;
          const fresh = entry.createdTimestamp >= Date.now() - 30_000;
          return targetMatches && fresh;
        });

        inviter = match?.executor || audit.entries.first()?.executor || null;
      }
    } catch {}
  }

  // 2. SERVER OWNER & BOT OWNER: Zero restrictions!
  const isServerOwner = inviter && inviter.id === guild.ownerId;
  const isGlobalBotOwner = inviter && isBotOwner(inviter.id);

  if (isServerOwner || isGlobalBotOwner) {
    return { action: 'allowed', reason: 'owner_inviter', inviter };
  }

  // 3. WHITELISTED BOT: Allowed!
  const whitelisted = isBotWhitelisted(guild.id, member.id);
  if (whitelisted) {
    return { action: 'allowed', reason: 'whitelisted', inviter };
  }

  // 4. UNAUTHORIZED BOT: Kick immediately!
  if (typeof member.kick === 'function') {
    await Promise.resolve(member.kick('PeaceX Anti-Bot: Unauthorized bot addition (not whitelisted)')).catch(() => {});
  }

  let strikeInfo = { strike: 1, kicked: false };

  // 5. 3-Strike enforcement against Administrator inviter
  if (inviter && inviter.id !== guild.ownerId && !isBotOwner(inviter.id)) {
    strikeInfo = recordAdminStrike(guild.id, inviter.id, member.id);

    if (strikeInfo.strike >= 3) {
      // 3rd strike -> Kick Administrator
      try {
        const adminMember = await guild.members.fetch(inviter.id).catch(() => null);
        if (adminMember && adminMember.kickable) {
          // Send kick advisory card to admin first
          if (typeof inviter.send === 'function') {
            const kickedCard = formatAdminKickedCard({ guild, admin: inviter, bot: member.user });
            await inviter.send({ content: kickedCard }).catch(() => {});
          }
          if (typeof adminMember.kick === 'function') {
            await Promise.resolve(adminMember.kick('PeaceX Anti-Bot: 3rd unauthorized bot addition attempt')).catch(() => {});
          }
          strikeInfo.kicked = true;
        }
      } catch {}
    } else {
      // Strike 1 or Strike 2 -> Send Warning DM Card to admin
      if (typeof inviter.send === 'function') {
        try {
          const warningCard = formatAdminWarningCard({ guild, admin: inviter, bot: member.user, strike: strikeInfo.strike });
          await inviter.send({ content: warningCard }).catch(() => {});
        } catch {}
      }
    }
  }

  // 6. Send Alert Card to Server Owner
  const ownerId = guild.ownerId;
  if (ownerId && client.users?.fetch) {
    try {
      const owner = await client.users.fetch(ownerId).catch(() => null);
      if (owner && typeof owner.send === 'function') {
        const ownerAlertCard = formatOwnerBotBlockedCard({
          guild,
          admin: inviter,
          bot: member.user,
          strike: strikeInfo.strike,
          adminKicked: strikeInfo.kicked,
        });
        await owner.send({ content: ownerAlertCard }).catch(() => {});
      }
    } catch {}
  }

  // 7. Security Log Channel notification
  try {
    const { errorEmbed } = require('../utils/decorations');
    const logEmbed = errorEmbed({
      title: '🤖 Anti-Bot — Unauthorized Bot Kicked',
      description:
        `**Bot:** **${member.user.tag || member.user.username}** (\`${member.id}\`)\n` +
        `**Invited By:** ${inviter ? `<@${inviter.id}> (\`${inviter.id}\`)` : '`Unknown / External Script`'}\n` +
        `**Strike Count:** **Strike ${strikeInfo.strike}/3**\n` +
        `**Action:** Bot was **kicked immediately**.` +
        (strikeInfo.kicked ? '\n🚨 **Administrator was KICKED for exceeding 3 strikes!**' : ''),
    });
    await sendLog(client, guild.id, 'security', { embeds: [logEmbed] }).catch(() => {});
  } catch {}

  return { action: 'blocked', reason: 'unauthorized', inviter, strike: strikeInfo.strike, adminKicked: strikeInfo.kicked };
}

module.exports = {
  formatOwnerWhitelistCard,
  formatAdminWarningCard,
  formatAdminKickedCard,
  formatOwnerBotBlockedCard,
  isBotWhitelisted,
  listWhitelistedBots,
  whitelistBot,
  unwhitelistBot,
  recordAdminStrike,
  clearAdminStrikes,
  getAdminStrikes,
  clearHandledBots,
  handleBotJoin,
};
