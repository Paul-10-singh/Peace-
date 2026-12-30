/*
 * Peace✘ - Discord Bot
 * Developed by Smith.Code
 *
 * Welcome & Exit Helper
 * Matches the requested TNC OFFICIAL visual layout:
 * - Welcome (Channel): White accent embed, member avatar thumbnail, community greeting,
 *   quick links (rules, chat, guild apply), inviter tag, family count.
 * - Exit: White accent embed, member avatar thumbnail, left timestamp,
 *   family count, and disabled secondary button "Tysm for being with us!".
 * - Welcome DM: Multi-server dynamic resolution with deep clickable channel links
 *   (Priority 1: configured channels, Priority 2: auto-detected channels),
 *   plus full server owner customization support (placeholders, description, modal editor).
 */
const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ContainerBuilder,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  ThumbnailBuilder,
  MessageFlags,
} = require('discord.js');

function findChannel(guild, predicate) {
  if (!guild?.channels?.cache) return null;
  if (typeof guild.channels.cache.find === 'function') {
    return guild.channels.cache.find(predicate) || null;
  }
  return [...guild.channels.cache.values()].find(predicate) || null;
}

/**
 * Resolves channels and generates clickable Discord deep-links for DMs.
 * Priority 1: Configured channel IDs in config
 * Priority 2: Auto-detected by channel name keywords
 * @param {import('discord.js').Guild} guild
 * @param {object} [config]
 */
function resolveGuildLinks(guild, config = {}) {
  if (!guild) {
    return {
      rulesChannel: null,
      chatChannel: null,
      supportChannel: null,
      rulesUrl: '',
      chatUrl: '',
      supportUrl: '',
      serverUrl: '',
    };
  }

  const isText = (c) => Boolean(c && (c.isTextBased?.() || c.type === 0));

  // Priority 1: Configured channel IDs
  // Priority 2: Auto-detect by channel name keywords
  const rulesChannel =
    (config.rulesChannelId && guild.channels?.cache?.get(config.rulesChannelId)) ||
    (guild.id === '1340379968571576341' ? guild.channels?.cache?.get('1341663035017793647') : null) ||
    findChannel(guild, (c) => isText(c) && /rule|law|guideline/i.test(c.name));

  const chatChannel =
    (config.chatChannelId && guild.channels?.cache?.get(config.chatChannelId)) ||
    (guild.id === '1340379968571576341' ? guild.channels?.cache?.get('1501972344179261611') : null) ||
    findChannel(guild, (c) => isText(c) && /chat|general|main-chat|talk|lounge/i.test(c.name));

  const supportChannel =
    (config.applyChannelId && guild.channels?.cache?.get(config.applyChannelId)) ||
    (config.supportChannelId && guild.channels?.cache?.get(config.supportChannelId)) ||
    (guild.id === '1340379968571576341' ? guild.channels?.cache?.get('1551092438460801064') : null) ||
    findChannel(guild, (c) => isText(c) && /support|ticket|help|apply|guild/i.test(c.name));

  const rulesUrl = rulesChannel
    ? `https://discord.com/channels/${guild.id}/${rulesChannel.id}`
    : `https://discord.com/channels/${guild.id}`;

  const chatUrl = chatChannel
    ? `https://discord.com/channels/${guild.id}/${chatChannel.id}`
    : `https://discord.com/channels/${guild.id}`;

  const supportUrl = supportChannel
    ? `https://discord.com/channels/${guild.id}/${supportChannel.id}`
    : `https://discord.com/channels/${guild.id}`;

  const serverUrl = guild.vanityURLCode
    ? `https://discord.gg/${guild.vanityURLCode}`
    : guild.id === '1340379968571576341'
      ? 'https://discord.gg/far7wH9fmP'
      : `https://discord.com/channels/${guild.id}`;

  return {
    rulesChannel,
    chatChannel,
    supportChannel,
    rulesUrl,
    chatUrl,
    supportUrl,
    serverUrl,
  };
}

/**
 * Replaces smart placeholders in a custom template string.
 * @param {string} template
 * @param {object} params
 */
