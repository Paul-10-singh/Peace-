/*
 * Peace✘ - Discord Bot
 * Developed by Smith.Code
 */
const { SlashCommandBuilder, PermissionFlagsBits, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { reply } = require('../../utils/helpers');
const { isOwner } = require('../../utils/owners');
const { updateConfig, setLogChannel, getConfig } = require('../../utils/tickets');
const {
  buildPanelContent,
  buildCategoryManagerContent,
  saveTranscriptFlow,
  closeTicketFlow,
} = require('./ticketpanel');
const { successEmbed, infoEmbed, errorEmbed } = require('../../utils/decorations');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ticket')
    .setDescription('Setup and manage the ticket support system')
    .addSubcommand((s) =>
      s
        .setName('setup')
        .setDescription('Configure ticket staff role, help channel, rules link, banner & prefix')
        .addRoleOption((o) => o.setName('role').setDescription('The staff role that can manage all tickets').setRequired(true))
        .addChannelOption((o) => o.setName('help_channel').setDescription('Channel mentioned in Ticket Terms (optional)').setRequired(false))
        .addStringOption((o) => o.setName('rules_url').setDescription('Link for the View Server Rules button (optional)').setRequired(false))
        .addStringOption((o) => o.setName('banner').setDescription('Banner image URL for panel top (optional, "none" to clear)').setRequired(false))
        .addStringOption((o) => o.setName('prefix').setDescription('Ticket ID prefix, e.g. PX or VGRP (optional)').setRequired(false))
    )
    .addSubcommand((s) =>
      s.setName('categories').setDescription('Customize ticket dropdown categories for this server')
    )
    .addSubcommand((s) =>
      s
        .setName('setlog')
        .setDescription('Set the transcript log channel')
        .addChannelOption((o) => o.setName('channel').setDescription('The log channel').setRequired(true))
    )
    .addSubcommand((s) =>
      s
        .setName('panel')
        .setDescription('Post the Components V2 ticket panel in a channel')
        .addChannelOption((o) => o.setName('channel').setDescription('Channel to post the panel in').setRequired(true))
    )
    .addSubcommand((s) =>
      s.setName('transcript').setDescription('Save and export the current ticket transcript without closing')
    )
    .addSubcommand((s) => s.setName('close').setDescription('Close the current ticket and save a transcript')),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'close') {
      return closeTicketFlow(interaction, interaction.client);
    }
    if (sub === 'transcript') {
      return saveTranscriptFlow(interaction, interaction.client, { closeAfter: false });
    }

    // Config subcommands: owner + Manage Channels only.
    const allowed =
      isOwner(interaction.user.id, interaction.guild?.id) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) === true;
    if (!allowed) {
      return reply(interaction, {
        embeds: [errorEmbed({ title: 'Permission Denied', description: 'You need the **Manage Channels** permission to configure tickets.' })],
        ephemeral: true,
      });
    }

    if (sub === 'categories') {
      return interaction.reply(buildCategoryManagerContent(interaction.guild));
    }

    if (sub === 'setup') {
      const role = interaction.options.getRole('role');
      const helpChannel = interaction.options.getChannel('help_channel');
      const rulesUrl = interaction.options.getString('rules_url');
      const bannerRaw = interaction.options.getString('banner');
      const prefixRaw = interaction.options.getString('prefix');

      const patch = { staffRole: role.id };
      if (helpChannel) patch.helpChannel = helpChannel.id;
      if (rulesUrl) patch.rulesUrl = /^https?:\/\//i.test(rulesUrl.trim()) ? rulesUrl.trim() : null;
      if (bannerRaw !== null) {
        patch.bannerUrl = /^none$/i.test(bannerRaw.trim()) ? null : (/^https?:\/\//i.test(bannerRaw.trim()) ? bannerRaw.trim() : null);
      }
      if (prefixRaw) {
        const cleanPrefix = prefixRaw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
        if (cleanPrefix) patch.prefix = cleanPrefix;
      }

      const cfg = updateConfig(interaction.guild.id, patch);
      const summary = [
        `**Staff Role:** <@&${cfg.staffRole}>`,
        `**Help Channel:** ${cfg.helpChannel ? `<#${cfg.helpChannel}>` : '`#help` (default)'}`,
        `**Rules Button:** ${cfg.rulesUrl ? `[Custom Link](${cfg.rulesUrl})` : 'Built-in Rules Card'}`,
        `**Banner:** ${cfg.bannerUrl ? 'Custom Banner Set' : 'None (omitted cleanly)'}`,
        `**Ticket Prefix:** \`${cfg.prefix || 'PX'}\``,
      ].join('\n');

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('ticket_cat_open')
          .setLabel('⚙️ Customize Categories')
          .setStyle(ButtonStyle.Primary)
      );

      return reply(interaction, {
        embeds: [
          successEmbed({
            title: 'Ticket System Configured',
            description: summary,
            extra: `Use /ticket categories or click below to edit dropdown options`,
          }),
        ],
        components: [row],
        ephemeral: true,
      });
    }

    if (sub === 'setlog') {
      const channel = interaction.options.getChannel('channel');
      if (!channel.isTextBased()) {
        return reply(interaction, {
          embeds: [errorEmbed({ title: 'Invalid Channel', description: 'Please pick a text channel.' })],
          ephemeral: true,
        });
      }
      setLogChannel(interaction.guild.id, channel.id);
      return reply(interaction, {
        embeds: [
          successEmbed({
            title: 'Log Channel Set',
            description: `Transcript log channel set to <#${channel.id}>.`,
            extra: `By ${interaction.user.tag}`,
          }),
        ],
        ephemeral: true,
      });
    }

    // sub === 'panel'
    const channel = interaction.options.getChannel('channel');
    if (!channel.isTextBased()) {
      return reply(interaction, {
        embeds: [errorEmbed({ title: 'Invalid Channel', description: 'Please pick a text channel.' })],
        ephemeral: true,
      });
    }
    const content = buildPanelContent(interaction.client, interaction.guild);
    await channel.send(content);
    const cfg = getConfig(interaction.guild.id);
    return reply(interaction, {
      embeds: [
        infoEmbed({
          title: 'Panel Posted',
          description: `Components V2 ticket panel posted in <#${channel.id}>.${cfg.logChannel ? '' : '\nTip: Set a transcript log channel with `/ticket setlog`.'}`,
          extra: `By ${interaction.user.tag}`,
        }),
      ],
      ephemeral: true,
    });
  },
};
