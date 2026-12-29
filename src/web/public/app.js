/*
 * Peace✘ 3D Obsidian & Amber Dashboard — Client App
 * Pure zero-dependency ES module for instant load & 60/120fps ProMotion smoothness.
 */

const state = {
  stats: null,
  me: null,
  guilds: [],
  activeGuildId: null,
  overview: null,
  activeTab: 'overview',
  showcaseMode: 'security',
};

const DASHBOARD_TABS = new Set([
  'overview',
  'security',
  'antibot',
  'scamguard',
  'trap',
  'welcome',
  'embed',
]);

let developerInfoOpener = null;

function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function animatedEmoji(symbol) {
  return `<span class="animated-emoji" aria-hidden="true">${symbol}</span>`;
}

function openDeveloperInfo() {
  const modal = document.getElementById('developerModal');
  if (modal.classList.contains('is-open')) return;

  developerInfoOpener = document.activeElement;
  modal.classList.add('is-open');
  modal.setAttribute('aria-hidden', 'false');
  document.body.classList.add('developer-modal-open');
  document.getElementById('developerInfoBtn').setAttribute('aria-expanded', 'true');
  document.addEventListener('keydown', handleDeveloperModalKeydown);
  window.setTimeout(() => {
    if (modal.classList.contains('is-open')) modal.querySelector('.developer-dialog-close').focus();
  }, 0);
}

function closeDeveloperInfo() {
  const modal = document.getElementById('developerModal');
  if (!modal.classList.contains('is-open')) return;

  modal.classList.remove('is-open');
  modal.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('developer-modal-open');
  document.getElementById('developerInfoBtn').setAttribute('aria-expanded', 'false');
  document.removeEventListener('keydown', handleDeveloperModalKeydown);
  if (developerInfoOpener instanceof HTMLElement) developerInfoOpener.focus();
  developerInfoOpener = null;
}

function handleDeveloperModalKeydown(event) {
  if (event.key === 'Escape') {
    event.preventDefault();
    closeDeveloperInfo();
    return;
  }

  if (event.key === 'Tab') {
    event.preventDefault();
    document.querySelector('.developer-dialog-close').focus();
  }
}

function showToast(msg, isError = false) {
  const el = document.getElementById('toastPill');
  el.textContent = msg;
  el.style.borderColor = isError ? 'rgba(255, 69, 58, 0.55)' : 'rgba(255, 110, 45, 0.45)';
  el.classList.add('show');
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

/* ── 3D Perspective Tilt + Specular Highlight Binding ───────────────────── */
function bind3DCards(root = document) {
  const cards = root.querySelectorAll('.card-3d');
  cards.forEach((card) => {
    if (card.dataset.tiltBound) return;
    card.dataset.tiltBound = '1';

    card.addEventListener('pointermove', (e) => {
      if (window.matchMedia('(pointer: coarse)').matches) return;
      const rect = card.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const px = x / rect.width;
      const py = y / rect.height;
      const rx = (0.5 - py) * 7;
      const ry = (px - 0.5) * 9;

      card.style.setProperty('--mx', `${x}px`);
      card.style.setProperty('--my', `${y}px`);
      card.style.transform = `perspective(1100px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateY(-3px)`;
    });

    card.addEventListener('pointerleave', () => {
      card.style.transform = '';
    });
  });
}

function bindHeroInteractions() {
  const scene = document.getElementById('heroOrbit');
  if (!scene || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  scene.addEventListener('pointermove', (event) => {
    if (window.matchMedia('(pointer: coarse)').matches) return;
    const rect = scene.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    scene.style.setProperty('--scene-rotate-x', `${(-y * 9).toFixed(2)}deg`);
    scene.style.setProperty('--scene-rotate-y', `${(x * 11).toFixed(2)}deg`);
  });

  scene.addEventListener('pointerleave', () => {
    scene.style.setProperty('--scene-rotate-x', '0deg');
    scene.style.setProperty('--scene-rotate-y', '0deg');
  });
}

function bindScrollReveals() {
  const targets = document.querySelectorAll('.reveal-on-scroll');
  if (!('IntersectionObserver' in window)) {
    targets.forEach((target) => target.classList.add('is-visible'));
    return;
  }

  const observer = new IntersectionObserver((entries, activeObserver) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-visible');
      activeObserver.unobserve(entry.target);
    });
  }, { threshold: 0.12 });

  targets.forEach((target) => observer.observe(target));
}

/* ── Navigation & Routing ───────────────────────────────────────────────── */
function dashboardUrl(guildId = state.activeGuildId, tab = state.activeTab) {
  if (!guildId) return '/dashboard';
  const params = new URLSearchParams({
    guildId: String(guildId),
    tab: DASHBOARD_TABS.has(tab) ? tab : 'overview',
  });
  return `/dashboard?${params}`;
}

function updateDashboardUrl(guildId = state.activeGuildId, tab = state.activeTab) {
  history.replaceState(history.state, '', dashboardUrl(guildId, tab));
}

function setActiveDashboardTab(tab) {
  document.querySelectorAll('.dash-sidebar .side-btn[data-dash-tab]').forEach((button) => {
    button.classList.toggle('active', button.dataset.dashTab === tab);
  });
}

function navigateTo(route) {
  if (route === '/dashboard') {
    document.getElementById('landingView').classList.add('hidden');
    document.getElementById('dashboardView').classList.remove('hidden');
    history.pushState({}, '', dashboardUrl());
  } else {
    document.getElementById('dashboardView').classList.add('hidden');
    document.getElementById('landingView').classList.remove('hidden');
    history.pushState({}, '', '/');
  }
  updateNavHighlight(route);
}

function updateNavHighlight(route) {
  document.querySelectorAll('#navLinks .nav-link').forEach((btn) => {
    const view = btn.dataset.view;
    if (!view) return;
    btn.classList.toggle('active', (route === '/dashboard' && view === 'dashboard') || (route !== '/dashboard' && view === 'landing'));
  });
}

function openDashboardOrLogin() {
  if (state.me) {
    navigateTo('/dashboard');
    loadMeAndGuilds();
  } else if (state.stats && !state.stats.auth?.oauthConfigured) {
    showOAuthSetupNotice();
  } else {
    window.location.href = '/auth/login';
  }
}

function showOAuthSetupNotice() {
  const redirect = state.stats?.auth?.redirectUri || `${location.origin}/auth/callback`;
  showToast(`Add DISCORD_CLIENT_SECRET to .env (Redirect: ${redirect})`, true);
}

