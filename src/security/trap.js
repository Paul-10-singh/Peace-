/*
 * Peace✘ - Discord Bot
 * Developed by Smith.Code
 *
 * SECURITY — HONEYPOT TRAP CHANNEL (/set trap)
 *
 * Automated Scam & Token-Logger Honeypot Defense:
 *   1. Admin / Server Owner runs `/set trap channel:<#channel>`.
 *   2. Bot posts a clean Honeypot Warning Card inside the trap channel with a
 *      `[Revive Me]` escape button right in chat.
 *   3. Anyone (except bots / Server Owner / Bot Owners) posting ANY content
 *      (text, links, images, GIFs, videos, audio, stickers, files) is:
 *      - Message deleted immediately
 *      - Timed out for 1 Day (24 hours)
 *      - Logged & reported via DM Card to Server Owner
 *      - Sent a DM Advisory Card with `[Revive Me]` button (works even while timed out!)
 *   4. Clicking `[Revive Me]` (in chat or DM) launches a fast Human Check Modal
 *      to prevent auto-clicking self-bots, and removes the timeout immediately.
 */

const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags,
} = require('discord.js');
const { get, set } = require('../utils/settings');
const { isBotOwner } = require('../utils/owners');
const { sendLog } = require('../utils/logging');
const { E } = require('../utils/shared/emojis');

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

const EMOJI_WARN = '<a:warning:1550504965955653723>';
const EMOJI_SECURITY = '<a:security:1550835008422416454>';
const EMOJI_TIMER = '<:timer:1550504958166573156>';
const EMOJI_DM = '<a:DMsend:1550504853078409326>';
const EMOJI_DEL = '<:delete:1550504848275931246>';
const EMOJI_CORRECT_ID = '1550504846199758928';

function createChallenge() {
  const a = Math.floor(Math.random() * 8) + 2; // 2..9
  const b = Math.floor(Math.random() * 8) + 1; // 1..8
  return {
    question: `${a} + ${b}`,
    answer: String(a + b),
  };
}

function summarizeMessagePayload(message) {
  const parts = [];
  const text = (message?.content || '').trim();
  if (text) {
    parts.push(`Text: "${text.slice(0, 220)}${text.length > 220 ? '...' : ''}"`);
  }

  const atts = message?.attachments?.size
    ? [...message.attachments.values()]
    : Array.isArray(message?.attachments)
      ? message.attachments
      : [];

  if (atts.length > 0) {
    const desc = atts
      .slice(0, 3)
      .map((a) => `${a.name || 'file'} (${a.contentType || 'media'})`)
      .join(', ');
    parts.push(`Attachments: ${desc}`);
  }

  if (message?.stickers?.size > 0) {
    parts.push(`Stickers: ${message.stickers.size}`);
  }
  if (Array.isArray(message?.embeds) && message.embeds.length > 0) {
    parts.push(`Embeds: ${message.embeds.length}`);
  }

  return parts.length ? parts.join(' | ') : 'Empty / Unknown payload';
}

function buildTrapChannelPayload(guild, client = null) {
  const botAvatar =
    typeof client?.user?.displayAvatarURL === 'function'
      ? client.user.displayAvatarURL({ extension: 'png', size: 256 })
      : null;

  const embed = new EmbedBuilder()
    .setColor(0xed4245)
    .setAuthor({
      name: 'Peace✘ Security Honeypot',
      iconURL: botAvatar || undefined,
    })
    .setTitle(`${EMOJI_WARN} RESTRICTED SECURITY TRAP — DO NOT MESSAGE HERE ${EMOJI_WARN}`)
    .setDescription(
      `**ATTENTION ALL MEMBERS:**\n\n` +
      `This channel is an automated **Scam Honeypot & Spam Trap**.\n\n` +
      `> ${E.wrong} **Do NOT send anything here:** No messages, links, images, GIFs, videos, audio, stickers, or files.\n` +
      `> ${EMOJI_TIMER} **Automated Penalty:** Anyone who sends anything here will be **instantly timed out for 1 Day (24 hours)**, their message will be deleted immediately, and the Server Owner will be alerted.\n\n` +
      `${E.target} **How to Escape This Trap (Real Humans Only):**\n` +
      `> **1.** Hacked spam bots blast every channel blindly and get trapped automatically.\n` +
      `> **2.** If you typed here **by mistake**, click **Revive Me** below *(or in the DM sent to you by Peace✘)*.\n` +
      `> **3.** Complete the quick **Human Verification** popup — your **1-Day Timeout** will be removed immediately!`
    )
    .setFooter({ text: `${guild?.name || 'Server'} • Zero-Trust Scam Trap` })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`trap_revive_btn:${guild?.id || '0'}`)
      .setLabel('Revive Me')
      .setEmoji(EMOJI_CORRECT_ID)
      .setStyle(ButtonStyle.Success)
  );

  return { embeds: [embed], components: [row] };
}