function formatDmText(template = '', { guild, member, links }) {
  const user = member?.user || member || {};
  const userId = member?.id || user.id || 'user';
  const username = user.username || member?.displayName || 'Member';
  const serverName = guild?.name || 'Server';
  const count = guild?.memberCount || 1;

  const rulesMention = `[** rules__   __**](${links.rulesUrl})`;
  const chatMention = `[** chat__   __**](${links.chatUrl})`;
  const supportMention = `[** support__   __**](${links.supportUrl})`;

  return template
    .replace(/\{user\}/gi, `<@${userId}>`)
    .replace(/\{username\}/gi, username)
    .replace(/\{server\}|\{serverName\}|\{guild\}|\{guildName\}/gi, serverName)
    .replace(/\{memberCount\}|\{count\}|\{members\}/gi, String(count))
    .replace(/\{rules\}|\{rulesChannel\}/gi, rulesMention)
    .replace(/\{chat\}|\{chatChannel\}/gi, chatMention)
    .replace(/\{support\}|\{apply\}|\{supportChannel\}/gi, supportMention)
    .replace(/\{serverLink\}|\{invite\}|\{link\}/gi, links.serverUrl);
}

/**
 * Builds the Welcome DM embed payload.
 * Supports custom descriptions per server, dynamic deep-links, and fallback templates.
 * @param {object} params
 * @param {import('discord.js').Guild} params.guild
 * @param {import('discord.js').GuildMember|object} params.member
 * @param {object} [params.config]
 * @returns {{ embeds: EmbedBuilder[] }|null}
 */
function buildWelcomeDMPayload({ guild, member, config = {} }) {
  if (config.dmEnabled === false) return null;

  const links = resolveGuildLinks(guild, config);
  const user = member?.user || member || {};
  const userId = member?.id || user.id || 'user';
  const displayName = member?.displayName || user.globalName || user.username || `<@${userId}>`;
  const serverName = guild?.name || 'Server';
  const memberCount = guild?.memberCount || 1;

  let bodyText = '';
  if (config.customDmText) {
    bodyText = formatDmText(config.customDmText, { guild, member, links });
  } else if (guild?.id === '1340379968571576341') {
    bodyText = [
      `> <a:nature:1552099429362962452> Thanks for joining **TNC Official**!`,
      `> <a:gaming:1552099352158150706> Chill, VC, Anime, Events & Gaming.`,
      `> <a:LIKEBUTTON:1550504896745181234> Hope you enjoy your stay in **TNC™**!`,
    ].join('\n');
  } else {
    bodyText = [
      `> <a:arrow_arrow:1587898346633437235> Thanks for joining **${serverName}**!`,
      `> <a:arrow_arrow:1587898346633437235> You are member **#${memberCount}** in our community.`,
      `> <a:arrow_arrow:1587898346633437235> Check out Rules, Chat & Support below!`,
    ].join('\n');
  }

  const thumb =
    (typeof guild?.iconURL === 'function' ? guild.iconURL({ dynamic: true, size: 256 }) : null) ||
    (typeof user.displayAvatarURL === 'function' ? user.displayAvatarURL({ dynamic: true, size: 256 }) : null) ||
    'https://cdn.discordapp.com/embed/avatars/0.png';

  const container = new ContainerBuilder()
    .setAccentColor(0x2b2d31)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`**Hey ${displayName}, Welcome to ${serverName}!**`)
    )
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
    .addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(bodyText))
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(thumb))
    );

  const linkButtons = [];
  if (/^https?:\/\//i.test(links.rulesUrl)) {
    linkButtons.push(new ButtonBuilder().setLabel('Server Rules').setStyle(ButtonStyle.Link).setURL(links.rulesUrl));
  }
  if (/^https?:\/\//i.test(links.chatUrl)) {
    linkButtons.push(new ButtonBuilder().setLabel('General Chat').setStyle(ButtonStyle.Link).setURL(links.chatUrl));
  }
  if (/^https?:\/\//i.test(links.supportUrl)) {
    linkButtons.push(new ButtonBuilder().setLabel('Support').setStyle(ButtonStyle.Link).setURL(links.supportUrl));
  }
  if (linkButtons.length) {
    container.addActionRowComponents(new ActionRowBuilder().addComponents(...linkButtons));
  }

  container
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`-# Peace✘ ᴾᴿᴼ • ${serverName} • Welcome & Community`)
    );

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2,
  };
}

