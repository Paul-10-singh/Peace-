/*
 * Peace✘ - Discord Bot
 * Developed by Smith.Code
 *
 * Anti-Bot Protection & Bot Whitelisting Command.
 * Root command: /antibot (Consumes exactly 1 Slash Command space).
 */

const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require('discord.js');
const { openPanel } = require('../../utils/securityPanel');
const {
  isBotWhitelisted,
  listWhitelistedBots,
  whitelistBot,
  unwhitelistBot,
  getAdminStrikes,
  clearAdminStrikes,
} = require('../../security/antiBot');
const { successEmbed, errorEmbed, infoEmbed } = require('../../utils/decorations');
const { isOwner } = require('../../utils/owners');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('antibot')
    .setDescription('Zero-Trust Anti-Bot protection & bot whitelisting')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub
        .setName('panel')
        .setDescription('Open the interactive Anti-Bot control dashboard')
    )
    .addSubcommand((sub) =>
      sub
        .setName('add')
        .setDescription('Whitelist a bot ID so administrators can add it to the server')
        .addStringOption((opt) =>
          opt
            .setName('bot')
            .setDescription('The Bot ID (Application ID) to whitelist')
            .setRequired(true)
        )
        .addStringOption((opt) =>
          opt
            .setName('reason')
            .setDescription('Reason or purpose for whitelisting this bot (optional)')
            .setRequired(false)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('remove')
        .setDescription('Remove a bot ID from the whitelist')
        .addStringOption((opt) =>
          opt
            .setName('bot')
            .setDescription('The Bot ID to remove from whitelist')
            .setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('list')
        .setDescription('List all whitelisted bots approved for this server')
    )
    .addSubcommand((sub) =>
      sub
        .setName('strikes')
        .setDescription('View or reset admin strikes for unapproved bot additions')
        .addUserOption((opt) =>
          opt
            .setName('admin')
            .setDescription('Check strikes for a specific administrator (optional)')
            .setRequired(false)
        )
        .addBooleanOption((opt) =>
          opt
            .setName('reset')
            .setDescription('Set to true to clear strikes for this admin or all admins')
            .setRequired(false)
        )
    ),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({
        embeds: [errorEmbed({ description: 'This command can only be used inside a server.' })],
        flags: MessageFlags.Ephemeral,
      });
    }

    const sub = interaction.options.getSubcommand?.(false) || 'panel';

    // ── Subcommand: PANEL (or default) ─────────────────────────────────────────
    if (sub === 'panel') {
      return openPanel(interaction, 'antiBot');
    }

    // ── Subcommand: LIST ───────────────────────────────────────────────────────
    if (sub === 'list') {
      const bots = listWhitelistedBots(interaction.guild.id);
      if (!bots.length) {
        return interaction.reply({
          embeds: [
            infoEmbed({
              title: 'Whitelisted Bots (0)',
              description:
                'No bots are currently whitelisted for this server.\n\n' +
                '💡 **How to whitelist:**\n' +
                '• Use `/antibot add bot: <bot_id> [reason: ...]`\n' +
                '• Or click **➕ Whitelist Bot** in `/antibot panel`.\n\n' +
                'ℹ️ *Server Owner can add any bot freely without whitelisting.*',
            }),
          ],
          components: [
            new ActionRowBuilder().addComponents(
              new ButtonBuilder()
                .setCustomId('sec:open:antiBot')
                .setLabel('Open Anti-Bot Panel')
                .setStyle(ButtonStyle.Primary)
            ),
          ],
          flags: MessageFlags.Ephemeral,
        });
      }

      const lines = bots.slice(0, 25).map((b, i) => {
        const timeStr = b.addedAt ? `<t:${Math.floor(b.addedAt / 1000)}:R>` : '';
        return `**#${i + 1}** · **${b.name || 'Bot'}** (\`${b.id}\`)\n> By: <@${b.addedBy}> ${timeStr}${b.reason ? ` · *${b.reason}*` : ''}`;
      });

      return interaction.reply({
        embeds: [
          infoEmbed({
            title: `Whitelisted Bots (${bots.length})`,
            description:
              `🛡️ **Pre-Approved Bots Allowed to Join:** \`${bots.length}\`\n\n` +
              lines.join('\n\n') +
              (bots.length > 25 ? `\n\n*...and ${bots.length - 25} more. Open panel to manage.*` : ''),
          }),
        ],
        components: [
          new ActionRowBuilder().addComponents(
            new ButtonBuilder()
              .setCustomId('sec:open:antiBot')
              .setLabel('Open Anti-Bot Panel')
              .setStyle(ButtonStyle.Primary)
          ),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    // ── Subcommand: ADD ────────────────────────────────────────────────────────
    if (sub === 'add') {
      const rawInput = interaction.options.getString('bot')?.trim() || '';
      const botIdMatch = rawInput.match(/\d{17,20}/);
      const botId = botIdMatch ? botIdMatch[0] : null;
      const reason = interaction.options.getString('reason')?.trim() || null;

      if (!botId) {
        return interaction.reply({
          embeds: [
            errorEmbed({
              description: 'Please provide a valid **17-20 digit Bot ID** (Application ID).',
            }),
          ],
          flags: MessageFlags.Ephemeral,
        });
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      try {
        const botUser = await interaction.client.users.fetch(botId).catch(() => null);
        if (!botUser) {
          return interaction.editReply({
            embeds: [
              errorEmbed({
                description: `Could not find any Discord user or bot with ID \`${botId}\`. Please check the ID and try again.`,
              }),
            ],
          });
        }

        const { alreadyWhitelisted } = await whitelistBot(
          interaction.client,
          interaction.guild,
          botUser,
          interaction.user,
          reason
        );

        return interaction.editReply({
          embeds: [
            successEmbed({
              title: alreadyWhitelisted ? 'Bot Already Whitelisted' : 'Bot Whitelisted Successfully',
              description:
                `**Bot:** **${botUser.tag || botUser.username}** (\`${botUser.id}\`)\n` +
                `**Whitelisted By:** <@${interaction.user.id}>\n` +
                (reason ? `**Reason:** \`${reason}\`\n\n` : '\n') +
                '🛡️ **Server Owner Notified:** A clean Markdown Card DM has been sent to the Server Owner.\n' +
                'Administrators can now safely invite this bot to the server without triggering anti-bot defense.',
            }),
          ],
        });
      } catch (err) {
        return interaction.editReply({
          embeds: [errorEmbed({ description: `Failed to whitelist bot: ${err.message}` })],
        });
      }
    }

    // ── Subcommand: REMOVE ─────────────────────────────────────────────────────
    if (sub === 'remove') {
      const rawInput = interaction.options.getString('bot')?.trim() || '';
      const botIdMatch = rawInput.match(/\d{17,20}/);
      const botId = botIdMatch ? botIdMatch[0] : null;

      if (!botId) {
        return interaction.reply({
          embeds: [
            errorEmbed({
              description: 'Please provide the **Bot ID** to remove from the whitelist.',
            }),
          ],
          flags: MessageFlags.Ephemeral,
        });
      }

      const ok = unwhitelistBot(interaction.guild.id, botId);
      if (!ok) {
        return interaction.reply({
          embeds: [
            errorEmbed({
              description: `Bot with ID \`${botId}\` was not found in the whitelist. Run \`/antibot list\` to see approved bots.`,
            }),
          ],
          flags: MessageFlags.Ephemeral,
        });
      }

      return interaction.reply({
        embeds: [
          successEmbed({
            title: 'Bot Removed from Whitelist',
            description: `Successfully removed bot \`${botId}\` from the whitelist. If added now, it will be automatically kicked.`,
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    // ── Subcommand: STRIKES ────────────────────────────────────────────────────
    if (sub === 'strikes') {
      const targetAdmin = interaction.options.getUser('admin');
      const reset = interaction.options.getBoolean('reset') || false;

      if (reset) {
        clearAdminStrikes(interaction.guild.id, targetAdmin?.id || null);
        return interaction.reply({
          embeds: [
            successEmbed({
              title: 'Strikes Reset',
              description: targetAdmin
                ? `Cleared all anti-bot strikes for <@${targetAdmin.id}>.`
                : 'Cleared all administrator anti-bot strikes across the server.',
            }),
          ],
          flags: MessageFlags.Ephemeral,
        });
      }

      if (targetAdmin) {
        const count = getAdminStrikes(interaction.guild.id, targetAdmin.id);
        return interaction.reply({
          embeds: [
            infoEmbed({
              title: `Anti-Bot Strikes — ${targetAdmin.tag || targetAdmin.username}`,
              description:
                `**Administrator:** <@${targetAdmin.id}>\n` +
                `**Strikes Incurred:** **${count}/3**\n` +
                (count >= 3
                  ? '🚨 **Threshold Exceeded:** User reached 3 strikes and was kicked.'
                  : count > 0
                  ? '⚠️ **Active Warning Status:** 1 more strike before kick.'
                  : '🟢 **Clean Record:** No unauthorized bot additions.'),
            }),
          ],
          flags: MessageFlags.Ephemeral,
        });
      }

      const cfg = require('../../utils/settings').get(interaction.guild.id, 'security') || {};
      const strikes = cfg.antiBot?.strikes || {};
      const entries = Object.entries(strikes);

      if (!entries.length) {
        return interaction.reply({
          embeds: [
            infoEmbed({
              title: 'Administrator Anti-Bot Strikes (0)',
              description: '🟢 All administrators have a clean record. No strikes recorded.',
            }),
          ],
          flags: MessageFlags.Ephemeral,
        });
      }

      const lines = entries.map(([adminId, data]) => {
        const count = data.count || 0;
        const timeStr = data.lastAt ? `<t:${Math.floor(data.lastAt / 1000)}:R>` : '';
        return `• <@${adminId}> (\`${adminId}\`): **${count}/3 strikes** ${timeStr}`;
      });

      return interaction.reply({
        embeds: [
          infoEmbed({
            title: `Administrator Anti-Bot Strikes (${entries.length})`,
            description: lines.join('\n'),
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    return openPanel(interaction, 'antiBot');
  },
};