function buildTrapOwnerDmPayload({ guild, author, channel, summary, timeoutApplied }) {
  const nowUnix = Math.floor(Date.now() / 1000);
  const avatar =
    typeof author?.displayAvatarURL === 'function'
      ? author.displayAvatarURL({ extension: 'png', size: 256 })
      : null;

  const embed = new EmbedBuilder()
    .setColor(0xed4245)
    .setTitle(`${EMOJI_SECURITY} Peace✘ — Security Trap Triggered`)
    .setDescription(
      `A member posted inside your designated **Scam Honeypot Channel** in **${guild.name}**.\n\n` +
      `> ${E.target} **Channel:** <#${channel.id}> (\`#${channel.name || 'trap'}\`)\n` +
      `> ${E.owner} **User:** <@${author.id}> (\`${author.tag || author.username}\` · \`${author.id}\`)\n` +
      `> ${EMOJI_DEL} **Captured Payload:** \`${summary.replace(/`/g, "'")}\`\n` +
      `> ${E.time} **Triggered:** <t:${nowUnix}:R>\n\n` +
      `**Action Executed:**\n` +
      `• ${E.correct} Message deleted immediately.\n` +
      (timeoutApplied
        ? `• ${EMOJI_TIMER} Applied **1-Day Timeout (24 Hours)**.\n`
        : `• ${EMOJI_WARN} Timeout skipped (User holds higher role / Administrator permission).\n`) +
      `• ${EMOJI_DM} Recovery instructions & Revive button sent to user.\n\n` +
      `${EMOJI_WARN} **Notice:** If this is a trusted member or staff, their account may be **compromised / token-logged**.`
    )
    .setFooter({ text: 'Peace✘ Honeypot Defense Network' })
    .setTimestamp();

  if (avatar) embed.setThumbnail(avatar);
  return { embeds: [embed] };
}

function buildTrapUserDmPayload({ guild, channel, timeoutApplied }) {
  const guildIcon =
    typeof guild?.iconURL === 'function'
      ? guild.iconURL({ extension: 'png', size: 256 })
      : null;

  const embed = new EmbedBuilder()
    .setColor(0xed4245)
    .setTitle(`${EMOJI_WARN} You Triggered a Security Trap in ${guild.name}`)
    .setDescription(
      `Your message in <#${channel.id}> (\`${guild.name}\`) was automatically intercepted by **Peace✘ Honeypot Defense**.\n\n` +
      `**Why did this happen?**\n` +
      `> That channel is a strict **No-Message Security Trap** designed to catch hacked accounts and spam bots.\n\n` +
      `**Status on Your Account:**\n` +
      `> • ${EMOJI_DEL} Offending message was deleted.\n` +
      (timeoutApplied
        ? `> • ${EMOJI_TIMER} **1-Day Timeout (24 Hours)** is currently active.\n\n`
        : `> • ${EMOJI_WARN} Channel violation logged & reported to Server Owner.\n\n`) +
      `${E.correct} **Sent by Mistake? Escape Here:**\n` +
      `> Click **Revive Me** below and pass the 1-second **Human Verification** check to lift your timeout right away!\n\n` +
      `*If you did NOT send that message, change your Discord password and enable 2FA immediately.*`
    )
    .setFooter({ text: 'Peace✘ Automated Security Trap' })
    .setTimestamp();

  if (guildIcon) embed.setThumbnail(guildIcon);

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`trap_revive_btn:${guild.id}`)
      .setLabel('Revive Me')
      .setEmoji(EMOJI_CORRECT_ID)
      .setStyle(ButtonStyle.Success)
  );

  return { embeds: [embed], components: [row] };
}

async function setupTrapChannel(client, guild, channel, actor) {
  const prev = get(guild.id, 'trap') || {};
  const payload = buildTrapChannelPayload(guild, client);
  const posted = await channel.send(payload);

  set(guild.id, 'trap', {
    enabled: true,
    channelId: channel.id,
    messageId: posted?.id || null,
    setBy: actor?.id || null,
    setAt: Date.now(),
    trappedUsers: prev.trappedUsers || {},
  });

  return { channel, messageId: posted?.id || null };
}

