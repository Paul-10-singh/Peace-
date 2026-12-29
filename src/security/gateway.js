/*
 * Peace✘ - Discord Bot
 * Developed by Smith.Code
 *
 * SECURITY — GATEWAY (event integration layer).
 *
 * Existing event handlers (antiNuke.js, guildMemberAdd.js, messageCreate.js,
 * profanity.js, roleUpdate.js) migrate to these facades instead of hand-rolled
 * logic. Every path flows through engine.dispatch → ledger append → playbook
 * escalation — the ten-layer platform in one call.
 *
 *    onAuditEvent  — audit-log destructive surface (nuke/massban)
 *    onRoleGrant   — dangerous role-permission grants
 *    onMessage     — content analysis (Layer 3) + spam (Layer 5)
 *    onBotAdd      — unauthorized bot additions
 *    onMemberJoin  — fingerprinting + raid score (Layer 5)
 */
const { get } = require('../utils/settings');
const { errorEmbed } = require('../utils/decorations');
const { sendLog } = require('../utils/logging');
const { PermissionsBitField } = require('discord.js');

async function security(client) {
  if (!client.security?.engine) {
    // bootstrap not run (test / degraded boot): construct a minimal no-op
    const { createEngine } = require('./engine');
    client.security = { engine: createEngine({ db: null }) };
    const { bootstrap } = require('./bootstrap');
    bootstrap(client);
  }
  return client.security;
}

function enabled(client, guildId) {
  return get(guildId, 'security')?.enabled !== false && (client.security?.enabled ?? true);
}

// ── audit-surface (nuke / mass-ban) ───────────────────────────────────────
/**
 * Evaluate one destructive action. If the actor is authorized (superuser or
 * capability grant) the action is merely recorded. Otherwise a playbook is
 * opened (instant punishment + lockdown + incident channel).
 */
async function onAuditEvent(client, { guild, capability, label, actor, entityId, metadata = {} }) {
  if (!guild || !enabled(client, guild.id)) return { escalated: false };

  const sec = get(guild.id, 'security');
  if (sec?.antiNuke?.enabled === false) {
    return { escalated: false, reason: 'antinuke-disabled' };
  }
  const { isModuleEnabled } = require('./antiNukeConfig');
  if (sec?.antiNuke && !isModuleEnabled(guild.id, capability)) {
    return { escalated: false, reason: 'module-disabled' };
  }

  const decision = await client.security.engine.dispatch(capability, {
    client, guild, actor, target: entityId, label, metadata,
  });
  if (decision.ok) return { escalated: false, decision };

  const hang = client.security.playbooks;
  const incident = hang.createIncident({
    guildId: guild.id, type: 'nuke', actor, event: label,
    params: { capability, label, entityId },
  });
  let finalIncident = incident;
  try {
    finalIncident = await hang.run(client, incident, { actor, event: label, guild });
  } catch (err) {
    // playbook can't complete in degraded/tests — still report + leave resumable
    try { client.security.logger?.warn?.({ err: err.message, incident: incident.id }, 'playbook.run:failed'); } catch { /* ignore */ }
  }
  client.security.metrics.registry.threats(1, { action: capability, playbook: 'nuke' });
  await client.security.metrics.checkAlerts({});

  const embed = errorEmbed({
    title: '🚨 ANTI-NUKE',
    description:
      `**${actor?.tag || actor?.id || '?'}** performed an unauthorized action: **${label}**.\n` +
      `Incident **\`${incident.id}\`** — rollback via \`/incident rollback ${incident.id}\`.`,
  });
  await sendLog(client, guild.id, 'security', { embeds: [embed] });
  return { escalated: true, incident: finalIncident, decision };
}

/** Dangerous role-permission grant is a nuke-surface role.grant capability. */
async function onRoleGrant(client, guild, role, beforePerms) {
  const cfg = get(guild.id, 'security');
  if (!cfg.antiNuke?.enabled || !enabled(client, guild.id)) return;
  const { getActor } = require('./auditResolver');
  const actor = await getActor(guild, 'RoleUpdate');
  if (!actor) return;
  return onAuditEvent(client, {
    guild, capability: 'role.grant', label: 'dangerous permissions granted',
    actor, entityId: role.id, metadata: { roleId: role.id },
  });
}

/** Unauthorized bot addition. */
async function onBotAdd(client, member) {
  const { handleBotJoin } = require('./antiBot');
  const res = await handleBotJoin(client, member);
  if (res.action === 'blocked') {
    await onAuditEvent(client, {
      guild: member.guild, capability: 'bot.add', label: 'unauthorized bot addition',
      actor: res.inviter, entityId: member.id,
    });
    return { escalated: true, ...res };
  }
  return { escalated: false, ...res };
}

