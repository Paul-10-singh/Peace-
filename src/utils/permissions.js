/*
 * Peace✘ - Discord Bot
 * Developed by Smith.Code
 *
 * Centralized 4-tier permission system — single source of truth.
 *   EVERYONE (1) -> no restriction
 *   ADMIN    (2) -> admin OR per-guild security-whitelisted member
 *   OWNER    (3) -> main OWNER_ID, Discord server owner (guild.ownerId), or extra owners
 *   TRUSTED  (4) -> owner OR bot-wide trusted member (data/whitelist.json, /trusted)
 *
 * Commands not listed anywhere default to OWNER (tier 3).
 * Commands in BOT_OWNER_COMMANDS are strictly reserved for the Global Bot Owner.
 */
const { PermissionFlagsBits } = require('discord.js');
const { isOwner, isBotOwner, BOT_OWNER_COMMANDS } = require('./owners');
const { isTrusted } = require('./whitelist');
const { get, getList } = require('./settings');

const TIERS = { EVERYONE: 1, ADMIN: 2, OWNER: 3, TRUSTED: 4 };

// Fun Mode commands (/p1, /p2)
const FUN_COMMANDS = new Set(['p1', 'p2']);

// Commands accessible to Server Owner, Bot Owner, or anyone with Discord Administrator permission
const ADMIN_ROLE_COMMANDS = new Set(['welcome', 'exit', 'set']);

// ------------- role-gated "everyone" commands -----------------------------
// Still shown as EVERYONE tier (no Discord permission required) but only
// members holding the per-guild role configured via /vcrole may run them.
// Owner bypasses. /vc stats stays open to everyone.
const VC_ROLE_LOCKED = new Set(['vctask', 'vcstats_custom', 'vchart']);

// Commands fully available to everyone (all subcommands if any).
const EVERYONE = new Set([
  // utility
  'help', 'all', 'ping', 'support', 'avatar', 'serverinfo', 'userinfo', 'roles',
  'poll', 'remind', 'afk', 'note',
  // voice (24/7 aware)
  'stop', 'disconnect',
  // voice activity stats
  'vcstats', 'vcstats_custom', 'vchart', 'vctask',
  // music
  'play', 'pause', 'resume', 'skip', 'queue', 'nowplaying', 'volume', 'loop', 'shuffle', 'filter', 'seek',
]);

// Commands gated by the server-specific whitelist (all subcommands if any).
const ADMIN = new Set([
  // moderation
  'timeout', 'untimeout', 'warn',
  // words / anti-words filters
  'words', 'antiwords',
  // anti-spam
  'antispam',
  // anti-bot
  'antibot',
  // utility
  'lock', 'unlock', 'say', 'role',
]);

// Commands gated by the bot-wide trusted list (owner OR /trusted member) - all subcommands.
const TRUSTED = new Set([
  'kick', 'ban', 'timeout',
]);

// Commands whose subcommands are split across tiers.
// Missing subcommands fall back to the command's `default`.
const SUBCOMMANDS = {
  security: { default: TIERS.OWNER, status: TIERS.ADMIN },
  whitelist: { default: TIERS.OWNER, list: TIERS.ADMIN },
  ignore: { default: TIERS.OWNER, list: TIERS.ADMIN },
};

function getCommandTier(command, sub = null) {
  const entry = SUBCOMMANDS[command];
  if (entry) {
    if (sub && entry[sub] !== undefined) return entry[sub];
    return entry.default;
  }
  if (EVERYONE.has(command)) return TIERS.EVERYONE;
  if (TRUSTED.has(command)) return TIERS.TRUSTED;
  if (ADMIN.has(command)) return TIERS.ADMIN;
  return TIERS.OWNER;
}

// user = { id } | interaction.member | message.member, guild = Guild | null
// DMs have no whitelist/roles. `user` needs .id; role-gated checks need .roles.
function hasFunAccess(user, guild) {
  if (!user) return false;
  const uid = String(user.id || user.user?.id || '');
  if (!uid) return false;
  // 1. Global Bot Owner
  if (isBotOwner(uid)) return true;
  // 2. Server Owner (guild owner or extra owner)
  if (isOwner(uid, guild?.id, guild)) return true;
  // 3. Whitelisted / Trusted member
  if (guild && isTrusted(uid, guild.id)) return true;
  if (guild && getList(guild.id, 'security', 'whitelist').includes(uid)) return true;
  // 4. Server Admins (Administrator or ManageGuild)
  if (
    user.permissions?.has?.(PermissionFlagsBits.Administrator) ||
    user.permissions?.has?.(PermissionFlagsBits.ManageGuild) ||
    user.member?.permissions?.has?.(PermissionFlagsBits.Administrator) ||
    user.member?.permissions?.has?.(PermissionFlagsBits.ManageGuild)
  ) {
    return true;
  }
  return false;
}

function hasAccess(user, guild, command, sub = null) {
  // If the command or subcommand is strictly for the Global Bot Owner
  if (BOT_OWNER_COMMANDS.has(command) || (sub && BOT_OWNER_COMMANDS.has(sub))) {
    return isBotOwner(user.id);
  }

  // Global Bot Owner (everywhere) or Server Owner (in this guild)
  if (isOwner(user.id, guild?.id, guild)) return true;

  if (FUN_COMMANDS.has(command)) {
    return hasFunAccess(user, guild);
  }

  if (ADMIN_ROLE_COMMANDS.has(command)) {
    if (!guild) return false;
    return !!(
      user?.permissions?.has?.(PermissionFlagsBits.Administrator) ||
      user?.member?.permissions?.has?.(PermissionFlagsBits.Administrator)
    );
  }

  const tier = getCommandTier(command, sub);
  if (tier === TIERS.EVERYONE) {
    if (VC_ROLE_LOCKED.has(command)) return hasVcRole(user, guild);
    return true;
  }
  if (tier === TIERS.TRUSTED) {
    return !!(guild && isTrusted(user.id, guild.id));
  }
  if (tier === TIERS.ADMIN && guild) {
    return getList(guild.id, 'security', 'whitelist').includes(user.id);
  }
  return false;
}

// True if the member holds the role configured via /vcrole (owner bypass handled above).
function hasVcRole(user, guild) {
  if (!guild) return false;
  const required = get(guild.id, 'vcrole').roleId;
  if (!required) return false;
  return !!user?.roles?.cache?.has(required) || !!user?.roles?.has(required);
}

// True if the user can run at least one subcommand of an interactive command.
function canRunAny(user, guild, command) {
  if (hasAccess(user, guild, command.data.name)) return true;
  const json = command.data.toJSON();
  const subs = (json.options || []).filter((o) => o.type === 1).map((o) => o.name);
  return subs.some((sub) => hasAccess(user, guild, command.data.name, sub));
}

module.exports = { TIERS, getCommandTier, hasAccess, canRunAny, hasFunAccess };