/**
 * Builds the interactive Modal for server owners to edit their Welcome DM text.
 * @param {string} [currentText]
 * @returns {ModalBuilder}
 */
function buildWelcomeDmModal(currentText = '') {
  const modal = new ModalBuilder()
    .setCustomId('welcome_dm_modal')
    .setTitle('Customize Welcome DM');

  const textInput = new TextInputBuilder()
    .setCustomId('welcome_dm_text')
    .setLabel('Welcome DM Message / Description')
    .setStyle(TextInputStyle.Paragraph)
    .setPlaceholder('Use {user}, {server}, {rules}, {chat}, {support}, {memberCount}').setMaxLength(4000)
    .setRequired(true);

  if (currentText) {
    textInput.setValue(currentText.slice(0, 4000));
  }

  const row = new ActionRowBuilder().addComponents(textInput);
  modal.addComponents(row);
  return modal;
}

/**
 * Handles the modal submission when a server owner submits the Welcome DM editor.
 * @param {import('discord.js').ModalSubmitInteraction} interaction
 */
async function handleWelcomeDmModal(interaction) {
  const { get, set } = require('./settings');
  const { successEmbed } = require('./decorations');

  const text = interaction.fields.getTextInputValue('welcome_dm_text').trim();
  const current = get(interaction.guild.id, 'welcome') || {};
  const updated = {
    ...current,
    customDmText: text,
    dmEnabled: true,
  };
  await set(interaction.guild.id, 'welcome', updated);

  const previewPayload = buildWelcomeDMPayload({
    guild: interaction.guild,
    member: interaction.member || interaction.user,
    config: updated,
  });

  await interaction.reply({
    embeds: [
      successEmbed({
        title: 'Custom Welcome DM Saved!',
        description:
          '✅ Your custom Welcome DM message has been configured for this server.\n\n' +
          '**Live Preview:**',
      }),
      ...(previewPayload?.embeds || []),
    ],
    ephemeral: true,
  });
}

function resolveCreatedTimestamp(user, userId) {
  if (typeof user?.createdTimestamp === 'number' && user.createdTimestamp > 0) {
    return user.createdTimestamp;
  }
  if (userId && /^\d{17,20}$/.test(String(userId))) {
    try {
      return Number((BigInt(userId) >> 22n) + 1420070400000n);
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Builds the in-channel Welcome Components V2 Card matching the clean dark Member Joined layout.
 * @param {object} params
 * @param {import('discord.js').Guild} params.guild
 * @param {import('discord.js').GuildMember|object} params.member
 * @returns {{ flags: number, components: ContainerBuilder[], allowedMentions: object }}
 */
function buildWelcomePayload({ guild, member }) {
  const user = member?.user || member || {};
  const userId = member?.id || user?.id || 'user';
  const username = user?.username || member?.displayName || 'Member';
  const memberCount = guild?.memberCount ?? 0;
  const nowUnix = Math.floor(Date.now() / 1000);

  const createdTs = resolveCreatedTimestamp(user, userId);
  const ageDays = createdTs ? Math.max(0, Math.floor((Date.now() - createdTs) / 86_400_000)) : null;
  const createdUnix = createdTs ? Math.floor(createdTs / 1000) : null;
  const ageLine =
    ageDays !== null
      ? `${ageDays} ${ageDays === 1 ? 'day' : 'days'} (<t:${createdUnix}:R>)`
      : 'Unknown';

  const avatarUrl =
    typeof user?.displayAvatarURL === 'function'
      ? user.displayAvatarURL({ extension: 'png', size: 256 })
      : null;

  const bodyContent = [
    '### Member Joined',
    '',
    `**ID:** \`${userId}\``,
    `**Account Age:** ${ageLine}`,
    `**Server Members:** ${memberCount}`,
    `<@${userId}> (\`${username}\`)`,
    '',
    `-# ${username} • <t:${nowUnix}:f>`,
  ].join('\n');

  const container = new ContainerBuilder();
  if (avatarUrl) {
    container.addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(bodyContent))
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(avatarUrl))
    );
  } else {
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(bodyContent));
  }

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
    allowedMentions: { parse: ['users'] },
  };
}

