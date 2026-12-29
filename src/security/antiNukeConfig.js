/*
 * Peace✘ - Discord Bot
 * Developed by Smith.Code
 *
 * Granular Anti-Nuke module configuration (Astroz-style fast per-module toggles
 * backed by Peace✘'s Zero-Trust security settings).
 */
const { get, set } = require('../utils/settings');

const ANTINUKE_MODULES = [
  { key: 'antibot', label: 'Anti Bot', capability: 'bot.add' },
  { key: 'antiban', label: 'Anti Ban', capability: 'ban' },
  { key: 'antikick', label: 'Anti Kick', capability: 'kick' },
  { key: 'antichannel-create', label: 'Anti Channel Create', capability: 'channel.create' },
  { key: 'antichannel-delete', label: 'Anti Channel Delete', capability: 'channel.delete' },
  { key: 'antichannel-update', label: 'Anti Channel Update', capability: 'channel.update' },
  { key: 'antirole-create', label: 'Anti Role Create', capability: 'role.create' },
  { key: 'antirole-delete', label: 'Anti Role Delete', capability: 'role.delete' },
  { key: 'antirole-update', label: 'Anti Role Update', capability: 'role.update' },
  { key: 'antiwebhook', label: 'Anti Webhook Create', capability: 'webhook.manage' },
  { key: 'antiserver', label: 'Anti Guild Update', capability: 'guild.update' },
  { key: 'antiemoji-create', label: 'Anti Emoji Create', capability: 'emoji.create' },
  { key: 'antiemoji-delete', label: 'Anti Emoji Delete', capability: 'emoji.delete' },
  { key: 'antiemoji-update', label: 'Anti Emoji Update', capability: 'emoji.update' },
  { key: 'antiping', label: 'Anti Everyone/Here Mention', capability: 'mention.everyone' },
  { key: 'antiprune', label: 'Anti Prune', capability: 'prune' },
  { key: 'antimemberrole-update', label: 'Anti Member Role Update', capability: 'role.grant' },
];

const CAPABILITY_TO_MODULE = new Map([
  ...ANTINUKE_MODULES.map((m) => [m.capability, m.key]),
  ['emoji.manage', 'antiemoji-create'],
]);

function defaultModulesState() {
  const obj = {};
  for (const m of ANTINUKE_MODULES) obj[m.key] = true;
  return obj;
}

function getAntiNukeConfig(guildId) {
  const sec = get(guildId, 'security') || {};
  const antiNuke = sec.antiNuke || {};
  return {
    enabled: Boolean(antiNuke.enabled),
    punishment: antiNuke.punishment || 'ban',
    lockdown: Boolean(antiNuke.lockdown),
    whitelistRoles: Array.isArray(antiNuke.whitelistRoles) ? antiNuke.whitelistRoles : [],
    whitelistUsers: Array.isArray(antiNuke.whitelistUsers) ? antiNuke.whitelistUsers : [],
    modules: { ...defaultModulesState(), ...(antiNuke.modules || {}) },
  };
}

function saveAntiNukeConfig(guildId, patch = {}) {
  const sec = get(guildId, 'security') || {};
  const current = getAntiNukeConfig(guildId);
  sec.antiNuke = {
    ...current,
    ...patch,
    modules: {
      ...current.modules,
      ...(patch.modules || {}),
    },
  };
  set(guildId, 'security', sec);
  return sec.antiNuke;
}

function isModuleEnabled(guildId, capabilityOrKey) {
  const cfg = getAntiNukeConfig(guildId);
  if (!cfg.enabled) return false;
  const moduleKey = CAPABILITY_TO_MODULE.get(capabilityOrKey) || capabilityOrKey;
  if (!(moduleKey in cfg.modules)) return true;
  return cfg.modules[moduleKey] !== false;
}

function toggleModule(guildId, moduleKey) {
  const mod = ANTINUKE_MODULES.find((m) => m.key === moduleKey);
  if (!mod) return { ok: false, error: 'Unknown anti-nuke module.' };
  const cfg = getAntiNukeConfig(guildId);
  const nextVal = !cfg.modules[moduleKey];
  saveAntiNukeConfig(guildId, { modules: { [moduleKey]: nextVal } });
  return { ok: true, module: mod, enabled: nextVal };
}

module.exports = {
  ANTINUKE_MODULES,
  getAntiNukeConfig,
  saveAntiNukeConfig,
  isModuleEnabled,
  toggleModule,
};
