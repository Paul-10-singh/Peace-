/*
 * Peace✘ - Discord Bot
 * Developed by Smith.Code
 */
const {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  FileBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SeparatorBuilder,
  SeparatorSpacingSize,
  StringSelectMenuBuilder,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const { reply } = require('../../utils/helpers');
const { isOwner } = require('../../utils/owners');
const {
  getCategories,
  categoryOf,
  addCategory,
  removeCategory,
  resetCategories,
  getConfig,
  nextTicketId,
  openTicket,
  getOpenTicket,
  getTicketByChannel,
  claimTicket,
  closeTicket,
} = require('../../utils/tickets');
const { generateTranscript } = require('../../utils/transcript');
const { successEmbed, infoEmbed, errorEmbed } = require('../../utils/decorations');

/**
 * Builds the Components V2 Ticket Panel matching the modern container card layout.
 * Banner is included at the top only when configured; otherwise omitted with zero blank space.
 */
function buildPanelContent(client, guild) {
  const guildId = guild?.id || null;
  const config = guildId ? getConfig(guildId) : {};
  const categories = getCategories(guildId);
  const serverName = guild?.name || 'Peace✘';
  const helpRef = config.helpChannel ? `<#${config.helpChannel}>` : '`#help`';

  const container = new ContainerBuilder().setAccentColor(config.accentColor || 0x8b5cf6);

  if (config.bannerUrl && /^https?:\/\//i.test(config.bannerUrl)) {
    container.addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(config.bannerUrl))
    );
  }

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      [
        `# ${serverName.toUpperCase()} TICKET SYSTEM`,
        '',
        '### 📋 Tickets Terms',
        `• Before opening a ticket, verify your queries in ${helpRef}`,
        '• Do not open tickets for fun. Doing so will result in a timeout/temp-ban',
        '• Please be patient with staff responses and avoid pinging more than twice',
        '',
        '### 📖 Tickets Guides',
        '• Use the buttons below to view our server rules or get a guide on how to use the ticket system.',
      ].join('\n')
    )
  );

  const rulesBtn = config.rulesUrl && /^https?:\/\//i.test(config.rulesUrl)
    ? new ButtonBuilder().setLabel('View Server Rules').setStyle(ButtonStyle.Link).setURL(config.rulesUrl)
    : new ButtonBuilder().setCustomId('ticket_rules').setLabel('View Server Rules').setStyle(ButtonStyle.Secondary);

  const guideBtn = new ButtonBuilder()
    .setCustomId('ticket_guide')
    .setLabel('Ticket Guide')
    .setStyle(ButtonStyle.Secondary);

  container.addActionRowComponents(new ActionRowBuilder().addComponents(rulesBtn, guideBtn));
  container.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent('-# Use the selection menu below to open a ticket')
  );

  const selectMenu = new StringSelectMenuBuilder()
    .setCustomId('ticket_select')
    .setPlaceholder('📁 Choose a ticket category...')
    .addOptions(
      categories.slice(0, 25).map((c) => ({
        label: c.label.slice(0, 100),
        value: c.id,
        emoji: c.emoji || '🎫',
        description: (c.description || `Open a ${c.label} ticket`).slice(0, 100),
      }))
    );

  container.addActionRowComponents(new ActionRowBuilder().addComponents(selectMenu));
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(`-# ${serverName} Ticket System`)
  );

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2,
  };
}

/**
 * Builds the ephemeral Components V2 category manager card for server owners & admins.
 */
function buildCategoryManagerContent(guild) {
  const categories = getCategories(guild?.id);
  const lines = categories.map(
    (c, idx) => `**${idx + 1}.** ${c.emoji || '🎫'} **${c.label}** — ${c.description || 'No description'}`
  );

  const container = new ContainerBuilder()
    .setAccentColor(0x5865f2)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        [
          '## 🎫 Ticket Categories Manager',
          `Customize the ticket dropdown categories for **${guild?.name || 'this server'}** (${categories.length}/25).`,
          '',
          lines.join('\n'),
        ].join('\n')
      )
    )
    .addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('ticket_cat_add').setLabel('➕ Add Category').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('ticket_cat_reset').setLabel('↺ Reset Defaults').setStyle(ButtonStyle.Secondary)
      )
    );

  if (categories.length > 1) {
    container.addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('ticket_cat_remove')
          .setPlaceholder('🗑 Select a category to remove...')
          .addOptions(
            categories.map((c) => ({
              label: `Remove: ${c.label}`.slice(0, 100),
              value: c.id,
              emoji: c.emoji || '🎫',
            }))
          )
      )
    );
  }

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
  };
}

