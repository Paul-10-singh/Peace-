/*
 * Peace✘ - Discord Bot
 * Developed by Smith.Code
 */
const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const { reply } = require('../../utils/helpers');
const { isOwner } = require('../../utils/owners');
const { openPanel } = require('../../utils/securityPanel');
const {
  ANTINUKE_MODULES,
  getAntiNukeConfig,
  saveAntiNukeConfig,
  toggleModule,
} = require('../../security/antiNukeConfig');
const { successEmbed, warningEmbed, errorEmbed } = require('../../utils/decorations');

const MODULE_CHOICES = ANTINUKE_MODULES.map((m) => ({ name: m.label, value: m.key }));

function isAuthorized(interaction) {
  return (
    interaction.guild?.ownerId === interaction.user.id ||
    isOwner(interaction.user.id, interaction.guild?.id)
  );
}

function buildStatusDescription(guild, cfg) {
  const lines = ANTINUKE_MODULES.map((m) => {
    const on = cfg.modules[m.key] !== false;
    return `**${m.label}:** ${on ? '✅' : '❌'}`;
  });
  const wlUsersCount = cfg.whitelistUsers.length;
  const wlRolesText = cfg.whitelistRoles.length
    ? cfg.whitelistRoles.map((r) => `<@&${r}>`).join(', ')
    : 'None';

  return [
    `**${guild.name} Security Settings** ⚠️`,
    'Move my role to the top of roles for instant protection.',
    '',
    '**Modules:**',
    lines.join('\n'),
    '',
    `**Whitelisted Roles:** ${wlRolesText}`,
    `**Whitelisted Users:** ${wlUsersCount}`,
    `**Auto Recovery:** ${cfg.enabled ? '✅' : '❌'}`,
    `**Punishment:** \`${String(cfg.punishment || 'ban').toUpperCase()}\``,
  ].join('\n');
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('antinuke')
    .setDescription('Fast Anti-Nuke protection: enable, disable, toggle modules, punishment & recover')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((s) =>
      s.setName('enable').setDescription('Enable Anti-Nuke protection for this server (Owner / Extra Owners)')
    )
    .addSubcommand((s) =>
      s.setName('disable').setDescription('Disable Anti-Nuke protection for this server (Owner / Extra Owners)')
    )
    .addSubcommand((s) =>
      s.setName('show').setDescription('Show current Anti-Nuke configuration and module statuses')
    )
    .addSubcommand((s) =>
      s
        .setName('toggle')
        .setDescription('Enable or disable a specific Anti-Nuke protection module')
        .addStringOption((o) =>
          o
            .setName('module')
            .setDescription('The Anti-Nuke module to toggle')
            .setRequired(true)
            .addChoices(...MODULE_CHOICES)
        )
    )
    .addSubcommand((s) =>
      s
        .setName('punishment')
        .setDescription('Set the Anti-Nuke punishment for unauthorized actions')
        .addStringOption((o) =>
          o
            .setName('type')
            .setDescription('Punishment type')
            .setRequired(true)
            .addChoices(
              { name: 'Ban', value: 'ban' },
              { name: 'Kick', value: 'kick' },
              { name: 'None (Log Only)', value: 'none' }
            )
        )
    )
    .addSubcommand((s) =>
      s.setName('recover').setDescription('Delete spam-created "rules" and "moderator-only" channels')
    )
    .addSubcommand((s) =>
      s.setName('panel').setDescription('Open the interactive Anti-Nuke Security Panel')
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand(false) || 'panel';

    if (sub === 'panel') {
      return openPanel(interaction, 'antiNuke');
    }

    if (sub === 'recover') {
      let deleted = 0;
      for (const ch of interaction.guild.channels.cache.values()) {
        if (ch.name === 'rules' || ch.name === 'moderator-only') {
          await ch.delete('Anti-Nuke recover cleanup').then(() => { deleted += 1; }).catch(() => {});
        }
      }
      return reply(interaction, {
        embeds: [
          successEmbed({
            title: 'Anti-Nuke Recover',
            description: `✅ Deleted **${deleted}** channel(s) named \`rules\` or \`moderator-only\`.`,
          }),
        ],
      });
    }

    if (sub === 'show') {
      const cfg = getAntiNukeConfig(interaction.guild.id);
      if (!cfg.enabled) {
        return reply(interaction, {
          embeds: [
            warningEmbed({
              title: `${interaction.guild.name} Security Settings`,
              description: 'Anti-Nuke is currently **Disabled** ❌.\n> Run `/antinuke enable` to turn it on.',
            }),
          ],
        });
      }
      return reply(interaction, {
        embeds: [
          new EmbedBuilder()
            .setColor(0x2f3136)
            .setDescription(buildStatusDescription(interaction.guild, cfg))
            .setFooter({ text: `Current Punishment: ${String(cfg.punishment || 'ban').toUpperCase()}` }),
        ],
      });
    }

    // Owner / Extra Owner only for enable, disable, toggle, punishment
    if (!isAuthorized(interaction)) {
      return reply(interaction, {
        embeds: [
          errorEmbed({
            title: 'Permission Denied',
            description: '⚠️ Only the **Server Owner** or **Extra Owners** can run this command.',
          }),
        ],
        ephemeral: true,
      });
    }

    if (sub === 'enable') {
      const current = getAntiNukeConfig(interaction.guild.id);
      if (current.enabled) {
        return reply(interaction, {
          embeds: [
            warningEmbed({
              title: `${interaction.guild.name} Security Settings`,
              description: 'Anti-Nuke is **already Enabled** ✅.\n> To disable, use `/antinuke disable`.',
            }),
          ],
        });
      }
      const next = saveAntiNukeConfig(interaction.guild.id, { enabled: true });
      return reply(interaction, {
        embeds: [
          new EmbedBuilder()
            .setColor(0x2f3136)
            .setDescription(buildStatusDescription(interaction.guild, next))
            .addFields({
              name: 'Other Settings',
              value: 'Change punishment anytime with `/antinuke punishment type:<ban|kick|none>`.\nToggle modules individually with `/antinuke toggle`.',
            })
            .setFooter({ text: `Current punishment type is ${next.punishment}` }),
        ],
      });
    }

    if (sub === 'disable') {
      const current = getAntiNukeConfig(interaction.guild.id);
      if (!current.enabled) {
        return reply(interaction, {
          embeds: [
            warningEmbed({
              title: `${interaction.guild.name} Security Settings`,
              description: 'Anti-Nuke is **already Disabled** ❌.\n> To enable, use `/antinuke enable`.',
            }),
          ],
        });
      }
      saveAntiNukeConfig(interaction.guild.id, { enabled: false });
      return reply(interaction, {
        embeds: [
          successEmbed({
            title: `${interaction.guild.name} Security Settings`,
            description: 'Successfully **Disabled** Anti-Nuke security settings ❌.\n> Use `/antinuke enable` to turn it back on.',
          }),
        ],
      });
    }

    if (sub === 'toggle') {
      const modKey = interaction.options.getString('module', true);
      const res = toggleModule(interaction.guild.id, modKey);
      if (!res.ok) {
        return reply(interaction, {
          embeds: [errorEmbed({ title: 'Invalid Module', description: res.error })],
          ephemeral: true,
        });
      }
      return reply(interaction, {
        embeds: [
          successEmbed({
            title: 'Anti-Nuke Module Updated',
            description: `✅ **${res.module.label}** is now **${res.enabled ? 'Enabled' : 'Disabled'}** for **${interaction.guild.name}**.`,
          }),
        ],
      });
    }

    if (sub === 'punishment') {
      const type = interaction.options.getString('type', true);
      saveAntiNukeConfig(interaction.guild.id, { punishment: type });
      return reply(interaction, {
        embeds: [
          successEmbed({
            title: 'Punishment Updated',
            description: `✅ Successfully changed Anti-Nuke punishment to **${type.toUpperCase()}** for **${interaction.guild.name}**.`,
          }),
        ],
      });
    }
  },
};
