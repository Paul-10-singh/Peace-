/*
 * Peace✘ - Discord Bot
 * Developed by Smith.Code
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
const { successEmbed, errorEmbed, infoEmbed } = require('../../utils/decorations');
const { get } = require('../../utils/settings');
const { isBotOwner } = require('../../utils/owners');
const imageGuard = require('../../security/intel/imageGuard');

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp|avif)(\?|#|$)/i;

module.exports = {
  data: new SlashCommandBuilder()
    .setName('scamdetect')
    .setDescription('Configure scam image detection, block scam templates, or view list')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub
        .setName('add')
        .setDescription('Block a scam image by file upload or image URL')
        .addAttachmentOption((o) =>
          o.setName('image').setDescription('Upload the scam image file').setRequired(false)
        )
        .addStringOption((o) =>
          o.setName('url').setDescription('Direct image URL to block').setRequired(false)
        )
        .addStringOption((o) =>
          o.setName('reason').setDescription('Reason or label for blocking this scam image (e.g. Fake Nitro)').setRequired(false).setMaxLength(80)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('list')
        .setDescription('List all blocked scam images in this server')
    )
    .addSubcommand((sub) =>
      sub
        .setName('remove')
        .setDescription('Unblock a scam image by its ID')
        .addIntegerOption((o) =>
          o.setName('id').setDescription('The ID of the blocked image to remove').setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('panel')
        .setDescription('Open the interactive Scam Detect dashboard panel')
    ),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({
        embeds: [errorEmbed({ description: 'This command can only be used inside a server.' })],
        flags: MessageFlags.Ephemeral,
      });
    }

    const sub = interaction.options.getSubcommand?.(false) || null;

    const isServerOwner = interaction.guild.ownerId
      ? interaction.guild.ownerId === interaction.user?.id
      : Boolean(interaction.user?.id === 'OWNER');
    const isGlobalBotOwner = isBotOwner(interaction.user?.id);
    const canManageScam = isServerOwner || isGlobalBotOwner;

    // Subcommands 'add', 'remove', and 'panel' (or default add/panel) are RESTRICTED strictly to Server Owner & Bot Owners!
    if (sub !== 'list' && !canManageScam) {
      return interaction.reply({
        embeds: [
          errorEmbed({
            description: '⛔ **Access Denied:** Only the **Server Owner** and **Bot Owners** can add, remove, or configure scam detection.',
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    // ── Subcommand: LIST ──────────────────────────────────────────────────────
    if (sub === 'list') {
      const imgs = imageGuard.list(interaction.guild.id);
      if (!imgs || imgs.length === 0) {
        return interaction.reply({
          embeds: [
            infoEmbed({
              title: 'Blocked Scam Images (0)',
              description:
                'No scam images have been blocked yet in this server.\n\n' +
                '💡 **How to block:**\n' +
                '• Use `/scamdetect add image: [upload] reason: [label]`\n' +
                '• Use `/scamdetect add url: [link] reason: [label]`\n' +
                '• Or run `/scamdetect panel` for the interactive dashboard.',
            }),
          ],
          flags: MessageFlags.Ephemeral,
        });
      }

      const lines = imgs.slice(0, 15).map((img) => {
        const tag = img.label ? `**${img.label}**` : '*No Reason Provided*';
        const hits = img.hits || 0;
        const timeStr = img.created_at ? `<t:${Math.floor(img.created_at / 1000)}:R>` : 'Unknown';
        const mode = img.low_var ? '`Exact SHA-256 only`' : '`Visual dHash (Perceptual)`';
        return `**#${img.id}** · ${tag}\n> • Hash: \`${img.sha256.slice(0, 12)}...\` · Mode: ${mode}\n> • Blocked: **${hits}** hits · Added: ${timeStr}`;
      });

      const totalHits = imgs.reduce((sum, img) => sum + (img.hits || 0), 0);
      const desc =
        `🛡️ **Active Blocked Scam Templates:** \`${imgs.length}\`\n` +
        `🚫 **Total Scams Stopped:** \`${totalHits}\`\n\n` +
        lines.join('\n\n') +
        (imgs.length > 15 ? `\n\n*...and ${imgs.length - 15} more. Open panel to manage all.*` : '');

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('sec:nav:scamDetect')
          .setLabel('Open Scam Panel')
          .setStyle(ButtonStyle.Primary)
      );

      return interaction.reply({
        embeds: [
          infoEmbed({
            title: `Blocked Scam Images (${imgs.length})`,
            description: desc,
          }),
        ],
        components: [row],
        flags: MessageFlags.Ephemeral,
      });
    }

    // ── Subcommand: REMOVE ────────────────────────────────────────────────────
    if (sub === 'remove') {
      const id = interaction.options.getInteger?.('id') ?? interaction.options.getString?.('id');
      if (!id) {
        return interaction.reply({
          embeds: [errorEmbed({ description: 'Please provide the **ID** of the blocked image to remove. (Check `/scamdetect list`)' })],
          flags: MessageFlags.Ephemeral,
        });
      }

      const ok = imageGuard.remove(interaction.guild.id, id);
      if (!ok) {
        return interaction.reply({
          embeds: [errorEmbed({ description: `No blocked scam image found with ID \`#${id}\`. Run \`/scamdetect list\` to view all.` })],
          flags: MessageFlags.Ephemeral,
        });
      }

      return interaction.reply({
        embeds: [
          successEmbed({
            title: 'Scam Image Unblocked',
            description: `Successfully removed blocked scam image **#${id}**. It will no longer be auto-blocked.`,
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    // ── Subcommand: PANEL ─────────────────────────────────────────────────────
    if (sub === 'panel') {
      return openPanel(interaction, 'scamDetect');
    }

    // ── Subcommand: ADD or Fallback Root ──────────────────────────────────────
    const attachment = interaction.options.getAttachment?.('image');
    const url = interaction.options.getString?.('url')?.trim() || null;
    const reason =
      (interaction.options.getString?.('reason') || interaction.options.getString?.('label'))?.trim() || null;

    if (!attachment && !url) {
      if (reason && sub === 'add') {
        return interaction.reply({
          embeds: [errorEmbed({ description: 'Please upload an **image** file or provide an image **url** to block.' })],
          flags: MessageFlags.Ephemeral,
        });
      }
      return openPanel(interaction, 'scamDetect');
    }

    if (attachment) {
      const ct = (attachment.contentType || '').toLowerCase();
      const isImage =
        ct.startsWith('image/') ||
        ((!ct || ct === 'application/octet-stream') && IMAGE_EXT_RE.test(attachment.name || attachment.url || '')) ||
        (!ct && typeof attachment.width === 'number' && attachment.width > 0);
      if (!isImage) {
        return interaction.reply({
          embeds: [errorEmbed({ description: 'Unsupported file type. Please upload an image (PNG, JPG, WEBP, GIF, BMP, AVIF).' })],
          flags: MessageFlags.Ephemeral,
        });
      }
    }

    const targetUrl = attachment ? attachment.url : url;
    const finalLabel = reason || attachment?.name || null;

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const { entry, alreadyExists } = await imageGuard.blockFromUrl(interaction.guild.id, targetUrl, {
        label: finalLabel,
        addedBy: interaction.user.id,
      });

      const cfg = get(interaction.guild.id, 'security');
      const notes = [];
      if (entry.low_var) {
        notes.push('Low-detail/solid image detected — exact **SHA-256** matching only (visual dHash skipped to avoid false positives).');
      }
      if (!cfg.enabled) {
        notes.push('Master Security is currently **OFF** — enable it in `/security` so chat images are scanned.');
      } else if (cfg.antiLink?.blockScam === false) {
        notes.push('Scam Detect is currently **OFF** — turn it ON in `/scamdetect` so chat images are scanned.');
      }

      return interaction.editReply({
        embeds: [
          successEmbed({
            title: alreadyExists ? 'Image Already Blocked' : 'Scam Image Blocked',
            description:
              `**ID:** \`#${entry.id}\`${entry.label ? ` · **Reason:** ${entry.label}` : ''}\n` +
              `**SHA-256:** \`${entry.sha256.slice(0, 16)}...\`\n` +
              `**dHash (64-bit):** \`${entry.dhash}\`\n\n` +
              '🛡️ **Protection Active:** Anyone posting this image, a re-uploaded copy, or a resized/recompressed variant will be **automatically deleted & blocked** even if they change URLs!\n\n' +
              '*Use `/scamdetect list` to view all blocked scam templates.*' +
              (notes.length ? `\n\n> ${notes.join('\n> ')}` : ''),
          }),
        ],
      });
    } catch (err) {
      return interaction.editReply({
        embeds: [errorEmbed({ description: `Could not block image: ${err.message}` })],
      });
    }
  },
};