// ── message surface (Layer 3 + Layer 5) ───────────────────────────────────
/**
 * Run content analysis + spam limiting for a message. Returns
 * { action: 'safe'|'blocked', reason, verdict }.
 * Fast path (regex/cache/bloom) is awaited; slow AI never hard-blocks unless
 * it resolves within the latency budget.
 */
async function onMessage(client, message) {
  if (!message.guild || message.author?.bot) return { action: 'safe' };
  const cfg = get(message.guild.id, 'security');
  if (!cfg.enabled || !enabled(client, message.guild.id)) return { action: 'safe' };
  if ((cfg.ignoredChannels || []).includes(message.channel.id)) return { action: 'safe' };

  const sec = await security(client);
  const text = message.content || '';

  // 0) ZERO-TRUST SCAM IMAGE CHECK (Runs for EVERY account, including Admins & Mods,
  // to protect servers from compromised / token-logged staff accounts).
  const blockedImg = await checkBlockedImageHit(client, message, cfg, sec);
  if (blockedImg) return blockedImg;

  // Normal admin/whitelist exemptions apply ONLY to regular text/links, NEVER to verified scam images
  if ((cfg.whitelist || []).includes(message.author.id)) return { action: 'safe' };
  if (message.member?.permissions.has('ManageMessages')) return { action: 'safe' };

  // 1) spam: distributed sliding-window limit
  if (cfg.antiSpam?.enabled) {
    const limit = cfg.antiSpam.maxMessages || 5;
    const windowMs = cfg.antiSpam.intervalMs || 5000;
    const rl = await sec.ratelimit.redis.slidingWindow(`spam:${message.guild.id}:${message.author.id}`, limit, windowMs);
    if (!rl.allowed) {
      return blockMessage(client, message, cfg, `spamming (${limit} msgs/${windowMs / 1000}s)`);
    }
  }

  // 2) link restriction (legacy allow-list preserved)
  const check = require('../utils/security').checkMessage;
  const legacy = check(message, cfg);
  if (legacy.hit) {
    return blockMessage(client, message, cfg, legacy.reason);
  }

  // 3) Layer 3 content analysis — fast path first
  const knownBad = !!sec.intel.feeds.knownBad && sec.intel.feeds.knownBad(text);
  let analysis;
  try {
    const started = Date.now();
    analysis = await sec.ai.classifier.analyze(text, { guildId: message.guild.id, knownBad });
    sec.metrics.registry.aiLatency(Date.now() - started, { source: analysis.source });
    sec.metrics.registry.aiBusy(1, { source: analysis.source });
  } catch {
    analysis = { verdict: 'safe', confidence: 0, source: 'error' };
  }

  const badVerdicts = ['spam', 'scam', 'phish', 'harass', 'nsfw'];
  if (badVerdicts.includes(analysis.verdict) && analysis.confidence >= 0.6) {
    // mirror to intel sender-reputation + escalation
    if (sec.intel.reputation?.recordSender) sec.intel.reputation.recordSender(text, analysis.verdict, message.guild.id);
    return blockMessage(client, message, cfg, `${analysis.verdict} (${(analysis.confidence * 100).toFixed(0)}%)`);
  }

  // 4) UEBA sample (Layer 2) — soft-lock on sustained anomalies
  if (process.env.SECURITY_ANOMALY === '1' && message.member) {
    sec.behavior.baseline.recordEvent(message.author.id, message.guild.id, 'message', message.channel.id, { len: text.length });
    const flagged = await sec.behavior.anomalies.evaluate(client, message.member);
    if (flagged.length) {
      sec.metrics.registry.threats(1, { action: 'ueba', playbook: 'anomaly' });
      return { action: 'softlocked', reason: 'behavioral-anomaly' };
    }
  }
  return { action: 'safe' };
}

