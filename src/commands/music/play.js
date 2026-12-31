/*
 * Peace✘ - Music Command: /play
 * Developed by Smith.Code
 */
const crypto = require('crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const { Playlist } = require('distube');
const { reply } = require('../../utils/helpers');
const { errorEmbed, infoEmbed, warningEmbed } = require('../../utils/decorations');
const { get: getSetting } = require('../../utils/settings');
const { destroyConnection } = require('../../utils/voice247');
const { playTrackWithFallback } = require('../../music/player');

const pendingMoveRequests = new Map();

function buildAddedEmbed(resolved, userId) {
  const isPlaylist = resolved instanceof Playlist || Array.isArray(resolved?.songs);
  const songTitle = (resolved?.name ? String(resolved.name).slice(0, 150) : 'Unknown Track').trim();
  const songUrl = resolved?.url || 'https://discord.com';
  const userMention = `<@${userId}>`;

  const description = isPlaylist
    ? `<a:music2:1550835169399803925> | added to queue [${songTitle}](${songUrl}) (${resolved.songs?.length || 0} tracks) by ${userMention}`
    : `<a:music2:1550835169399803925> | added to queue [${songTitle}](${songUrl}) by ${userMention}`;

  return new EmbedBuilder().setColor(0xffffff).setDescription(description);
}

function createMovePrompt(guildId, userId, targetChannelId, currentBotChannelId, query) {
  const now = Date.now();
  for (const [k, v] of pendingMoveRequests.entries()) {
    if (now - v.createdAt > 2 * 60 * 1000) pendingMoveRequests.delete(k);
  }
  const token = crypto.randomBytes(6).toString('hex');
  pendingMoveRequests.set(token, { guildId, userId, targetChannelId, query, createdAt: now });

  const embed = infoEmbed({
    title: 'Bot is in 24/7 Voice Channel',
    description:
      `Peace✘ is currently connected to <#${currentBotChannelId}> (24/7 mode).\n` +
      `Move to <#${targetChannelId}> to play **${query.slice(0, 100)}**?`,
    extra: 'After the queue ends, Peace✘ will automatically return to the 24/7 VC.',
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`music_move_confirm:${token}`).setLabel('Move Here').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`music_move_cancel:${token}`).setLabel('Cancel').setStyle(ButtonStyle.Secondary)
  );

  return { token, embeds: [embed], components: [row] };
}