// Permission overwrites array accepted directly by channel.create.
function overwritesFor(guildId, config, userId) {
  const list = [
    { id: guildId, deny: [PermissionFlagsBits.ViewChannel] },
    {
      id: userId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
      ],
    },
  ];
  if (config.staffRole) {
    list.push({
      id: config.staffRole,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.ManageChannels,
      ],
    });
  }
  return list;
}

// Creates the private ticket channel directly and posts the Components V2 welcome card.
async function openTicketFlow(interaction, categoryId) {
  const guildId = interaction.guild.id;
  const category = categoryOf(categoryId, guildId);
  if (!category) return;

  const config = getConfig(guildId);

  // One open ticket per user per category.
  const existing = getOpenTicket(guildId, interaction.user.id, categoryId);
  if (existing) {
    const ch = interaction.guild.channels.cache.get(existing.channelId);
    if (ch) {
      return reply(interaction, {
        embeds: [
          infoEmbed({
            title: 'Ticket Already Open',
            description: `You already have an open **${category.label}** ticket in <#${ch.id}>.`,
          }),
        ],
        ephemeral: true,
      });
    }
  }

  let parent =
    interaction.guild.channels.cache.find((c) => c.type === 4 && c.name.toLowerCase() === 'tickets') || null;
  if (!parent) {
    parent = await interaction.guild.channels
      .create({ name: 'Tickets', type: 4, reason: 'Peace✘ ticket system' })
      .catch(() => null);
  }

  const ticketId = nextTicketId(guildId);
  const number = ticketId.split('-')[1] || '0001';
  const slug = category.id.replace(/^ticket-/, '').slice(0, 20);
  const name = `ticket-${slug}-${number}`;

  const channel = await interaction.guild.channels.create({
    name,
    type: 0,
    parent: parent?.id ?? null,
    permissionOverwrites: overwritesFor(guildId, config, interaction.user.id),
    reason: `Ticket ${ticketId} opened by ${interaction.user.tag}`,
  });

  openTicket(guildId, {
    userId: interaction.user.id,
    categoryId: category.id,
    categoryLabel: category.label,
    ticketId,
    channelId: channel.id,
    createdAt: Date.now(),
    closed: false,
  });

  const staffPing = config.staffRole ? `<@&${config.staffRole}> ` : '';
  const welcomeContainer = new ContainerBuilder()
    .setAccentColor(config.accentColor || 0x8b5cf6)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        [
          `## ${category.emoji || '🎫'} ${category.label}`,
          `**Ticket ID:** \`${ticketId}\``,
          `**Opened by:** <@${interaction.user.id}>`,
          `**Type:** \`${category.label}\``,
          '',
          'Please describe your request clearly — our team will assist you shortly.',
        ].join('\n')
      )
    )
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
    .addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('ticket_claim').setLabel('🙋 Claim').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('ticket_transcript').setLabel('📄 Save Transcript').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('ticket_close').setLabel('🔒 Close Ticket').setStyle(ButtonStyle.Danger)
      )
    );

  await channel.send({
    content: `${staffPing}<@${interaction.user.id}>`,
    allowedMentions: { users: [interaction.user.id], roles: config.staffRole ? [config.staffRole] : [] },
  }).catch(() => {});

  await channel.send({
    components: [welcomeContainer],
    flags: MessageFlags.IsComponentsV2,
  });

  await reply(interaction, {
    embeds: [
      successEmbed({
        title: 'Ticket Opened',
        description: `Your **${category.label}** ticket is ready: <#${channel.id}>`,
        extra: `Ticket ${ticketId}`,
      }),
    ],
    ephemeral: true,
  });
}

function isTicketStaff(interaction, config) {
  if (isOwner(interaction.user.id, interaction.guild?.id)) return true;
  if (config.staffRole && interaction.member?.roles?.cache?.has(config.staffRole)) return true;
  return interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) === true;
}