/* ── Showcase Cards (Matches Screenshot 3-Card Layout) ──────────────────── */
const SHOWCASE_DATA = {
  security: [
    {
      kicker: 'ANTI-BOT 3-STRIKE GUARD',
      metric: '0ms',
      unit: '/ instant kick',
      featured: false,
      cta: 'Configure Anti-Bot',
      specs: [
        'Server Owner free-pass addition',
        'Pre-approved Bot ID whitelist',
        'Admin 2 warnings -> 3rd strike kick',
        'Markdown Card DM alerts to Owner',
      ],
    },
    {
      kicker: 'ZERO-TRUST SCAM & TRAP SHIELD',
      metric: '100%',
      unit: '/ cross-server sync',
      featured: true,
      cta: 'Open Security Hub',
      specs: [
        'Pure JS Perceptual dHash + SHA-256',
        'Stops re-uploads & URL changes',
        'Honeypot Trap (/set trap) 1-Day Timeout',
        'Anti-Bot Human Check Revive Button',
      ],
    },
    {
      kicker: 'ANTI-NUKE & RAID LOCKDOWN',
      metric: '24/7',
      unit: '/ active defense',
      featured: false,
      cta: 'Explore Protections',
      specs: [
        'Dangerous role & channel guard',
        'Distributed sliding-window anti-spam',
        'Instant channel flood lockdown',
        'Tamper-evident audit ledger',
      ],
    },
  ],
  automation: [
    {
      kicker: 'COMPONENTS V2 WELCOME',
      metric: 'V2',
      unit: '/ sleek cards',
      featured: false,
      cta: 'Customize Welcome',
      specs: [
        'Zero auto-detect clutter',
        'Account age + dynamic timestamp pill',
        'Live server member census',
        'Custom Welcome DM editor & preview',
      ],
    },
    {
      kicker: 'DISCORD ↔ WEB SINGLE BRAIN',
      metric: 'Live',
      unit: '/ real-time sync',
      featured: true,
      cta: 'Launch Dashboard',
      specs: [
        'Use /commands OR Web Dashboard',
        'Instant in-memory & DB sync',
        'Carl/Sapphire-style Card & Embed builder',
        'Full Audit Log channel mapper',
      ],
    },
    {
      kicker: 'TICKETS, MUSIC & VC',
      metric: 'V2',
      unit: '/ full suite',
      featured: false,
      cta: 'View Modules',
      specs: [
        'Components V2 Ticket Panel & custom categories',
        'Discord dark-theme HTML transcripts',
        'Spotify-style Now Playing card + progress bar',
        '24/7 VC, Welcome/Exit & TempVC controls',
      ],
    },
  ],
};

function switchShowcaseMode(mode) {
  state.showcaseMode = mode;
  document.querySelectorAll('#heroModeSegment button').forEach((b) => {
    b.classList.toggle('active', b.dataset.mode === mode);
  });
  renderShowcaseCards();
}

function renderShowcaseCards() {
  const grid = document.getElementById('showcaseGrid');
  const items = SHOWCASE_DATA[state.showcaseMode] || SHOWCASE_DATA.security;

  grid.innerHTML = items
    .map(
      (c) => `
      <div class="card-3d ${c.featured ? 'featured' : ''}">
        <div>
          <div class="card-kicker">${esc(c.kicker)}</div>
          <div class="card-metric">${esc(c.metric)} <span>${esc(c.unit)}</span></div>
          <ul class="card-specs">
            ${c.specs
              .map(
                (s) => `
                <li>
                  <span class="spec-dot">✦</span>
                  <span>${esc(s)}</span>
                </li>
              `
              )
              .join('')}
          </ul>
        </div>
        <button class="btn-pill ${c.featured ? 'btn-amber' : 'btn-dark'}" style="width: 100%;" onclick="openDashboardOrLogin()">
          ${esc(c.cta)}
        </button>
      </div>
    `
    )
    .join('');

  bind3DCards(grid);
}

/* ── Live Module Simulator ──────────────────────────────────────────────── */
const DEMO_MEMBER_NAMES = [
  'NovaByte',
  'OrbitFox',
  'LunarEcho',
  'PixelComet',
  'NebulaMint',
  'StellarPanda',
  'CosmicRider',
  'BlueQuasar',
];

function randomDemoInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomDemoItem(items) {
  return items[randomDemoInt(0, items.length - 1)];
}

function randomDemoId() {
  let id = String(randomDemoInt(1, 9));
  while (id.length < 18) id += String(randomDemoInt(0, 9));
  return id;
}

