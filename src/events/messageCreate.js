/*
 * Peace✘ - Discord Bot
 * Developed by Smith.Code
 */
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  ThumbnailBuilder,
} = require('discord.js');
const { getAfk, isAfk } = require('../utils/afk');
const { tryRunMessageCommand } = require('../utils/messageCmd');
const { handleEmojiPilotMessage } = require('../utils/emojipilot');

const protectedSayMessages = new Map(); // channelId -> lower-case message text counts

function buildMentionNoticePayload(message) {
  const guildName = message.guild?.name || 'Server';
  const rawPreview = String(message.content || '').replace(/\s+/g, ' ').trim();
  const preview = rawPreview
    ? (rawPreview.length > 160 ? `${rawPreview.slice(0, 157)}...` : rawPreview)
    : '*Attachment / Embed*';
  const thumb =
    (typeof message.guild?.iconURL === 'function' ? message.guild.iconURL({ dynamic: true, size: 256 }) : null) ||
    (typeof message.author?.displayAvatarURL === 'function' ? message.author.displayAvatarURL({ dynamic: true, size: 256 }) : null) ||
    'https://cdn.discordapp.com/embed/avatars/0.png';

  const container = new ContainerBuilder()
    .setAccentColor(0x2b2d31)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`**You were mentioned in ${guildName}**`)
    )
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
    .addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(
          new TextDisplayBuilder().setContent(
            [
              `> <a:arrow_arrow:1587898346633437235> **From:** <@${message.author.id}> (${message.author.username || 'User'})`,
              `> <a:arrow_arrow:1587898346633437235> **Channel:** <#${message.channel.id}>`,
              `> <a:arrow_arrow:1587898346633437235> **Message:** ${preview}`,
            ].join('\n')
          )
        )
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(thumb))
    );

  if (message.url && /^https?:\/\//i.test(message.url)) {
    container.addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setLabel('Jump to Message').setStyle(ButtonStyle.Link).setURL(message.url)
      )
    );
  }

  container
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`-# Peace✘ ᴾᴿᴼ • ${guildName} • Mention Alert`)
    );

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2,
  };
}