/**
 * Builds the Components V2 transcript log card with the attached Discord-themed HTML file.
 */
function buildTranscriptLogPayload({ ticketLabel, creatorId, closedById, categoryLabel, htmlBuffer, accentColor }) {
  const fileName = `transcript-${ticketLabel}.html`;
  const attachment = new AttachmentBuilder(htmlBuffer, { name: fileName });

  const container = new ContainerBuilder()
    .setAccentColor(accentColor || 0x8b5cf6)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        [
          `### 📋 Ticket Transcript — \`${ticketLabel}\``,
          `**Creator:** ${creatorId ? `<@${creatorId}>` : '—'}`,
          `**Closed by:** <@${closedById}>`,
          `**Type:** \`${categoryLabel || 'General Support'}\``,
        ].join('\n')
      )
    )
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
    .addFileComponents(new FileBuilder().setURL(`attachment://${fileName}`));

  return {
    components: [container],
    files: [attachment],
    flags: MessageFlags.IsComponentsV2,
  };
}

async function claimTicketFlow(interaction) {
  const guild = interaction.guild;
  const channel = interaction.channel;
  const config = getConfig(guild.id);
  const ticket = getTicketByChannel(guild.id, channel.id);
  if (!ticket) {
    return reply(interaction, {
      embeds: [errorEmbed({ title: 'Not a Ticket', description: 'This command can only be used inside an open ticket.' })],
      ephemeral: true,
    });
  }
  if (!isTicketStaff(interaction, config)) {
    return reply(interaction, {
      embeds: [errorEmbed({ title: 'Permission Denied', description: 'Only ticket staff can claim this ticket.' })],
      ephemeral: true,
    });
  }
  claimTicket(guild.id, channel.id, interaction.user.id);
  return interaction.reply({
    embeds: [
      successEmbed({
        title: 'Ticket Claimed',
        description: `<@${interaction.user.id}> has claimed ticket **${ticket.ticketId}**.`,
      }),
    ],
  });
}

/**
 * Generates and dispatches the HTML transcript to the configured log channel (and optionally closes the ticket).
 */
async function saveTranscriptFlow(interaction, client, { closeAfter = false } = {}) {
  const channel = interaction.channel;
  const guild = channel?.guild || interaction.guild;
  if (!channel || !channel.isTextBased()) {
    return reply(interaction, {
      embeds: [errorEmbed({ title: 'Not a Ticket Channel', description: 'This can only be used inside a ticket channel.' })],
      ephemeral: true,
    });
  }

  const config = getConfig(guild.id);
  const ticket = getTicketByChannel(guild.id, channel.id);
  if (!ticket) {
    return reply(interaction, {
      embeds: [errorEmbed({ title: 'Not a Ticket Channel', description: 'No active ticket record found for this channel.' })],
      ephemeral: true,
    });
  }

  const ticketLabel = ticket.ticketId || channel.name;
  const isCreator = ticket.userId === interaction.user.id;
  const isStaff = isTicketStaff(interaction, config);
  if (!isCreator && !isStaff) {
    return reply(interaction, {
      embeds: [errorEmbed({ title: 'Permission Denied', description: 'Only the ticket creator or staff can perform this action.' })],
      ephemeral: true,
    });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});

  if (closeAfter) {
    await channel.permissionOverwrites.edit(guild.id, { SendMessages: false }).catch(() => {});
  }

  const html = await generateTranscript(client, channel).catch(() => null);
  const buffer = Buffer.from(html || '<html><body><p>No transcript available.</p></body></html>', 'utf8');

  const logPayload = buildTranscriptLogPayload({
    ticketLabel,
    creatorId: ticket.userId,
    closedById: interaction.user.id,
    categoryLabel: ticket.categoryLabel || categoryOf(ticket.categoryId, guild.id)?.label || 'General Support',
    htmlBuffer: buffer,
    accentColor: config.accentColor,
  });

  let sentToLog = false;
  if (config.logChannel) {
    const logChannel = guild.channels.cache.get(config.logChannel);
    if (logChannel?.isTextBased()) {
      await logChannel.send(logPayload).then(() => { sentToLog = true; }).catch(() => {});
    }
  }

  if (closeAfter) {
    await interaction.editReply({
      embeds: [
        infoEmbed({
          title: 'Closing Ticket',
          description: sentToLog
            ? `Transcript saved to <#${config.logChannel}>. Closing **${ticketLabel}**…`
            : `Closing **${ticketLabel}**… (Tip: set a transcript log channel with \`/ticket setlog\`)`,
        }),
      ],
    }).catch(() => {});
    closeTicket(guild.id, channel.id);
    await channel.delete(`Ticket ${ticketLabel} closed by ${interaction.user.tag}`).catch(() => {});
    return;
  }

  const fileName = `transcript-${ticketLabel}.html`;
  return interaction.editReply({
    content: sentToLog
      ? `✅ Transcript **${ticketLabel}** saved to <#${config.logChannel}> (attached below as well).`
      : `✅ Transcript **${ticketLabel}** generated (no log channel set — use \`/ticket setlog\` to auto-archive).`,
    files: [new AttachmentBuilder(buffer, { name: fileName })],
  });
}