function createDemoMember(name = randomDemoItem(DEMO_MEMBER_NAMES)) {
  const accountAgeDays = randomDemoInt(21, 1200);
  const accountAgeMonths = Math.max(1, Math.floor(accountAgeDays / 30));
  const accountAgeLabel = accountAgeMonths >= 12
    ? `${Math.floor(accountAgeMonths / 12)} years ago`
    : `${accountAgeMonths} months ago`;
  const eventDate = new Date(Date.now() - randomDemoInt(1, 60) * 86400000 - randomDemoInt(0, 86399) * 1000);
  const timestamp = new Intl.DateTimeFormat(undefined, {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(eventDate);

  return {
    id: randomDemoId(),
    name,
    username: `${name.toLowerCase()}_${randomDemoInt(100, 9999)}`,
    initials: name.slice(0, 2).toUpperCase(),
    avatarTone: randomDemoInt(1, 4),
    accountAgeDays,
    accountAgeLabel,
    memberCount: randomDemoInt(35, 5000),
    roles: [...new Set([
      randomDemoItem(['Explorer', 'Builder', 'Voyager', 'Verified', 'Artist', 'Community']),
      randomDemoItem(['Helper', 'Night Owl', 'Creator', 'Member', 'Event Crew', 'Gamer']),
    ])],
    timestamp,
  };
}

const welcomeDemoMember = createDemoMember();
const DEMO_MEMBERS = {
  welcome: welcomeDemoMember,
  exit: createDemoMember(randomDemoItem(DEMO_MEMBER_NAMES.filter((name) => name !== welcomeDemoMember.name))),
};

const DEMO_ANTIBOT_EVENT = {
  serverName: randomDemoItem(['Starfall Station', 'Blue Nebula', 'Pixel Orbit', 'Nova Colony']),
  ownerName: randomDemoItem(DEMO_MEMBER_NAMES),
  ownerId: randomDemoId(),
  botName: randomDemoItem(['OrbitGuard', 'NovaShield', 'StellarHelper', 'CometSentinel']),
  botId: randomDemoId(),
};

const SIM_DATA = {
  welcome: {
    title: 'Components V2 Member Joined Card',
    desc: 'Configured via /welcome setup channel or directly on the Web Dashboard. Shows randomized sample identity, account age, member count, and event time.',
    render: () => {
      const member = DEMO_MEMBERS.welcome;
      return `
      <div class="discord-v2-card">
        <div>
          <div class="discord-sample-heading">
            <strong>Member Joined</strong>
            <span class="discord-demo-tag">SAMPLE</span>
          </div>
          <div style="font-size:13.5px; line-height:1.75; color:#d2d4dc;">
            <div><strong>ID:</strong> <span class="discord-code">${esc(member.id)}</span></div>
            <div><strong>Account Age:</strong> ${member.accountAgeDays} days (<span class="discord-code">${esc(member.accountAgeLabel)}</span>)</div>
            <div><strong>Server Members:</strong> ${member.memberCount.toLocaleString()}</div>
            <div style="margin-top:4px;"><span class="discord-pill">@${esc(member.name)}</span> (<span class="discord-code">${esc(member.username)}</span>)</div>
            <div style="margin-top:10px; font-size:12px; color:#8e9099;">${esc(member.username)} · <span class="discord-code">${esc(member.timestamp)}</span></div>
          </div>
        </div>
        <div class="discord-sample-avatar tone-${member.avatarTone}" role="img" aria-label="Sample avatar for ${esc(member.name)}">${esc(member.initials)}</div>
      </div>
      `;
    },
  },
  exit: {
    title: 'Components V2 Member Left Card',
    desc: 'Configured via /exit setup channel or Web Dashboard. Shows randomized sample roles, member count, identity, and leave time.',
    render: () => {
      const member = DEMO_MEMBERS.exit;
      return `
      <div class="discord-v2-card">
        <div>
          <div class="discord-sample-heading">
            <strong>Member Left</strong>
            <span class="discord-demo-tag">SAMPLE</span>
          </div>
          <div style="font-size:13.5px; line-height:1.75; color:#d2d4dc;">
            <div><strong>ID:</strong> <span class="discord-code">${esc(member.id)}</span></div>
            <div><strong>Roles:</strong> ${member.roles.map((role) => `<span class="discord-pill">@${esc(role)}</span>`).join(' ')}</div>
            <div><strong>Server Members:</strong> ${member.memberCount.toLocaleString()}</div>
            <div style="margin-top:4px;"><span class="discord-pill">@${esc(member.name)}</span> (<span class="discord-code">${esc(member.username)}</span>)</div>
            <div style="margin-top:10px; font-size:12px; color:#8e9099;">${esc(member.username)} · <span class="discord-code">${esc(member.timestamp)}</span></div>
          </div>
        </div>
        <div class="discord-sample-avatar tone-${member.avatarTone}" role="img" aria-label="Sample avatar for ${esc(member.name)}">${esc(member.initials)}</div>
      </div>
      `;
    },
  },
  trap: {
    title: 'Scam Honeypot Trap (/set trap)',
    desc: 'Any user or hacked account posting links, text, GIFs, images, or videos in the trap channel gets auto-deleted + 1-Day Timeout + Dual Owner/User DM with a Human-Check Revive Me button.',
    render: () => `
      <div style="border-left: 3px solid #ff453a; padding-left: 14px;">
        <div style="font-size:15px; font-weight:700; color:#fff; margin-bottom:8px;">${animatedEmoji('⚠️')} RESTRICTED SECURITY TRAP — DO NOT MESSAGE HERE</div>
        <p style="font-size:13px; color:#c8cad3; line-height:1.55; margin-bottom:12px;">
          Do <strong>NOT</strong> send any messages, links, images, GIFs, or media here.<br>
          <strong>Automated Penalty:</strong> Instant <strong>1-Day Timeout</strong> + Server Owner alert.
        </p>
        <div style="font-size:12.5px; color:#9fa2ad; margin-bottom:14px;">
          Sent by mistake? Click <strong>Revive Me</strong> below (or in your DM) and solve the quick human verification check.
        </div>
        <button class="btn-pill" style="background:#248046; color:#fff; padding:8px 16px; border-radius:8px; font-size:13px;" onclick="showToast('Human Check Modal opens for trapped users!')">
          ${animatedEmoji('✅')} Revive Me
        </button>
      </div>
    `,
  },
  antibot: {
    title: 'Zero-Trust Anti-Bot 3-Strike Defense',
    desc: 'Server Owner can add any bot freely. Administrators must whitelist Bot IDs first (sending a clean Markdown Card DM to the Owner). Unapproved invites kick the bot immediately & kick the Admin on Strike 3!',
    render: () => `
      <div style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size:12.5px; line-height:1.6; color:#d7d9e0;">
        <div><span class="discord-demo-tag">SAMPLE EVENT</span></div>
        <div>╭─── ${animatedEmoji('🛡️')} <strong>Peace✘ Anti-Bot — Whitelist Notice</strong></div>
        <div>│ ${animatedEmoji('🤖')} <strong>Bot Pre-Approved for Addition</strong></div>
        <div>│ ${animatedEmoji('📌')} <strong>Server:</strong> ${esc(DEMO_ANTIBOT_EVENT.serverName)}</div>
        <div>│ ${animatedEmoji('👤')} <strong>Whitelisted By:</strong> ${esc(DEMO_ANTIBOT_EVENT.ownerName)} (${esc(DEMO_ANTIBOT_EVENT.ownerId)})</div>
        <div>│ ${animatedEmoji('🤖')} <strong>Bot Approved:</strong> ${esc(DEMO_ANTIBOT_EVENT.botName)} (${esc(DEMO_ANTIBOT_EVENT.botId)})</div>
        <div>│ ${animatedEmoji('ℹ️')} <em>3-Strike Policy Active: 2 warnings, 3rd = Admin Kick</em></div>
        <div>╰──────────────────────────────────────────</div>
      </div>
    `,
  },
};

function selectSimTab(key, btn) {
  document.querySelectorAll('#simTabBar button').forEach((b) => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  const item = SIM_DATA[key] || SIM_DATA.welcome;
  document.getElementById('simTitle').textContent = item.title;
  document.getElementById('simDesc').textContent = item.desc;
  document.getElementById('simDiscordOutput').innerHTML = item.render();
}

/* ── API Helpers ────────────────────────────────────────────────────────── */
async function apiFetch(url, opts = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts,
  });
  const text = await res.text();
  let data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`Invalid JSON from ${url} (HTTP ${res.status})`);
    }
  }
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