async function checkBlockedImageHit(client, message, cfg, sec) {
  if (cfg.antiLink?.blockScam === false || !sec.intel?.imageGuard?.checkMessageImages) return null;
  const imgMatch = await sec.intel.imageGuard.checkMessageImages(message).catch(() => null);
  if (!imgMatch?.hit) return null;

  const tag = imgMatch.entry?.label || 'Verified Scam Template';
  const via = imgMatch.method === 'sha256'
    ? 'exact match'
    : `${imgMatch.similarity}% visual match`;

  if (sec.intel.reputation?.recordSender) {
    sec.intel.reputation.recordSender(imgMatch.entry?.sha256 || imgMatch.url, 'scam-image', message.guild.id);
  }

  // 1. Delete message & post auto-mod warning in channel via blockMessage
  const blockResult = await blockMessage(client, message, cfg, `posted a blocked scam image (${tag}) [${via}]`);

  // 2. Put offender in 1-Hour Security Timeout (if moderatable)
  let timeoutApplied = false;
  if (message.member?.moderatable && typeof message.member.timeout === 'function') {
    try {
      await message.member.timeout(60 * 60 * 1000, `PeaceX Zero-Trust: posted scam image [${tag}]`);
      timeoutApplied = true;
    } catch {}
  }

  // 3. Send Professional DM Card to the Server Owner
  try {
    const ownerId = message.guild.ownerId;
    if (ownerId && ownerId !== message.author.id && client.users?.fetch) {
      const owner = await client.users.fetch(ownerId).catch(() => null);
      if (owner && typeof owner.send === 'function') {
        const { EmbedBuilder } = require('discord.js');
        const ownerEmbed = new EmbedBuilder()
          .setColor(0xed4245)
          .setTitle('🛡️ Peace✘ — Scam Threat Intercepted')
          .setDescription(
            `A verified scam image was detected and automatically blocked in **${message.guild.name}**.\n\n` +
            `> **• Server:** **${message.guild.name}** (\`${message.guild.id}\`)\n` +
            `> **• Channel:** <#${message.channel.id}> (\`#${message.channel.name || 'channel'}\`)\n` +
            `> **• Sender:** <@${message.author.id}> (\`${message.author.tag || message.author.username}\` · \`${message.author.id}\`)\n` +
            `> **• Scam Template:** \`${tag}\`\n` +
            `> **• Detection Method:** \`${via}\`\n\n` +
            `**Action Executed:**\n` +
            `• Offending message deleted immediately.\n` +
            (timeoutApplied
              ? `• Sender placed in **1-Hour Security Timeout**.\n\n`
              : `• Sender timeout skipped (Admin or higher role hierarchy).\n\n`) +
            `⚠️ **Admin Security Notice:**\n` +
            `If this sender holds admin or moderator permissions in your server, their account may have been **compromised / token-logged**. Please verify with them out-of-band and recommend resetting their password and 2FA immediately.`
          )
          .setFooter({ text: 'Peace✘ Security Defense Network' })
          .setTimestamp();

        await owner.send({ embeds: [ownerEmbed] }).catch(() => {});
      }
    }
  } catch {}

  // 4. Send Professional Card Advisory DM to the Hacked Sender
  try {
    if (typeof message.author?.send === 'function') {
      const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
      const guildIcon = typeof message.guild?.iconURL === 'function'
        ? message.guild.iconURL({ extension: 'png', size: 256 })
        : null;
      const botAvatar = typeof client?.user?.displayAvatarURL === 'function'
        ? client.user.displayAvatarURL({ extension: 'png', size: 256 })
        : null;

      const userCard = new EmbedBuilder()
        .setColor(0xed4245)
        .setAuthor({
          name: 'Peace✘ Security Defense — Account Compromise Alert',
          iconURL: botAvatar || undefined,
        })
        .setTitle('🛡️ Security Advisory: Scam Content Intercepted')
        .setDescription(
          `### ⚠️ Action Taken on Your Account\n` +
          `A message sent from your Discord account in **${message.guild.name}** was automatically deleted because it contained a **verified scam template**.\n\n` +
          `**Incident Breakdown**\n` +
          `> • **Server:** **${message.guild.name}**\n` +
          `> • **Channel:** <#${message.channel.id}> (\`#${message.channel.name || 'channel'}\`)\n` +
          `> • **Scam Flagged:** \`${tag}\`\n` +
          `> • **Detection Method:** \`${via}\`\n\n` +
          `🚨 **Has Your Account Been Hacked?**\n` +
          `> If you did **NOT** manually post this image, your Discord account has almost certainly been **token-logged or compromised** (often caused by running a malicious game/file, testing a fake bot, or clicking a fake Nitro link).\n\n` +
          `🛠️ **Immediate Recovery Checklist:**\n` +
          `> **1.** **Change your Discord password immediately** *(this resets your session token & logs out the hacker)*\n` +
          `> **2.** **Enable Two-Factor Authentication (2FA)** under Account Settings\n` +
          `> **3.** **Deauthorize unknown applications** in Discord Settings ➔ Authorized Apps`
        )
        .setFooter({ text: 'Peace✘ Automated Security Protocol' })
        .setTimestamp();

      if (guildIcon) {
        userCard.setThumbnail(guildIcon);
      }

      const buttons = [
        new ButtonBuilder()
          .setLabel('2FA Setup Guide')
          .setURL('https://support.discord.com/hc/en-us/articles/219576828-Setting-up-Two-Factor-Authentication')
          .setStyle(ButtonStyle.Link),
      ];

      const support = process.env.SUPPORT_URL || 'https://discord.gg/BcHWDYggSC';
      if (support) {
        buttons.push(
          new ButtonBuilder()
            .setLabel('Support Server')
            .setURL(support)
            .setStyle(ButtonStyle.Link)
        );
      }

      const row = new ActionRowBuilder().addComponents(buttons);

      await message.author.send({ embeds: [userCard], components: [row] }).catch(() => {});
    }
  } catch {}

  // 5. Send Alert Log to Server's Security Log Channel
  try {
    const { sendLog } = require('../utils/logging');
    const { EmbedBuilder } = require('discord.js');
    const logEmbed = new EmbedBuilder()
      .setColor(0xed4245)
      .setTitle('🚨 Scam Image Intercepted')
      .setDescription(
        `**Channel:** <#${message.channel.id}>\n` +
        `**Sender:** <@${message.author.id}> (\`${message.author.id}\`)\n` +
        `**Template:** \`${tag}\`\n` +
        `**Detection:** \`${via}\`\n` +
        `**Action Taken:** Message Deleted · ${timeoutApplied ? '1-Hour Timeout Applied' : 'Timeout Skipped (Hierarchy)'}`
      )
      .setTimestamp();

    await sendLog(client, message.guild, 'security', { embeds: [logEmbed] });
  } catch {}

  client.security?.metrics?.registry?.threats?.(1, { action: 'scam-image', reason: tag });
  return { action: 'blocked', reason: `posted a blocked scam image (${tag}) [${via}]` };
}