async function closeTicketFlow(interaction, client) {
  return saveTranscriptFlow(interaction, client, { closeAfter: true });
}

function buildAddCategoryModal() {
  return new ModalBuilder()
    .setCustomId('ticket_cat_add_modal')
    .setTitle('Add Ticket Category')
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('cat_label')
          .setLabel('Category Name')
          .setPlaceholder('e.g. Ban Appeal, Item Lost, VIP Support')
          .setStyle(TextInputStyle.Short)
          .setMaxLength(60)
          .setRequired(true)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('cat_emoji')
          .setLabel('Emoji (optional)')
          .setPlaceholder('e.g. 🛠️ or 🚨')
          .setStyle(TextInputStyle.Short)
          .setMaxLength(16)
          .setRequired(false)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('cat_desc')
          .setLabel('Short Description (optional)')
          .setPlaceholder('Shown under the category in the dropdown')
          .setStyle(TextInputStyle.Short)
          .setMaxLength(100)
          .setRequired(false)
      )
    );
}

async function handleTicketCategoryInteraction(interaction) {
  const guild = interaction.guild;
  const allowed =
    isOwner(interaction.user.id, guild?.id) ||
    interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) === true;

  if (!allowed) {
    return reply(interaction, {
      embeds: [errorEmbed({ title: 'Permission Denied', description: 'Only Server Owner or Manage Channels admins can customize categories.' })],
      ephemeral: true,
    });
  }

  if (interaction.isButton() && interaction.customId === 'ticket_cat_add') {
    return interaction.showModal(buildAddCategoryModal());
  }

  if (interaction.isButton() && interaction.customId === 'ticket_cat_reset') {
    resetCategories(guild.id);
    return interaction.update(buildCategoryManagerContent(guild));
  }

  if (interaction.isStringSelectMenu() && interaction.customId === 'ticket_cat_remove') {
    const res = removeCategory(guild.id, interaction.values[0]);
    if (!res.ok) {
      return reply(interaction, {
        embeds: [errorEmbed({ title: 'Cannot Remove Category', description: res.error })],
        ephemeral: true,
      });
    }
    return interaction.update(buildCategoryManagerContent(guild));
  }

  if (interaction.isModalSubmit() && interaction.customId === 'ticket_cat_add_modal') {
    const label = interaction.fields.getTextInputValue('cat_label');
    const emoji = interaction.fields.getTextInputValue('cat_emoji');
    const description = interaction.fields.getTextInputValue('cat_desc');
    const res = addCategory(guild.id, { label, emoji, description });
    if (!res.ok) {
      return reply(interaction, {
        embeds: [errorEmbed({ title: 'Cannot Add Category', description: res.error })],
        ephemeral: true,
      });
    }
    return interaction.update(buildCategoryManagerContent(guild)).catch(() =>
      interaction.reply(buildCategoryManagerContent(guild))
    );
  }
}

module.exports = {
  buildPanelContent,
  buildCategoryManagerContent,
  buildTranscriptLogPayload,
  openTicketFlow,
  claimTicketFlow,
  saveTranscriptFlow,
  closeTicketFlow,
  handleTicketCategoryInteraction,
  isTicketStaff,
};