function disableTrapChannel(guildId) {
  const prev = get(guildId, 'trap') || {};
  set(guildId, 'trap', {
    ...prev,
    enabled: false,
    channelId: null,
    messageId: null,
  });
}

async function handleTrapMessage(client, message) {
  if (!message?.guild || message.author?.bot) return false;

  const trapCfg = get(message.guild.id, 'trap') || {};
  if (!trapCfg.enabled || !trapCfg.channelId || trapCfg.channelId !== message.channel.id) {
    return false;
  }

  // Exempt Server Owner and Global Bot Owners so they never lock themselves out managing the trap
  if (message.author.id === message.guild.ownerId || isBotOwner(message.author.id)) {
    return false;
  }

  const summary = summarizeMessagePayload(message);

  // 1. Delete offending message immediately
  await message.delete().catch(() => {});

  // 2. Record trapped user + anti-bot challenge
  const challenge = createChallenge();
  const latestCfg = get(message.guild.id, 'trap') || {};
  const trappedUsers = { ...(latestCfg.trappedUsers || {}) };
  trappedUsers[message.author.id] = {
    trappedAt: Date.now(),
    expiresAt: Date.now() + ONE_DAY_MS,
    question: challenge.question,
    answer: challenge.answer,
    summary,
  };
  set(message.guild.id, 'trap', { ...latestCfg, trappedUsers });

  // 3. Apply 1-Day Timeout (24 Hours)
  let timeoutApplied = false;
  if (message.member?.moderatable && typeof message.member.timeout === 'function') {
    try {
      await message.member.timeout(
        ONE_DAY_MS,
        `Peace✘ Security Trap: Posted in honeypot channel #${message.channel.name || message.channel.id}`
      );
      timeoutApplied = true;
    } catch {}
  }

  // 4. Send DM Card to Server Owner
  try {
    const ownerId = message.guild.ownerId;
    if (ownerId && client?.users?.fetch) {
      const owner = await client.users.fetch(ownerId).catch(() => null);
      if (owner && typeof owner.send === 'function') {
        const ownerPayload = buildTrapOwnerDmPayload({
          guild: message.guild,
          author: message.author,
          channel: message.channel,
          summary,
          timeoutApplied,
        });
        await owner.send(ownerPayload).catch(() => {});
      }
    }
  } catch {}

  // 5. Send DM Advisory Card with [Revive Me] button to the trapped user
  try {
    if (typeof message.author?.send === 'function') {
      const userPayload = buildTrapUserDmPayload({
        guild: message.guild,
        channel: message.channel,
        timeoutApplied,
      });
      await message.author.send(userPayload).catch(() => {});
    }
  } catch {}

  // 6. Log to security channel
  try {
    const logEmbed = new EmbedBuilder()
      .setColor(0xed4245)
      .setTitle(`${EMOJI_SECURITY} Honeypot Trap Triggered`)
      .setDescription(
        `**User:** <@${message.author.id}> (\`${message.author.id}\`)\n` +
        `**Channel:** <#${message.channel.id}>\n` +
        `**Payload:** \`${summary.replace(/`/g, "'")}\`\n` +
        `**Action:** ${timeoutApplied ? 'Deleted + **1-Day Timeout**' : 'Deleted (Admin/Owner role exempt from timeout)'}`
      )
      .setTimestamp();
    await sendLog(client, message.guild.id, 'security', { embeds: [logEmbed] }).catch(() => {});
  } catch {}

  return true;
}

async function resolveGuildAndMember(interaction, client, guildId) {
  const guild =
    interaction.guild?.id === guildId
      ? interaction.guild
      : client?.guilds?.cache?.get(guildId) || (await client?.guilds?.fetch?.(guildId).catch(() => null));
  if (!guild) return { guild: null, member: null };

  const member =
    interaction.member?.guild?.id === guild.id
      ? interaction.member
      : guild.members?.cache?.get(interaction.user.id) ||
        (await guild.members?.fetch?.(interaction.user.id).catch(() => null));

  return { guild, member };
}