async function handleMusicMoveButton(interaction, client) {
  const [action, token] = String(interaction.customId || '').split(':');
  const entry = pendingMoveRequests.get(token);

  if (!entry) {
    return interaction.update({
      embeds: [warningEmbed({ title: 'Request Expired', description: 'This move prompt has expired. Run `/play` again.' })],
      components: [],
    }).catch(() => {});
  }

  if (interaction.user.id !== entry.userId) {
    return reply(interaction, {
      embeds: [errorEmbed({ description: 'Only the user who ran `/play` can confirm or cancel this move.' })],
      ephemeral: true,
    });
  }

  pendingMoveRequests.delete(token);

  if (action === 'music_move_cancel') {
    return interaction.update({
      embeds: [infoEmbed({ title: 'Cancelled', description: 'Move cancelled — Peace✘ stays in the 24/7 voice channel.' })],
      components: [],
    });
  }

  const targetVc = interaction.member?.voice?.channel || interaction.guild.channels.cache.get(entry.targetChannelId);
  if (!targetVc) {
    return interaction.update({
      embeds: [errorEmbed({ description: 'You must be in a voice channel to move the bot.' })],
      components: [],
    });
  }

  await interaction.deferUpdate();
  try {
    const existingQueue = client.distube?.getQueue(interaction.guildId);
    if (existingQueue) {
      try { existingQueue.stop(); } catch {}
    }
    if (client.shoukaku?.connections?.has(interaction.guildId)) {
      await client.shoukaku.leaveVoiceChannel(interaction.guildId).catch(() => {});
    }
    destroyConnection(interaction.guild);

    const { resolved } = await playTrackWithFallback(client, targetVc, entry.query, {
      textChannel: interaction.channel,
      member: interaction.member,
    });

    return interaction.editReply({
      embeds: [buildAddedEmbed(resolved, interaction.user.id)],
      components: [],
    });
  } catch (err) {
    return interaction.editReply({
      embeds: [errorEmbed({ title: 'Playback Failed', description: `Could not play track: \`${(err?.message || String(err)).slice(0, 200)}\`` })],
      components: [],
    });
  }
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('play')
    .setDescription('Play a song or playlist from YouTube, Spotify, SoundCloud, or direct link')
    .addStringOption((o) =>
      o
        .setName('query')
        .setDescription('Song title, artist name, or URL')
        .setRequired(true)
    ),
  async execute(interaction, client) {
    const member = interaction.member;
    const voiceChannel = member?.voice?.channel;

    if (!voiceChannel) {
      return reply(interaction, {
        embeds: [errorEmbed({ description: 'You must be in a voice channel to use `/play`!' })],
        ephemeral: true,
      });
    }

    const permissions = voiceChannel.permissionsFor(interaction.guild.members.me || client.user);
    if (!permissions.has(PermissionFlagsBits.Connect) || !permissions.has(PermissionFlagsBits.Speak)) {
      return reply(interaction, {
        embeds: [errorEmbed({ description: 'I do not have permission to **Connect** or **Speak** in your voice channel!' })],
        ephemeral: true,
      });
    }

    const query = interaction.options.getString('query');
    const me = interaction.guild.members.me;
    const currentBotChannelId = me?.voice?.channelId;
    const vc247 = getSetting(interaction.guildId, 'vc247') || {};

    // If 24/7 mode is active and bot is sitting in another VC, ask user whether to Move Here or Cancel
    if (vc247.channelId && currentBotChannelId && currentBotChannelId !== voiceChannel.id) {
      const prompt = createMovePrompt(interaction.guildId, interaction.user.id, voiceChannel.id, currentBotChannelId, query);
      return interaction.reply({ embeds: prompt.embeds, components: prompt.components });
    }

    await interaction.deferReply();

    try {
      const existingQueue = client.distube?.getQueue(interaction.guildId);
      const distubeVoice = client.distube?.voices?.get(interaction.guildId);
      const isVoiceReady = distubeVoice?.connection?.state?.status === 'ready';

      // Never destroy an active queue when user is in the same VC — let DisTube append to queue!
      const hasActiveQueueInSameVc = existingQueue && existingQueue.songs?.length > 0 && currentBotChannelId === voiceChannel.id;
      if (!hasActiveQueueInSameVc && (!currentBotChannelId || !isVoiceReady || currentBotChannelId !== voiceChannel.id)) {
        destroyConnection(interaction.guild);
      }

      // Resolve & play via YouTube-first engine with automatic SoundCloud fallback
      const { resolved } = await playTrackWithFallback(client, voiceChannel, query, {
        textChannel: interaction.channel,
        member: interaction.member,
      });

      return interaction.editReply({
        embeds: [buildAddedEmbed(resolved, interaction.user.id)],
      });
    } catch (err) {
      console.error('[PeaceX] [Play Command Error]:', err);
      let desc = `Could not play track: \`${err.message.slice(0, 200)}\``;
      if (err.errorCode === 'NO_RESULT') {
        desc = `No tracks found for: **${query}**\nTry searching with song title and artist name.`;
      } else if (err.errorCode === 'NOT_SUPPORTED_URL') {
        desc = `The provided URL is not supported.\nSupported sources: **YouTube**, **Spotify**, **SoundCloud**, or direct audio link.`;
      } else if (err.errorCode === 'VOICE_CONNECT_FAILED') {
        desc = `Could not connect to the voice channel in time. Please check bot permissions and try again.`;
      }
      return interaction.editReply({
        embeds: [errorEmbed({ title: 'Playback Failed', description: desc })],
      });
    }
  },
  createMovePrompt,
  handleMusicMoveButton,
};
