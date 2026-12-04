/*
 * Peace✘ - Discord Bot
 * Developed by Smith.Code
 *
 * /set trap <channel> — Configures a Zero-Trust Scam Honeypot Trap channel.
 * Accessible to Server Owner, Bot Owner, and Members with Administrator permission.
 */

const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const { get } = require('../../utils/settings');
const { successEmbed, warningEmbed, commandEmbed } = require('../../utils/decorations');
const { setupTrapChannel, disableTrapChannel } = require('../../security/trap');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('set')
    .setDescription('Configure server security utilities')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub
        .setName('trap')
        .setDescription('Set a text channel as a Scam Honeypot Trap (auto-1-day timeout on any message)')
        .addChannelOption((o) =>
          o
            .setName('channel')
            .setDescription('Text channel to turn into a security trap')
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
            .setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('untrap')
        .setDescription('Disable the security honeypot trap channel')
    )
    .addSubcommand((sub) =>
      sub
        .setName('trap_info')
        .setDescription('View the current security trap channel configuration')
    ),

  async execute(interaction, client) {
    if (!interaction.guild) {
      return interaction.reply({
        embeds: [warningEmbed({ description: 'This command can only be used inside a server.' })],
        flags: MessageFlags.Ephemeral,
      });
    }

    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guild.id;

    if (sub === 'trap') {
      const channel = interaction.options.getChannel('channel');
      if (!channel?.isTextBased?.()) {
        return interaction.reply({
          embeds: [warningEmbed({ description: 'Please choose a valid text channel for the security trap.' })],
          flags: MessageFlags.Ephemeral,
        });
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      try {
        await setupTrapChannel(client || interaction.client, interaction.guild, channel, interaction.user);

        return interaction.editReply({
          embeds: [
            successEmbed({
              title: 'Security Trap Armed',
              description:
                `<a:correct:1550504846199758928> **Honeypot Trap active in <#${channel.id}>!**\n\n` +
                `> <a:warning:1550504965955653723> **Auto-Penalty:** Any member sending text, links, images, GIFs, videos, or audio there gets an instant **1-Day Timeout** + message delete.\n` +
                `> <a:DMsend:1550504853078409326> **Dual Alerts:** Both **you (Server Owner)** and the **trapped user** receive DM cards.\n` +
                `> <:target:1550504952349196479> **Revive Me Button:** Posted in <#${channel.id}> & in the user's DM with anti-bot verification.`,
            }),
          ],
        });
      } catch (err) {
        return interaction.editReply({
          embeds: [
            warningEmbed({
              description: `Could not post trap warning in <#${channel.id}>: \`${err.message}\`\nMake sure I have **Send Messages** and **Embed Links** permissions there.`,
            }),
          ],
        });
      }
    }

    if (sub === 'untrap') {
      disableTrapChannel(guildId);
      return interaction.reply({
        embeds: [
          commandEmbed({
            title: 'Security Trap Disabled',
            description: '<a:correct:1550504846199758928> The security trap channel has been turned off.',
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === 'trap_info') {
      const cfg = get(guildId, 'trap') || {};
      const trappedCount = Object.keys(cfg.trappedUsers || {}).length;
      return interaction.reply({
        embeds: [
          commandEmbed({
            title: 'Security Trap Configuration',
            description:
              `**Status:** ${cfg.enabled ? '🟢 Active' : '🔴 Disabled'}\n` +
              `**Trap Channel:** ${cfg.channelId ? `<#${cfg.channelId}>` : '*Not configured (use `/set trap`)*'}\n` +
              `**Active Trapped Users:** \`${trappedCount}\``,
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