async function handleTrapReviveButton(interaction, client) {
  const guildId = interaction.customId.split(':')[1];
  if (!guildId) return;

  const { guild, member } = await resolveGuildAndMember(interaction, client, guildId);
  if (!guild || !member) {
    return interaction
      .reply({
        content: `${E.wrong} Could not locate that server or your membership.`,
        flags: MessageFlags.Ephemeral,
      })
      .catch(() => {});
  }

  const trapCfg = get(guild.id, 'trap') || {};
  const isTimedOut =
    typeof member.communicationDisabledUntilTimestamp === 'number' &&
    member.communicationDisabledUntilTimestamp > Date.now();
  const record = trapCfg.trappedUsers?.[interaction.user.id];

  if (!isTimedOut && !record) {
    return interaction
      .reply({
        content: `${E.correct} You do not have an active trap timeout in **${guild.name}**.`,
        flags: MessageFlags.Ephemeral,
      })
      .catch(() => {});
  }

  const challenge = record?.question && record?.answer ? record : createChallenge();
  if (!record?.question) {
    const trappedUsers = { ...(trapCfg.trappedUsers || {}) };
    trappedUsers[interaction.user.id] = {
      trappedAt: Date.now(),
      expiresAt: Date.now() + ONE_DAY_MS,
      question: challenge.question,
      answer: challenge.answer,
    };
    set(guild.id, 'trap', { ...trapCfg, trappedUsers });
  }

  const modal = new ModalBuilder()
    .setCustomId(`trap_revive_modal:${guild.id}`)
    .setTitle('Human Verification — Revive Me');

  const input = new TextInputBuilder()
    .setCustomId('trap_verify_answer')
    .setLabel(`Anti-Bot Check: What is ${challenge.question}?`)
    .setStyle(TextInputStyle.Short)
    .setPlaceholder('Enter the number to remove your timeout')
    .setRequired(true)
    .setMaxLength(16);

  modal.addComponents(new ActionRowBuilder().addComponents(input));
  await interaction.showModal(modal).catch(() => {});
}

async function handleTrapReviveModal(interaction, client) {
  const guildId = interaction.customId.split(':')[1];
  if (!guildId) return;

  const { guild, member } = await resolveGuildAndMember(interaction, client, guildId);
  if (!guild || !member) {
    return interaction
      .reply({
        content: `${E.wrong} Could not locate that server or your membership.`,
        flags: MessageFlags.Ephemeral,
      })
      .catch(() => {});
  }

  const trapCfg = get(guild.id, 'trap') || {};
  const record = trapCfg.trappedUsers?.[interaction.user.id];
  const answerInput = (interaction.fields.getTextInputValue('trap_verify_answer') || '').trim().toUpperCase();

  const expected = record?.answer ? String(record.answer).trim().toUpperCase() : 'HUMAN';
  if (answerInput !== expected && answerInput !== 'HUMAN') {
    return interaction
      .reply({
        content: `${E.wrong} Incorrect verification answer. Click **Revive Me** again to try a new challenge.`,
        flags: MessageFlags.Ephemeral,
      })
      .catch(() => {});
  }

  const isTimedOut =
    typeof member.communicationDisabledUntilTimestamp === 'number' &&
    member.communicationDisabledUntilTimestamp > Date.now();

  if (isTimedOut && typeof member.timeout === 'function') {
    try {
      await member.timeout(null, 'Peace✘ Trap Revive: Human verification passed');
    } catch (err) {
      return interaction
        .reply({
          content: `${E.wrong} Verification passed, but I could not remove your timeout: \`${err.message}\``,
          flags: MessageFlags.Ephemeral,
        })
        .catch(() => {});
    }
  }

  // Clear trapped record
  const nextTrapped = { ...(trapCfg.trappedUsers || {}) };
  delete nextTrapped[interaction.user.id];
  set(guild.id, 'trap', { ...trapCfg, trappedUsers: nextTrapped });

  try {
    const logEmbed = new EmbedBuilder()
      .setColor(0x57f287)
      .setTitle(`${E.correct} Trap Revive Completed`)
      .setDescription(
        `<@${interaction.user.id}> (\`${interaction.user.id}\`) passed human verification and removed their trap timeout.`
      )
      .setTimestamp();
    await sendLog(client, guild.id, 'security', { embeds: [logEmbed] }).catch(() => {});
  } catch {}

  return interaction
    .reply({
      content:
        `${E.correct} **Revived!** Your 1-day timeout in **${guild.name}** has been removed.\n` +
        (trapCfg.channelId ? `Please avoid sending messages in <#${trapCfg.channelId}>.` : ''),
      flags: MessageFlags.Ephemeral,
    })
    .catch(() => {});
}

module.exports = {
  ONE_DAY_MS,
  summarizeMessagePayload,
  buildTrapChannelPayload,
  buildTrapOwnerDmPayload,
  buildTrapUserDmPayload,
  setupTrapChannel,
  disableTrapChannel,
  handleTrapMessage,
  handleTrapReviveButton,
  handleTrapReviveModal,
};