/**
 * Builds the in-channel Exit Components V2 Card matching the clean dark Member Left layout.
 * @param {object} params
 * @param {import('discord.js').Guild} params.guild
 * @param {import('discord.js').User|import('discord.js').GuildMember|object} params.user
 * @param {import('discord.js').GuildMember|object} [params.member]
 * @param {Array} [params.roles]
 * @param {number} [params.memberCount]
 * @returns {{ flags: number, components: ContainerBuilder[], allowedMentions: object }}
 */
function buildExitPayload({ guild, user, member = null, roles = null, memberCount }) {
  const actualUser = user?.user || member?.user || user || member || {};
  const userId = actualUser?.id || member?.id || 'user';
  const username = actualUser?.username || member?.displayName || 'Member';
  const count =
    typeof memberCount === 'number'
      ? memberCount
      : guild?.memberCount || 0;
  const nowUnix = Math.floor(Date.now() / 1000);

  let roleList = Array.isArray(roles) ? roles : null;
  if (!roleList && member?.roles?.cache) {
    roleList = [...member.roles.cache.values()].filter((r) => r.id !== guild?.id);
  }
  const cleanRoles = (roleList || []).filter((r) => (r?.id || r) && (r?.id || r) !== guild?.id);
  const rolesText = cleanRoles.length
    ? cleanRoles.slice(0, 15).map((r) => `<@&${r.id || r}>`).join(' ') +
      (cleanRoles.length > 15 ? ` +${cleanRoles.length - 15} more` : '')
    : '*None*';

  const avatarUrl =
    typeof actualUser?.displayAvatarURL === 'function'
      ? actualUser.displayAvatarURL({ extension: 'png', size: 256 })
      : null;

  const bodyContent = [
    '### Member Left',
    '',
    `**ID:** \`${userId}\``,
    `**Roles:** ${rolesText}`,
    `**Server Members:** ${count}`,
    `<@${userId}> (\`${username}\`)`,
    '',
    `-# ${username} • <t:${nowUnix}:f>`,
  ].join('\n');

  const container = new ContainerBuilder();
  if (avatarUrl) {
    container.addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(bodyContent))
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(avatarUrl))
    );
  } else {
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(bodyContent));
  }

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
    allowedMentions: { parse: [] },
  };
}

/**
 * Resolves the channel where welcome messages should be posted.
 * Strictly requires explicit configuration via `/welcome setup` (no auto-detect).
 * @param {import('discord.js').Guild} guild
 * @param {object} [config]
 * @returns {import('discord.js').TextChannel|null}
 */
function resolveWelcomeChannel(guild, config = {}) {
  if (!config?.channelId) return null;
  const c = guild?.channels?.cache?.get(config.channelId);
  if (c && (c.isTextBased?.() || c.type === 0)) return c;
  return null;
}

/**
 * Resolves the channel where exit/farewell messages should be posted.
 * Strictly requires explicit configuration via `/exit setup` (no auto-detect).
 * @param {import('discord.js').Guild} guild
 * @param {object} [config]
 * @returns {import('discord.js').TextChannel|null}
 */
function resolveExitChannel(guild, config = {}) {
  if (!config?.channelId) return null;
  const c = guild?.channels?.cache?.get(config.channelId);
  if (c && (c.isTextBased?.() || c.type === 0)) return c;
  return null;
}

module.exports = {
  resolveGuildLinks,
  formatDmText,
  buildWelcomeDMPayload,
  buildWelcomeDmModal,
  handleWelcomeDmModal,
  buildWelcomePayload,
  buildExitPayload,
  resolveWelcomeChannel,
  resolveExitChannel,
};