async function loadStats() {
  try {
    const data = await apiFetch('/api/stats');
    state.stats = data;
    const b = data.bot || {};

    document.getElementById('navBotName').textContent = b.tag || 'Peace✘ ᴾᴿᴼ';
    if (b.avatarUrl) {
      document.getElementById('navBotAvatar').innerHTML = `<img src="${esc(b.avatarUrl)}" alt="PeaceX" />`;
      const iconEl = document.querySelector('link[rel*="icon"]');
      if (iconEl) iconEl.href = b.avatarUrl;
    }
    document.getElementById('statGuilds').textContent = Number(b.guildCount || 0).toLocaleString();
    document.getElementById('statUsers').textContent = Number(b.userCount || 0).toLocaleString();
    document.getElementById('statCommands').textContent = String(b.commandCount || 99);
    document.getElementById('statPing').textContent = String(b.ping ?? '--');

    if (b.supportUrl) {
      document.getElementById('navSupportLink').href = b.supportUrl;
      document.getElementById('footerSupportLink').href = b.supportUrl;
    }
    if (b.inviteUrl) {
      document.getElementById('simInviteBtn').href = b.inviteUrl;
      document.getElementById('footerInviteLink').href = b.inviteUrl;
    }

    if (!data.auth?.oauthConfigured) {
      document.getElementById('simOpenDashBtn').onclick = (e) => {
        e.preventDefault();
        showOAuthSetupNotice();
      };
    }

    selectSimTab('welcome', document.querySelector('#simTabBar button.active'));
  } catch (err) {
    console.warn('Stats load failed:', err.message);
  }
}

async function loadMeAndGuilds() {
  try {
    const data = await apiFetch('/api/me');
    state.me = data.user;
    state.guilds = data.guilds || [];

    const slot = document.getElementById('navAuthSlot');
    const avatar = data.user.avatarUrl
      ? `<img src="${esc(data.user.avatarUrl)}" style="width:22px;height:22px;border-radius:50%;object-fit:cover;" />`
      : '';
    slot.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;">
        <button class="btn-pill btn-dark" style="padding:7px 13px;" onclick="navigateTo('/dashboard')">
          ${avatar}<span>${esc(data.user.globalName || data.user.username)}</span>
        </button>
        <button class="btn-pill btn-danger" style="padding:7px 12px;" onclick="logoutUser()">Logout</button>
      </div>
    `;

    renderServerPicker();
    return true;
  } catch {
    state.me = null;
    state.guilds = [];
    const slot = document.getElementById('navAuthSlot');
    if (state.stats && !state.stats.auth?.oauthConfigured) {
      slot.innerHTML = `<button class="btn-pill btn-white" onclick="showOAuthSetupNotice()">Setup OAuth2 Login</button>`;
    } else {
      slot.innerHTML = `<a class="btn-pill btn-white" href="/auth/login">Login with Discord</a>`;
    }
    return false;
  }
}

async function refreshServers(button) {
  if (button.disabled) return;

  button.disabled = true;
  button.classList.add('is-loading');
  button.setAttribute('aria-busy', 'true');
  try {
    if (await loadMeAndGuilds()) showToast('Server list refreshed');
    else showToast('Could not refresh servers. Please sign in again.', true);
  } finally {
    button.disabled = false;
    button.classList.remove('is-loading');
    button.removeAttribute('aria-busy');
  }
}

async function logoutUser() {
  await apiFetch('/auth/logout', { method: 'POST' }).catch(() => {});
  state.me = null;
  state.activeGuildId = null;
  state.activeTab = 'overview';
  await loadMeAndGuilds();
  navigateTo('/');
  showToast('Logged out cleanly');
}

function renderServerPicker() {
  const grid = document.getElementById('serverGrid');
  if (!state.guilds.length) {
    grid.innerHTML = `<div class="card-3d"><p style="color:var(--text-muted);">No manageable servers found where you are Server Owner or Administrator.</p></div>`;
    return;
  }

  grid.innerHTML = state.guilds
    .map((g) => {
      const iconHtml = g.iconUrl
        ? `<img src="${esc(g.iconUrl)}" alt="${esc(g.name)}" />`
        : esc((g.name || 'S').slice(0, 2).toUpperCase());
      const badge = g.owner ? 'Server Owner' : g.botOwnerAccess ? 'Bot Owner' : 'Administrator';
      const actionBtn = g.botInGuild
        ? `<button class="btn-pill btn-amber" style="width:100%;" onclick="openGuildDashboard('${esc(g.id)}')">Manage Server</button>`
        : `<a class="btn-pill btn-dark" style="width:100%;" href="${esc(g.inviteUrl || '#')}" target="_blank" rel="noopener">+ Invite Peace✘</a>`;

      return `
        <div class="server-card">
          <div style="display:flex;align-items:center;gap:12px;">
            <div class="guild-avatar" style="width:46px;height:46px;border-radius:14px;">${iconHtml}</div>
            <div style="min-width:0;">
              <div style="font-weight:700;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(g.name)}</div>
              <div style="font-size:12px;color:var(--text-muted);">${esc(badge)}${g.memberCount ? ` · ${Number(g.memberCount).toLocaleString()} members` : ''}</div>
            </div>
          </div>
          ${actionBtn}
        </div>
      `;
    })
    .join('');
}

async function openGuildDashboard(guildId, tab = 'overview') {
  const guild = state.guilds.find((item) => String(item.id) === String(guildId));
  if (!guild) {
    showToast('This server is no longer available to manage.', true);
    return;
  }

  state.activeGuildId = guild.id;
  state.activeTab = DASHBOARD_TABS.has(tab) ? tab : 'overview';
  setActiveDashboardTab(state.activeTab);
  updateDashboardUrl();
  document.getElementById('serverPickerView').classList.add('hidden');
  document.getElementById('guildPanelView').classList.remove('hidden');
  await refreshActiveGuild();
}

function backToServers() {
  state.activeGuildId = null;
  state.overview = null;
  state.activeTab = 'overview';
  updateDashboardUrl();
  document.getElementById('guildPanelView').classList.add('hidden');
  document.getElementById('serverPickerView').classList.remove('hidden');
}

async function refreshActiveGuild() {
  if (!state.activeGuildId) return;
  try {
    const ov = await apiFetch(`/api/guilds/${state.activeGuildId}/overview`);
    state.overview = ov;

    document.getElementById('activeGuildName').textContent = ov.guild.name;
    document.getElementById('activeGuildMeta').textContent = `${Number(ov.guild.memberCount).toLocaleString()} members · ${ov.guild.vcActive} in VC`;
    const iconEl = document.getElementById('activeGuildIcon');
    iconEl.innerHTML = ov.guild.iconUrl ? `<img src="${esc(ov.guild.iconUrl)}" alt="Icon" />` : esc(ov.guild.name.slice(0, 2).toUpperCase());

    renderDashTab();
  } catch (err) {
    showToast(err.message, true);
  }
}

function switchDashTab(tab, btn) {
  state.activeTab = DASHBOARD_TABS.has(tab) ? tab : 'overview';
  setActiveDashboardTab(state.activeTab);
  updateDashboardUrl();
  renderDashTab();
}

function channelOptionsHtml(selectedId, placeholder = 'Disabled / Select channel...') {
  const chans = state.overview?.channels || [];
  return (
    `<option value="">${esc(placeholder)}</option>` +
    chans.map((c) => `<option value="${esc(c.id)}" ${c.id === selectedId ? 'selected' : ''}>#${esc(c.name)}</option>`).join('')
  );
}