module.exports = {
  name: 'messageCreate',
  protectedSayMessages,
  buildMentionNoticePayload,
  async execute(client, message) {
    if (!message.guild) return;

    // Remove the library inactivity notice instead of leaving a stale panel message.
    if (message.author.bot) {
      const embedText = (message.embeds || [])
        .flatMap((embed) => [embed.title, embed.description, embed.footer?.text])
        .filter(Boolean)
        .join(' ');
      const text = `${message.content || ''} ${embedText}`.toLowerCase();
      const protectedCount = protectedSayMessages.get(message.channel.id)?.get(text) || 0;
      if (protectedCount > 0) {
        const channelMessages = protectedSayMessages.get(message.channel.id);
        if (protectedCount === 1) channelMessages.delete(text);
        else channelMessages.set(text, protectedCount - 1);
        if (channelMessages.size === 0) protectedSayMessages.delete(message.channel.id);
        return;
      }
      if (text.includes('player destroyed due to inactivity')) {
        await message.delete().catch(() => {});
      }
      return;
    }

    // --- Honeypot Trap Channel interception (before all other handlers) ---
    const { handleTrapMessage } = require('../security/trap');
    if (await handleTrapMessage(client, message)) {
      return;
    }

    // --- No-prefix message commands: `n <command>` (allowed users only) ---
    if (message.content.startsWith('n ') && (await tryRunMessageCommand(client, message))) {
      return;
    }

    // --- Bot mention reply ---
    const isMentionOnly =
      message.mentions.users.has(client.user.id) &&
      message.content.replace(`<@${client.user.id}>`, '').replace(`<@!${client.user.id}>`, '').trim() === '';

    if (isMentionOnly) {
      await message.reply({
        content:
          `👋 **Vanakkam ${message.author.username}!**\n\n` +
          `Solunga, ungaluku naa epdi help pananum? 😊\n\n` +
          `> 📋 All commands parka \`/help\` use pannunga\n` +
          `> 🔍 Specific command info ku \`/help\` use pannunga`,
      }).catch(() => {});
      return;
    }

    // --- EmojiPilot auto-reactions (mentions & replies) ---
    await handleEmojiPilotMessage(message).catch(() => {});

    // --- AFK system (works even when the security module is off) ---
    const afkMentions = [];
    for (const mentioned of message.mentions.users.values()) {
      if (mentioned.id === message.author.id) continue;
      if (isAfk(mentioned.id)) afkMentions.push(mentioned);
    }
    if (message.reference?.messageId) {
      const replied = await message.channel
        .messages.fetch(message.reference.messageId)
        .catch(() => null);
      if (replied && replied.author && !afkMentions.some((m) => m.id === replied.author.id) && isAfk(replied.author.id)) {
        afkMentions.push(replied.author);
      }
    }
    if (!message.author.bot && afkMentions.length) {
      for (const target of afkMentions) {
        const entry = getAfk(target.id);
        await message.channel
          .send(`📢 **${target.username}** is currently AFK${entry?.reason && entry.reason !== 'AFK' ? ` — **${entry.reason}**` : ''}.`)
          .catch(() => {});
        if (entry?.dmNotify) {
          await target.send(`**${message.author.username}** mentioned you in ${message.guild.name} while you were AFK.`).catch(() => {});
        }
      }
    }

    // --- "You were pinged" DM notification (Clean Components V2) ---
    try {
      const mentioned = [...message.mentions.users.values()].filter(
        (u) => !u.bot && u.id !== message.author.id
      );
      if (mentioned.length) {
        const payload = buildMentionNoticePayload(message);
        for (const target of mentioned) {
          await target.send(payload).catch(() => {});
        }
      }
    } catch {
      // Best-effort DM notifications — never crash on any failure
    }

    // --- Counter System Hook ---
    if (!message.author.bot && message.content) {
      const store = require('../utils/counter/store');
      const channelConfig = store.getChannel(message.channel.id);

      if (channelConfig && !channelConfig.paused) {
        const game = require('../utils/counter/game');
        let numberVal = NaN;

        if (channelConfig.mode === 'numbers_arithmetic') {
          const evaluator = require('../utils/counter/evaluator');
          const res = evaluator.evaluate(message.content);
          if (res.ok) numberVal = res.value;
        } else if (/^\d+$/.test(message.content.trim())) {
          numberVal = parseInt(message.content.trim(), 10);
        }

        const check = game.checkMessage({
          channelId: message.channel.id,
          userId: message.author.id,
          number: numberVal,
          channel: channelConfig,
        });

        if (check.ok) {
          store.recordCount({ channelId: message.channel.id, userId: message.author.id, number: numberVal });
          if (check.reactions && check.reactions.length) {
            for (const r of check.reactions) {
              await message.react(r).catch(() => {});
            }
          }
          if (check.embed) {
            await message.channel.send({ embeds: [check.embed] }).catch(() => {});
          }
          return;
        } else if (check.ruin) {
          const ruinData = game.onRuin({
            channelId: message.channel.id,
            guildId: message.guild.id,
            userId: message.author.id,
            number: numberVal,
            channel: channelConfig,
            reason: check.reason,
          });
          store.recordRuin({
            channelId: message.channel.id,
            userId: message.author.id,
            number: numberVal,
            reason: check.reason,
          });
          if (ruinData.deleteOffending) {
            await message.delete().catch(() => {});
          }
          await message.channel.send({
            content: ruinData.content,
            embeds: ruinData.embed ? [ruinData.embed] : [],
          }).catch(() => {});
          await message.channel.send({ content: `${ruinData.resetTo}` }).catch(() => {});
          return;
        } else if (check.reason === 'invalid_format') {
          await message.delete().catch(() => {});
          const warning = await message.channel.send({
            content: `<@${message.author.id}>, only numbers are allowed here! No text, links, or attachments.`,
          }).catch(() => {});
          setTimeout(() => warning.delete().catch(() => {}), 5000);
          return;
        }
      }
    }

    // --- Security platform (zero-trust + behavior + content analysis) ---
    const { onMessage } = require('../security/gateway');
    await onMessage(client, message);
  },
};
