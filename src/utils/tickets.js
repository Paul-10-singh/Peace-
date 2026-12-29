/*
 * Peace✘ - Discord Bot
 * Developed by Smith.Code
 */
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const FILE = path.join(DATA_DIR, 'tickets.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(FILE)) fs.writeFileSync(FILE, JSON.stringify({ config: {}, counter: 0, tickets: {} }, null, 2), 'utf8');

let cache = JSON.parse(fs.readFileSync(FILE, 'utf8'));
if (!cache.config) cache.config = {};
if (!cache.tickets) cache.tickets = {};

function persist() {
  fs.writeFileSync(FILE, JSON.stringify(cache, null, 2), 'utf8');
}

// Ticket id prefix fallback (e.g. the "PX" in "PX-0001").
const TICKET_PREFIX = 'PX';
const MAX_CATEGORIES = 25;

// Default ticket categories used when a server hasn't customized its own list yet.
const DEFAULT_CATEGORIES = [
  { id: 'general-support', label: 'General Support', emoji: '🛠️', description: 'Questions, help, or general inquiries' },
  { id: 'report-scam', label: 'Report / Scam', emoji: '🚨', description: 'Report a member, scammer, or rule violation' },
  { id: 'guild-joining', label: 'Guild Joining', emoji: '🏢', description: 'Apply to join or verify your guild status' },
  { id: 'partnership', label: 'Partnership', emoji: '🤝', description: 'Server partnerships and collaborations' },
];

function cloneDefaults() {
  return DEFAULT_CATEGORIES.map((c) => ({ ...c }));
}

function getConfig(guildId) {
  if (!cache.config[guildId]) {
    cache.config[guildId] = {
      staffRole: null,
      logChannel: null,
      helpChannel: null,
      rulesUrl: null,
      bannerUrl: null,
      prefix: TICKET_PREFIX,
      accentColor: 0x8b5cf6,
      categories: null,
    };
    persist();
  }
  return cache.config[guildId];
}

function updateConfig(guildId, patch = {}) {
  const config = getConfig(guildId);
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) config[k] = v;
  }
  persist();
  return config;
}

function getCategories(guildId) {
  const config = guildId ? getConfig(guildId) : null;
  if (Array.isArray(config?.categories) && config.categories.length > 0) {
    return config.categories;
  }
  return DEFAULT_CATEGORIES;
}

function categoryOf(id, guildId) {
  const list = getCategories(guildId);
  return list.find((c) => c.id === id) || DEFAULT_CATEGORIES.find((c) => c.id === id) || null;
}

function slugifyCategory(label) {
  return String(label || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || `cat-${Date.now().toString(36)}`;
}

function addCategory(guildId, { label, emoji, description } = {}) {
  const cleanLabel = String(label || '').trim().slice(0, 80);
  if (!cleanLabel) return { ok: false, error: 'Category name cannot be empty.' };

  const config = getConfig(guildId);
  const current = Array.isArray(config.categories) && config.categories.length
    ? [...config.categories]
    : cloneDefaults();

  if (current.length >= MAX_CATEGORIES) {
    return { ok: false, error: `Maximum of ${MAX_CATEGORIES} categories reached.` };
  }

  let id = slugifyCategory(cleanLabel);
  if (current.some((c) => c.id === id)) {
    id = `${id}-${(current.length + 1).toString(36)}`;
  }

  const entry = {
    id,
    label: cleanLabel,
    emoji: String(emoji || '🎫').trim().slice(0, 32) || '🎫',
    description: String(description || `Open a ${cleanLabel} ticket`).trim().slice(0, 100),
  };
  current.push(entry);
  config.categories = current;
  persist();
  return { ok: true, category: entry, categories: current };
}

function removeCategory(guildId, categoryId) {
  const config = getConfig(guildId);
  const current = Array.isArray(config.categories) && config.categories.length
    ? [...config.categories]
    : cloneDefaults();

  if (current.length <= 1) {
    return { ok: false, error: 'You must keep at least 1 ticket category.' };
  }

  const next = current.filter((c) => c.id !== categoryId);
  if (next.length === current.length) {
    return { ok: false, error: 'Category not found.' };
  }

  config.categories = next;
  persist();
  return { ok: true, categories: next };
}

function resetCategories(guildId) {
  const config = getConfig(guildId);
  config.categories = cloneDefaults();
  persist();
  return config.categories;
}

function setStaffRole(guildId, roleId) {
  return updateConfig(guildId, { staffRole: roleId });
}

function setLogChannel(guildId, channelId) {
  return updateConfig(guildId, { logChannel: channelId });
}

// Returns the next ticket id formatted like PX-0001 and advances the counter.
function nextTicketId(guildId) {
  cache.counter += 1;
  const padded = String(cache.counter).padStart(4, '0');
  const prefix = (guildId ? getConfig(guildId).prefix : null) || TICKET_PREFIX;
  persist();
  return `${prefix}-${padded}`;
}

function guildTickets(guildId) {
  if (!Array.isArray(cache.tickets[guildId])) cache.tickets[guildId] = [];
  return cache.tickets[guildId];
}

function openTicket(guildId, entry) {
  guildTickets(guildId).push(entry);
  persist();
  return entry;
}

// Returns an open ticket for this user+category, or null. Keeps one open ticket
// per user per category (prevents spam-opening).
function getOpenTicket(guildId, userId, categoryId) {
  const open = guildTickets(guildId).find(
    (t) => t.userId === userId && t.categoryId === categoryId && !t.closed
  );
  return open || null;
}

function getTicketByChannel(guildId, channelId) {
  return guildTickets(guildId).find((t) => t.channelId === channelId && !t.closed) || null;
}

function claimTicket(guildId, channelId, staffId) {
  const ticket = getTicketByChannel(guildId, channelId);
  if (ticket) {
    ticket.claimedBy = staffId;
    persist();
  }
  return ticket;
}

function closeTicket(guildId, channelId) {
  const ticket = getTicketByChannel(guildId, channelId);
  if (ticket) {
    ticket.closed = true;
    ticket.closedAt = Date.now();
  }
  persist();
  return ticket;
}

module.exports = {
  TICKET_PREFIX,
  CATEGORIES: DEFAULT_CATEGORIES,
  DEFAULT_CATEGORIES,
  getCategories,
  categoryOf,
  addCategory,
  removeCategory,
  resetCategories,
  getConfig,
  updateConfig,
  setStaffRole,
  setLogChannel,
  nextTicketId,
  openTicket,
  getOpenTicket,
  getTicketByChannel,
  claimTicket,
  closeTicket,
};