/* ── Dashboard Tab Renderers ────────────────────────────────────────────── */
function renderDashTab() {
  const container = document.getElementById('dashTabContent');
  const ov = state.overview;
  if (!ov) {
    container.innerHTML = '<p style="color:var(--text-muted);">Loading server configuration...</p>';
    return;
  }

  const { settings, guild, whitelistedBots, blockedImages } = ov;
  const sec = settings.security || {};
  const trapCfg = settings.trap || {};
  const wel = settings.welcome || {};
  const exitCfg = settings.farewell || {};
  const logs = settings.logs || {};

  if (state.activeTab === 'overview') {
    container.innerHTML = `
      <div class="section-head">
        <div>
          <h2>${esc(guild.name)} — Live Overview</h2>
          <p style="font-size:13px;color:var(--text-muted);margin-top:4px;">Real-time sync with Discord slash commands.</p>
        </div>
        <button class="btn-pill btn-dark" onclick="refreshActiveGuild()">↻ Sync Now</button>
      </div>

      <div class="stat-grid-4">
        <div class="stat-box"><label>Security Score</label><strong style="color:${guild.securityScore >= 70 ? 'var(--green)' : 'var(--amber-bright)'}">${guild.securityScore}%</strong></div>
        <div class="stat-box"><label>Server Members</label><strong>${Number(guild.memberCount).toLocaleString()}</strong></div>
        <div class="stat-box"><label>Scams Intercepted</label><strong>${guild.totalScamHits}</strong></div>
        <div class="stat-box"><label>Whitelisted Bots</label><strong>${whitelistedBots.length}</strong></div>
      </div>

      ${iosToggleRow('Master Security Shield', 'Enables all zero-trust scanning, scam image detection, and auto-mod.', 'ovMasterSec', Boolean(sec.enabled), `saveSecurityToggle({ enabled: this.checked })`)}
      ${iosToggleRow('Scam Image & Link Guard', 'Blocks verified scam templates globally using perceptual dHash + SHA-256.', 'ovScam', sec.antiLink?.blockScam !== false, `saveSecurityToggle({ antiLink: { blockScam: this.checked } })`)}
      ${iosToggleRow('Zero-Trust Anti-Bot', 'Requires Admins to whitelist Bot IDs before adding bots (3-strike enforcement).', 'ovAntiBot', sec.antiBot?.enabled !== false, `saveSecurityToggle({ antiBot: { enabled: this.checked } })`)}
      ${iosToggleRow('Honeypot Trap Status', trapCfg.channelId ? `Active in #${esc((ov.channels.find((c) => c.id === trapCfg.channelId) || {}).name || trapCfg.channelId)}` : 'Not armed yet — configure in Honeypot Trap tab', 'ovTrap', Boolean(trapCfg.enabled && trapCfg.channelId), `if(!this.checked) disableTrapFromOverview(); else switchDashTab('trap');`)}
    `;
    return;
  }

  if (state.activeTab === 'security') {
    container.innerHTML = `
      <div class="section-head">
        <div><h2>Zero-Trust Security Shields</h2><p style="font-size:13px;color:var(--text-muted);margin-top:4px;">Changes apply immediately to all Discord channels.</p></div>
      </div>

      ${iosToggleRow('Master Security Engine', 'Master switch required for message scanning & auto-moderation.', 'secMaster', Boolean(sec.enabled), `saveSecurityToggle({ enabled: this.checked })`)}
      ${iosToggleRow('Anti-Link Protection', 'Blocks unapproved invite & external URLs (allow-listed domains exempt).', 'secLink', Boolean(sec.antiLink?.enabled), `saveSecurityToggle({ antiLink: { enabled: this.checked } })`)}
      ${iosToggleRow('Anti-Spam Sliding Window', `Triggers at ${sec.antiSpam?.maxMessages || 5} messages per ${(sec.antiSpam?.intervalMs || 5000) / 1000}s.`, 'secSpam', Boolean(sec.antiSpam?.enabled), `saveSecurityToggle({ antiSpam: { enabled: this.checked } })`)}
      ${iosToggleRow('Anti-Nuke Defense', 'Auto-reverts mass bans, kicks, channel deletions, and rogue role grants.', 'secNuke', Boolean(sec.antiNuke?.enabled), `saveSecurityToggle({ antiNuke: { enabled: this.checked } })`)}
      ${iosToggleRow('Anti-Raid Lockdown', `Locks text channels if ${sec.antiRaid?.maxJoins || 8}+ accounts flood within ${(sec.antiRaid?.windowMs || 10000) / 1000}s.`, 'secRaid', Boolean(sec.antiRaid?.enabled), `saveSecurityToggle({ antiRaid: { enabled: this.checked } })`)}

      <div class="form-grid" style="margin-top:18px;">
        <div class="field-group">
          <label>Auto-Mod Action</label>
          <select class="glass-select" id="secActionSel">
            <option value="warn" ${sec.action === 'warn' ? 'selected' : ''}>Warn (Auto-timeout at threshold)</option>
            <option value="timeout" ${sec.action === 'timeout' ? 'selected' : ''}>Immediate Timeout</option>
            <option value="kick" ${sec.action === 'kick' ? 'selected' : ''}>Immediate Kick</option>
          </select>
        </div>
        <div class="field-group">
          <label>Warn Threshold Before Timeout</label>
          <input class="glass-input" type="number" min="1" max="10" id="secWarnThresh" value="${sec.warnThreshold ?? 3}" />
        </div>
        <div class="field-group">
          <label>Anti-Spam Max Messages (2-20)</label>
          <input class="glass-input" type="number" min="2" max="20" id="secSpamMax" value="${sec.antiSpam?.maxMessages || 5}" />
        </div>
        <div class="field-group">
          <label>Anti-Spam Interval (Seconds)</label>
          <input class="glass-input" type="number" min="1" max="30" id="secSpamSec" value="${Math.round((sec.antiSpam?.intervalMs || 5000) / 1000)}" />
        </div>
      </div>

      <button class="btn-pill btn-amber" onclick="saveSecurityAdvanced()">Save Security Policy</button>
    `;
    return;
  }

  if (state.activeTab === 'antibot') {
    const strikes = sec.antiBot?.strikes || {};
    const strikeEntries = Object.entries(strikes);
    container.innerHTML = `
      <div class="section-head">
        <div><h2>Anti-Bot Whitelist &amp; 3-Strike Rule</h2><p style="font-size:13px;color:var(--text-muted);margin-top:4px;">Server Owner adds freely; Admins must whitelist Bot IDs first.</p></div>
        <button class="btn-pill btn-dark" onclick="resetAntiBotStrikes()">🔄 Reset All Strikes</button>
      </div>

      ${iosToggleRow('Zero-Trust Anti-Bot', 'Instantly kicks unauthorized bots & tracks Admin strikes (3rd strike = kick).', 'abEnabled', sec.antiBot?.enabled !== false, `saveSecurityToggle({ antiBot: { enabled: this.checked } })`)}

      <div class="form-grid" style="margin-top:16px;">
        <div class="field-group">
          <label>Bot / Application ID (17-20 digits)</label>
          <input class="glass-input" id="abBotId" placeholder="e.g. 111111111111111111" />
        </div>
        <div class="field-group">
          <label>Reason / Purpose (Optional)</label>
          <input class="glass-input" id="abReason" placeholder="e.g. Music bot for VC" />
        </div>
      </div>
      <button class="btn-pill btn-amber" onclick="whitelistBotAction()">➕ Whitelist Bot &amp; Notify Owner</button>

      <h3 style="margin-top:24px;font-size:15px;">Approved Whitelisted Bots (${whitelistedBots.length})</h3>
      <div class="item-list">
        ${whitelistedBots.length
          ? whitelistedBots
              .map(
                (b) => `
              <div class="item-row">
                <div>
                  <strong>${esc(b.name || 'Bot')}</strong> <span class="discord-code">${esc(b.id)}</span>
                  <div style="font-size:12px;color:var(--text-muted);">Added by ${esc(b.addedByName || b.addedBy || 'Admin')}${b.reason ? ` · ${esc(b.reason)}` : ''}</div>
                </div>
                <button class="btn-pill btn-danger" style="padding:6px 12px;font-size:12px;" onclick="removeWhitelistedBot('${esc(b.id)}')">Remove</button>
              </div>
            `
              )
              .join('')
          : `<p style="font-size:13px;color:var(--text-muted);">No bots currently whitelisted.</p>`}
      </div>

      <h3 style="margin-top:22px;font-size:15px;">Administrator Violation Strikes (${strikeEntries.length})</h3>
      <div class="item-list">
        ${strikeEntries.length
          ? strikeEntries
              .map(
                ([uid, info]) => `
              <div class="item-row">
                <div><span class="discord-code">${esc(uid)}</span> — <strong>Strike ${info.count || 0}/3</strong></div>
                <button class="btn-pill btn-dark" style="padding:5px 11px;font-size:12px;" onclick="resetAntiBotStrikes('${esc(uid)}')">Clear</button>
              </div>
            `
              )
              .join('')
          : `<p style="font-size:13px;color:var(--text-muted);">Clean record — zero admin strikes.</p>`}
      </div>
    `;
    return;
  }

  if (state.activeTab === 'scamguard') {
    container.innerHTML = `
      <div class="section-head">
        <div><h2>Global Scam Image Guard</h2><p style="font-size:13px;color:var(--text-muted);margin-top:4px;">Templates added here sync globally across every server Peace✘ protects.</p></div>
      </div>

      <div class="form-grid">
        <div class="field-group">
          <label>Upload Scam Image (PNG / JPG / WEBP)</label>
          <input class="glass-input" type="file" id="sgFile" accept="image/*" />
        </div>
        <div class="field-group">
          <label>Or Paste Direct Image URL</label>
          <input class="glass-input" id="sgUrl" placeholder="https://cdn.discordapp.com/.../scam.png" />
        </div>
      </div>
      <div class="field-group" style="margin-bottom:14px;">
        <label>Scam Reason / Tag</label>
        <input class="glass-input" id="sgLabel" placeholder="e.g. MrBeast Fake Crypto Giveaway" />
      </div>
      <button class="btn-pill btn-amber" onclick="addScamTemplateAction()">${animatedEmoji('🚫')} Block Scam Template Globally</button>

      <h3 style="margin-top:24px;font-size:15px;">Active Blocked Templates (${blockedImages.length})</h3>
      <div class="item-list">
        ${blockedImages.length
          ? blockedImages
              .map(
                (img) => `
              <div class="item-row">
                <div>
                  <strong>#${esc(img.id)} · ${esc(img.label || 'Verified Scam Template')}</strong>
                  <div style="font-size:12px;color:var(--text-muted);">SHA: <span class="discord-code">${esc(String(img.sha256 || '').slice(0, 12))}</span> · dHash: <span class="discord-code">${esc(img.dhash || '')}</span> · <strong>${img.hits || 0} hits</strong></div>
                </div>
                <button class="btn-pill btn-danger" style="padding:6px 12px;font-size:12px;" onclick="deleteScamTemplate('${esc(img.id)}')">Unblock</button>
              </div>
            `
              )
              .join('')
          : `<p style="font-size:13px;color:var(--text-muted);">No scam templates blocked yet.</p>`}
      </div>
    `;
    return;
  }

  if (state.activeTab === 'trap') {
    const trapped = Object.entries(trapCfg.trappedUsers || {});
    container.innerHTML = `
      <div class="section-head">
        <div><h2>Scam Honeypot Trap (/set trap)</h2><p style="font-size:13px;color:var(--text-muted);margin-top:4px;">Any user posting text, links, images, GIFs, or video here receives an instant 1-Day Timeout.</p></div>
      </div>

      <div class="form-grid">
        <div class="field-group">
          <label>Select Honeypot Trap Channel</label>
          <select class="glass-select" id="trapChannelSel">${channelOptionsHtml(trapCfg.channelId, 'Select text channel...')}</select>
        </div>
        <div class="field-group" style="justify-content:flex-end;">
          <div style="display:flex;gap:10px;">
            <button class="btn-pill btn-amber" onclick="armTrapAction()">${animatedEmoji('🕸️')} Arm Trap &amp; Post Warning</button>
            <button class="btn-pill btn-danger" onclick="disableTrapFromOverview()">Disable Trap</button>
          </div>
        </div>
      </div>

      <h3 style="margin-top:22px;font-size:15px;">Currently Trapped Users (${trapped.length})</h3>
      <div class="item-list">
        ${trapped.length
          ? trapped
              .map(
                ([uid, rec]) => `
              <div class="item-row">
                <div>
                  <span class="discord-code">${esc(uid)}</span>
                  <div style="font-size:12px;color:var(--text-muted);">${esc(rec.summary || 'Triggered honeypot')}</div>
                </div>
                <button class="btn-pill btn-amber" style="padding:6px 14px;font-size:12px;" onclick="reviveTrappedUser('${esc(uid)}')">${animatedEmoji('✅')} Revive User</button>
              </div>
            `
              )
              .join('')
          : `<p style="font-size:13px;color:var(--text-muted);">No active trapped users.</p>`}
      </div>
    `;
    return;
  }

  if (state.activeTab === 'welcome') {
    container.innerHTML = `
      <div class="section-head">
        <div><h2>Welcome &amp; Exit Cards (Components V2)</h2><p style="font-size:13px;color:var(--text-muted);margin-top:4px;">Sends ONLY in configured channels — auto-detect is disabled.</p></div>
      </div>

      <div class="form-grid">
        <div class="field-group">
          <label>Welcome Channel (/welcome setup)</label>
          <select class="glass-select" id="welChannelSel">${channelOptionsHtml(wel.channelId)}</select>
        </div>
        <div class="field-group">
          <label>Exit Channel (/exit setup)</label>
          <select class="glass-select" id="exitChannelSel">${channelOptionsHtml(exitCfg.channelId)}</select>
        </div>
      </div>

      ${iosToggleRow('Enable Welcome Cards', 'Posts sleek Member Joined card when someone joins.', 'welOn', wel.enabled !== false, '')}
      ${iosToggleRow('Enable Exit Cards', 'Posts sleek Member Left card with user roles when someone leaves.', 'exitOn', exitCfg.enabled !== false, '')}
      ${iosToggleRow('Enable Welcome DM', 'Sends aesthetic Welcome DM with deep clickable links.', 'welDmOn', wel.dmEnabled !== false, '')}

      <div class="field-group" style="margin:14px 0;">
        <label>Custom Welcome DM Text (Optional — supports {user}, {server}, {memberCount}, {rules}, {chat}, {support})</label>
        <textarea class="glass-textarea" rows="3" id="welDmText" placeholder="Leave blank to use Peace✘ default aesthetic DM...">${esc(wel.customDmText || '')}</textarea>
      </div>

      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        <button class="btn-pill btn-amber" onclick="saveWelcomeExitAction()">Save Welcome &amp; Exit</button>
        <button class="btn-pill btn-dark" onclick="sendTestCard('welcome')">${animatedEmoji('📨')} Test Welcome Card</button>
        <button class="btn-pill btn-dark" onclick="sendTestCard('exit')">${animatedEmoji('📨')} Test Exit Card</button>
      </div>
    `;
    return;
  }

  if (state.activeTab === 'embed') {
    container.innerHTML = `
      <div class="section-head">
        <div><h2>Audit Logs &amp; Custom Card Builder</h2><p style="font-size:13px;color:var(--text-muted);margin-top:4px;">Configure logging channels or broadcast custom styled cards directly to Discord.</p></div>
      </div>

      <div class="form-grid">
        <div class="field-group"><label>Security Logs</label><select class="glass-select" id="logSecurity">${channelOptionsHtml(logs.security, 'Auto-detect / Disabled')}</select></div>
        <div class="field-group"><label>Moderation Logs</label><select class="glass-select" id="logMod">${channelOptionsHtml(logs.moderation, 'Auto-detect / Disabled')}</select></div>
        <div class="field-group"><label>Entry Logs</label><select class="glass-select" id="logEntry">${channelOptionsHtml(logs.entry, 'Auto-detect / Disabled')}</select></div>
        <div class="field-group"><label>Exit Logs</label><select class="glass-select" id="logExit">${channelOptionsHtml(logs.exit, 'Auto-detect / Disabled')}</select></div>
      </div>
      <button class="btn-pill btn-dark" style="margin-bottom:26px;" onclick="saveLogsAction()">Save Log Channels</button>

      <h3 style="font-size:16px;margin-bottom:12px;">${animatedEmoji('🎨')} Send Custom Announcement Card</h3>
      <div class="form-grid">
        <div class="field-group"><label>Target Channel</label><select class="glass-select" id="embChannel">${channelOptionsHtml('', 'Select channel...')}</select></div>
        <div class="field-group"><label>Accent Color</label><input class="glass-input" type="color" id="embColor" value="#ff5a1f" style="height:42px;padding:4px;" /></div>
      </div>
      <div class="field-group" style="margin-bottom:10px;"><label>Card Title</label><input class="glass-input" id="embTitle" placeholder="Announcement / Rules Update" /></div>
      <div class="field-group" style="margin-bottom:10px;"><label>Description</label><textarea class="glass-textarea" rows="4" id="embDesc" placeholder="Write your formatted Discord message here..."></textarea></div>
      <div class="form-grid">
        <div class="field-group"><label>Footer (Optional)</label><input class="glass-input" id="embFooter" placeholder="Peace✘ Official" /></div>
        <div class="field-group"><label>Banner Image URL (Optional)</label><input class="glass-input" id="embImg" placeholder="https://..." /></div>
      </div>
      <button class="btn-pill btn-amber" onclick="sendCustomEmbedAction()">${animatedEmoji('🚀')} Send Card to Discord</button>
    `;
  }
}

function iosToggleRow(title, desc, id, checked, onchangeAttr) {
  return `
    <div class="setting-row">
      <div><h4>${esc(title)}</h4><p>${esc(desc)}</p></div>
      <label class="ios-switch">
        <input type="checkbox" id="${esc(id)}" ${checked ? 'checked' : ''} ${onchangeAttr ? `onchange="${onchangeAttr}"` : ''} />
        <span class="ios-slider"></span>
      </label>
    </div>
  `;
}

/* ── Dashboard Mutations (Live Sync with Discord) ───────────────────────── */
async function saveSecurityToggle(payload) {
  try {
    await apiFetch(`/api/guilds/${state.activeGuildId}/security`, { method: 'POST', body: JSON.stringify(payload) });
    showToast('Security synced with Discord!');
    await refreshActiveGuild();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function saveSecurityAdvanced() {
  try {
    await apiFetch(`/api/guilds/${state.activeGuildId}/security`, {
      method: 'POST',
      body: JSON.stringify({
        action: document.getElementById('secActionSel').value,
        warnThreshold: Number(document.getElementById('secWarnThresh').value),
        antiSpam: {
          maxMessages: Number(document.getElementById('secSpamMax').value),
          intervalMs: Number(document.getElementById('secSpamSec').value) * 1000,
        },
      }),
    });
    showToast('Security policy saved!');
    await refreshActiveGuild();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function whitelistBotAction() {
  try {
    const botId = document.getElementById('abBotId').value.trim();
    const reason = document.getElementById('abReason').value.trim();
    await apiFetch(`/api/guilds/${state.activeGuildId}/antibot/whitelist`, {
      method: 'POST',
      body: JSON.stringify({ botId, reason }),
    });
    showToast('Bot whitelisted & Owner notified!');
    await refreshActiveGuild();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function removeWhitelistedBot(botId) {
  try {
    await apiFetch(`/api/guilds/${state.activeGuildId}/antibot/whitelist/${botId}`, { method: 'DELETE' });
    showToast('Bot removed from whitelist');
    await refreshActiveGuild();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function resetAntiBotStrikes(adminId = null) {
  try {
    await apiFetch(`/api/guilds/${state.activeGuildId}/antibot/reset-strikes`, {
      method: 'POST',
      body: JSON.stringify({ adminId }),
    });
    showToast('Strikes cleared!');
    await refreshActiveGuild();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function addScamTemplateAction() {
  try {
    const fileInput = document.getElementById('sgFile');
    const url = document.getElementById('sgUrl').value.trim();
    const label = document.getElementById('sgLabel').value.trim();
    let imageBase64 = null;

    if (fileInput.files && fileInput.files[0]) {
      imageBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(fileInput.files[0]);
      });
    }

    await apiFetch(`/api/guilds/${state.activeGuildId}/scamguard`, {
      method: 'POST',
      body: JSON.stringify({ imageBase64, url: imageBase64 ? null : url, label }),
    });
    showToast('Scam template blocked globally across all servers!');
    await refreshActiveGuild();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function deleteScamTemplate(id) {
  try {
    await apiFetch(`/api/guilds/${state.activeGuildId}/scamguard/${id}`, { method: 'DELETE' });
    showToast('Template removed');
    await refreshActiveGuild();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function armTrapAction() {
  try {
    const channelId = document.getElementById('trapChannelSel').value;
    await apiFetch(`/api/guilds/${state.activeGuildId}/trap`, {
      method: 'POST',
      body: JSON.stringify({ channelId, enabled: true }),
    });
    showToast('Trap armed & Warning card posted in channel!');
    await refreshActiveGuild();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function disableTrapFromOverview() {
  try {
    await apiFetch(`/api/guilds/${state.activeGuildId}/trap`, {
      method: 'POST',
      body: JSON.stringify({ enabled: false }),
    });
    showToast('Security trap disabled');
    await refreshActiveGuild();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function reviveTrappedUser(userId) {
  try {
    await apiFetch(`/api/guilds/${state.activeGuildId}/trap/revive/${userId}`, { method: 'POST', body: '{}' });
    showToast('User timeout removed & revived!');
    await refreshActiveGuild();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function saveWelcomeExitAction() {
  try {
    await apiFetch(`/api/guilds/${state.activeGuildId}/welcome`, {
      method: 'POST',
      body: JSON.stringify({
        channelId: document.getElementById('welChannelSel').value || null,
        enabled: document.getElementById('welOn').checked,
        dmEnabled: document.getElementById('welDmOn').checked,
        customDmText: document.getElementById('welDmText').value.trim() || null,
      }),
    });
    await apiFetch(`/api/guilds/${state.activeGuildId}/exit`, {
      method: 'POST',
      body: JSON.stringify({
        channelId: document.getElementById('exitChannelSel').value || null,
        enabled: document.getElementById('exitOn').checked,
      }),
    });
    showToast('Welcome & Exit cards synced!');
    await refreshActiveGuild();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function sendTestCard(type) {
  try {
    await apiFetch(`/api/guilds/${state.activeGuildId}/${type}/test`, { method: 'POST', body: '{}' });
    showToast(`Test ${type} card sent to Discord!`);
  } catch (err) {
    showToast(err.message, true);
  }
}

async function saveLogsAction() {
  try {
    await apiFetch(`/api/guilds/${state.activeGuildId}/logs`, {
      method: 'POST',
      body: JSON.stringify({
        security: document.getElementById('logSecurity').value || null,
        moderation: document.getElementById('logMod').value || null,
        entry: document.getElementById('logEntry').value || null,
        exit: document.getElementById('logExit').value || null,
      }),
    });
    showToast('Log channels saved!');
  } catch (err) {
    showToast(err.message, true);
  }
}

async function sendCustomEmbedAction() {
  try {
    await apiFetch(`/api/guilds/${state.activeGuildId}/embed-send`, {
      method: 'POST',
      body: JSON.stringify({
        channelId: document.getElementById('embChannel').value,
        color: document.getElementById('embColor').value,
        title: document.getElementById('embTitle').value,
        description: document.getElementById('embDesc').value,
        footer: document.getElementById('embFooter').value,
        imageUrl: document.getElementById('embImg').value,
      }),
    });
    showToast('Card delivered to Discord channel!');
  } catch (err) {
    showToast(err.message, true);
  }
}

/* ── Boot ───────────────────────────────────────────────────────────────── */
(async function init() {
  renderShowcaseCards();
  bindHeroInteractions();
  bindScrollReveals();
  document.getElementById('copyrightYear').textContent = String(new Date().getFullYear());
  await loadStats();
  const loggedIn = await loadMeAndGuilds();

  const params = new URLSearchParams(location.search);
  const authErr = params.get('auth_error');
  if (authErr) {
    if (authErr === 'missing_secret') showOAuthSetupNotice();
    else showToast(`Discord login failed (${authErr})`, true);
  }

  if (location.pathname.startsWith('/dashboard') && loggedIn) {
    document.getElementById('landingView').classList.add('hidden');
    document.getElementById('dashboardView').classList.remove('hidden');
    updateNavHighlight('/dashboard');

    const requestedGuildId = params.get('guildId');
    const requestedGuild = state.guilds.find((guild) => String(guild.id) === requestedGuildId);
    if (requestedGuild) {
      await openGuildDashboard(requestedGuild.id, params.get('tab'));
    } else {
      updateDashboardUrl(null);
      if (requestedGuildId) showToast('Your saved server is unavailable. Select a server to continue.', true);
    }
  } else {
    updateNavHighlight('/');
  }
})();