async function onMessageImages(client, message) {
  if (!message?.guild || message.author?.bot) return { action: 'safe' };
  const cfg = get(message.guild.id, 'security');
  if (!cfg.enabled || !enabled(client, message.guild.id)) return { action: 'safe' };
  if ((cfg.ignoredChannels || []).includes(message.channel?.id)) return { action: 'safe' };

  // Zero-trust check for images (no bypass for admins or whitelisted users)
  const sec = await security(client);
  return (await checkBlockedImageHit(client, message, cfg, sec)) || { action: 'safe' };
}

async function blockMessage(client, message, cfg, reason) {
  const { punish } = require('../utils/security');
  await punish(client, message, cfg, reason);
  client.security.metrics.registry.threats(1, { action: 'message', reason });
  return { action: 'blocked', reason };
}

// ── join surface (Layer 5 anti-raid) ──────────────────────────────────────
/**
 * Fingerprint a joining member + evaluate raid score. If the flood window fires
 * or the score crosses the threshold, a raid playbook opens.
 */
async function onMemberJoin(client, member, ctx = {}) {
  const cfg = get(member.guild.id, 'security');
  if (!cfg.antiRaid?.enabled || !enabled(client, member.guild.id)) return { escalated: false };

  const gap = client.security.ratelimit.fingerprint.trackGap(member.guild.id);
  const cls = client.security.ratelimit.fingerprint.classify(member, {
    lastJoinAt: gap, inviteCode: ctx.usedInvite?.code,
  });
  client.security.metrics.registry.raidScore(cls.score, { guild: member.guild.id });

  const flood = await client.security.ratelimit.redis.slidingWindow(
    `raid:${member.guild.id}`, cfg.antiRaid.maxJoins || 8, cfg.antiRaid.windowMs || 10000
  );
  const underRaid = cls.verdict === 'raid' || !flood.allowed;

  if (underRaid) {
    const hang = client.security.playbooks;
    const incident = hang.createIncident({
      guildId: member.guild.id, type: 'raid', actor: member,
      params: { score: cls.score, features: cls.features },
    });
    let finalIncident = incident;
    try {
      finalIncident = await hang.run(client, incident, {
        actor: { id: member.id, tag: member.user?.tag || member.id },
        event: 'raid.score_exceeded', guild: member.guild, raidWindowMs: cfg.antiRaid.windowMs || 10000,
      });
    } catch { /* degraded playbook — incident still resumable */ }
    client.security.metrics.registry.threats(1, { action: 'raid', playbook: 'raid' });
    const { warningEmbed } = require('../utils/decorations');
    const embed = warningEmbed({
      title: '🚨 ANTI-RAID',
      description: `Raid score **${cls.score.toFixed(2)}** — auto-lockdown engaged. Incident \`${incident.id}\`.`,
    });
    await sendLog(client, member.guild.id, 'security', { embeds: [embed] });
    return { escalated: true, incident: finalIncident, score: cls.score };
  }
  return { escalated: false, score: cls.score, debug: cls.debug };
}

function disable() { /* nothing to unwind */ }

module.exports = { onAuditEvent, onRoleGrant, onBotAdd, onMessage, onMessageImages, onMemberJoin, enabled, disable };