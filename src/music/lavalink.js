/*
 * Peace✘ - Lavalink v4 Music Engine (Shoukaku)
 * Developed by Smith.Code
 */
const { Shoukaku, Connectors } = require('shoukaku');

const LAVALINK_FILTER_PRESETS = {
  bassboost: {
    equalizer: [
      { band: 0, gain: 0.25 },
      { band: 1, gain: 0.2 },
      { band: 2, gain: 0.12 },
      { band: 3, gain: 0.05 },
    ],
  },
  '8d': { rotation: { rotationHz: 0.2 } },
  '3d': { rotation: { rotationHz: 0.25 } },
  nightcore: { timescale: { speed: 1.25, pitch: 1.25, rate: 1.0 } },
  vaporwave: { timescale: { speed: 0.85, pitch: 0.85, rate: 1.0 } },
  karaoke: { karaoke: { level: 1.0, monoLevel: 1.0, filterBand: 220.0, filterWidth: 100.0 } },
  tremolo: { tremolo: { frequency: 4.0, depth: 0.75 } },
  vibrato: { vibrato: { frequency: 4.0, depth: 0.75 } },
  flanger: { tremolo: { frequency: 6.0, depth: 0.45 }, vibrato: { frequency: 3.0, depth: 0.4 } },
  echo: { lowPass: { smoothing: 12.0 }, equalizer: [{ band: 0, gain: 0.12 }, { band: 2, gain: 0.1 }] },
  surround: {
    channelMix: { leftToLeft: 0.85, leftToRight: 0.15, rightToLeft: 0.15, rightToRight: 0.85 },
    equalizer: [
      { band: 0, gain: 0.15 },
      { band: 5, gain: 0.15 },
      { band: 10, gain: 0.15 },
    ],
  },
};

function formatDuration(ms) {
  const totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

function mapTrackToSong(track, member) {
  const info = track?.info || {};
  const thumb =
    info.artworkUrl ||
    (info.sourceName === 'youtube' && info.identifier
      ? `https://i.ytimg.com/vi/${info.identifier}/hqdefault.jpg`
      : null);

  return {
    name: info.title || 'Unknown Track',
    url: info.uri || 'https://youtube.com',
    thumbnail: thumb,
    duration: Math.floor((info.length || 0) / 1000),
    formattedDuration: info.isStream ? 'LIVE' : formatDuration(info.length || 0),
    uploader: { name: info.author || 'Unknown' },
    user: member?.user || member || null,
    member,
    source: info.sourceName || 'youtube',
    _encoded: track.encoded,
    _rawTrack: track,
  };
}

function buildSearchIdentifier(query) {
  const trimmed = String(query || '').trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^(ytsearch|ytmsearch|spsearch|scsearch):/i.test(trimmed)) return trimmed;
  return `ytmsearch:${trimmed}`;
}

function createLavalinkManager(client, hooks = {}) {
  const host = process.env.LAVALINK_HOST;
  const port = process.env.LAVALINK_PORT || '2333';
  const password = process.env.LAVALINK_PASSWORD || 'youshallnotpass';
  const secure = process.env.LAVALINK_SECURE === 'true';

  if (!host) return null;

  const nodes = [
    {
      name: 'PeaceX-Lavalink',
      url: `${host}:${port}`,
      auth: password,
      secure,
    },
  ];

  const shoukaku = new Shoukaku(new Connectors.DiscordJS(client), nodes, {
    moveOnDisconnect: false,
    resumable: false,
    reconnectTries: 10,
    reconnectInterval: 5000,
    restTimeout: 10000,
  });

  const queues = new Map();

  shoukaku.on('ready', (name) => {
    console.log(`[PeaceX] [Lavalink] ✓ Node "${name}" connected (${host}:${port}).`);
  });
  shoukaku.on('error', (name, err) => {
    console.error(`[PeaceX] [Lavalink] Node "${name}" error:`, err?.message || err);
  });
  shoukaku.on('close', (name, code, reason) => {
    console.warn(`[PeaceX] [Lavalink] Node "${name}" closed (${code}): ${reason || 'no reason'}`);
  });

  client.shoukaku = shoukaku;

  function isReady() {
    const node = shoukaku.options.nodeResolver(shoukaku.nodes);
    return Boolean(node && node.state === 1);
  }

  function getQueue(guildId) {
    return queues.get(guildId) || null;
  }

  function cleanupQueue(guildId, { leaveVoice = true } = {}) {
    const queue = queues.get(guildId);
    if (!queue) return;
    queue.stopped = true;
    queues.delete(guildId);
    if (leaveVoice) {
      shoukaku.leaveVoiceChannel(guildId).catch(() => {});
    }
    hooks.onDeleteQueue?.(queue);
  }

  async function playNext(queue) {
    if (!queue || queue.stopped || !queue.songs.length) {
      const finishedQueue = queue;
      cleanupQueue(queue?.id);
      if (finishedQueue) hooks.onFinish?.(finishedQueue);
      return;
    }

    const song = queue.songs[0];
    try {
      await queue.player.setGlobalVolume(queue.volume);
      await queue.player.playTrack({ track: { encoded: song._encoded } });
    } catch (err) {
      console.error('[PeaceX] [Lavalink] playTrack error:', err?.message || err);
      hooks.onError?.(err, queue, song);
      queue.songs.shift();
      if (queue.songs.length) {
        await playNext(queue);
      } else {
        cleanupQueue(queue.id);
        hooks.onFinish?.(queue);
      }
    }
  }

  function createGuildQueue({ guild, voiceChannel, textChannel, player }) {
    const activeFilters = [];
    const queue = {
      id: guild.id,
      guild,
      client,
      voiceChannel,
      textChannel,
      player,
      _isLavalink: true,
      songs: [],
      paused: false,
      stopped: false,
      volume: 50,
      repeatMode: 0, // 0 = off, 1 = track, 2 = queue
      autoplay: false,
      _nowPlayingMessage: null,
      _progressTimer: null,

      get currentTime() {
        return Math.floor((player?.position || 0) / 1000);
      },
      get formattedCurrentTime() {
        return formatDuration(player?.position || 0);
      },
      get formattedDuration() {
        const totalSec = queue.songs.reduce((acc, s) => acc + (Number(s.duration) || 0), 0);
        return formatDuration(totalSec * 1000);
      },

      filters: {
        get names() {
          return [...activeFilters];
        },
        has(preset) {
          return activeFilters.includes(String(preset || '').toLowerCase());
        },
        add(preset) {
          const key = String(preset || '').toLowerCase();
          if (!LAVALINK_FILTER_PRESETS[key]) return Promise.resolve();
          activeFilters.length = 0;
          activeFilters.push(key);
          return player.setFilters(LAVALINK_FILTER_PRESETS[key]).catch(() => {});
        },
        remove(preset) {
          const key = String(preset || '').toLowerCase();
          const idx = activeFilters.indexOf(key);
          if (idx !== -1) activeFilters.splice(idx, 1);
          if (activeFilters.length === 0) {
            return player.clearFilters().catch(() => {});
          }
          const last = activeFilters[activeFilters.length - 1];
          return player.setFilters(LAVALINK_FILTER_PRESETS[last] || {}).catch(() => {});
        },
        clear() {
          activeFilters.length = 0;
          return player.clearFilters().catch(() => {});
        },
      },

      pause() {
        queue.paused = true;
        return player.setPaused(true);
      },
      resume() {
        queue.paused = false;
        return player.setPaused(false);
      },
      async skip() {
        if (queue.songs.length <= 1 && !queue.autoplay) {
          return queue.stop();
        }
        return player.stopTrack();
      },
      stop() {
        queue.songs.length = 0;
        queue.stopped = true;
        player.stopTrack().catch(() => {});
        cleanupQueue(guild.id);
      },
      shuffle() {
        if (queue.songs.length <= 2) return;
        const head = queue.songs[0];
        const rest = queue.songs.slice(1);
        for (let i = rest.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [rest[i], rest[j]] = [rest[j], rest[i]];
        }
        queue.songs = [head, ...rest];
      },
      setVolume(vol) {
        const clamped = Math.max(0, Math.min(100, Math.round(Number(vol) || 50)));
        queue.volume = clamped;
        return player.setGlobalVolume(clamped);
      },
      setRepeatMode(mode) {
        queue.repeatMode = Number(mode) % 3;
        return queue.repeatMode;
      },
      seek(seconds) {
        const ms = Math.max(0, Math.floor(Number(seconds) || 0) * 1000);
        return player.seekTo(ms);
      },
      toggleAutoplay() {
        queue.autoplay = !queue.autoplay;
        return queue.autoplay;
      },
    };

    player.on('start', () => {
      if (queue.songs[0]) {
        hooks.onPlaySong?.(queue, queue.songs[0]);
      }
    });

    player.on('end', async (data) => {
      if (queue.stopped) return;
      if (data?.reason === 'replaced' || data?.reason === 'cleanup') return;

      const finished = queue.songs[0];
      if (finished) {
        await hooks.onFinishSong?.(queue, finished);
      }

      if (queue.repeatMode === 1 && finished) {
        await playNext(queue);
        return;
      }

      queue.songs.shift();
      if (queue.repeatMode === 2 && finished) {
        queue.songs.push(finished);
      }

      if (queue.songs.length > 0) {
        await playNext(queue);
      } else {
        cleanupQueue(guild.id);
        hooks.onFinish?.(queue);
      }
    });

    player.on('exception', (err) => {
      const msg = err?.exception?.message || err?.message || 'Lavalink playback exception';
      console.error('[PeaceX] [Lavalink] Track exception:', msg);
      hooks.onError?.(new Error(msg), queue, queue.songs[0]);
    });

    player.on('closed', () => {
      if (!queue.stopped) {
        cleanupQueue(guild.id, { leaveVoice: false });
      }
    });

    queues.set(guild.id, queue);
    return queue;
  }

  async function resolveAndPlay(voiceChannel, query, { textChannel, member } = {}) {
    const node = shoukaku.options.nodeResolver(shoukaku.nodes);
    if (!node || node.state !== 1) {
      throw new Error('Lavalink node is not connected yet');
    }

    const identifier = buildSearchIdentifier(query);
    let result = await node.rest.resolve(identifier);

    // If ytmsearch returned nothing for a plain query, try ytsearch as fallback
    if ((!result || result.loadType === 'empty') && identifier.startsWith('ytmsearch:')) {
      result = await node.rest.resolve(`ytsearch:${String(query).trim()}`);
    }

    if (!result || result.loadType === 'empty' || result.loadType === 'error') {
      const msg = result?.data?.message || `No tracks found for "${query}"`;
      const err = new Error(msg);
      err.errorCode = 'NO_RESULT';
      throw err;
    }

    let songsToAdd = [];
    let resolvedPayload = null;

    if (result.loadType === 'track') {
      const song = mapTrackToSong(result.data, member);
      songsToAdd = [song];
      resolvedPayload = song;
    } else if (result.loadType === 'search') {
      const tracks = Array.isArray(result.data) ? result.data : [];
      if (!tracks.length) {
        const err = new Error(`No tracks found for "${query}"`);
        err.errorCode = 'NO_RESULT';
        throw err;
      }
      const song = mapTrackToSong(tracks[0], member);
      songsToAdd = [song];
      resolvedPayload = song;
    } else if (result.loadType === 'playlist') {
      const tracks = result.data?.tracks || [];
      songsToAdd = tracks.map((t) => mapTrackToSong(t, member));
      resolvedPayload = {
        name: result.data?.info?.name || 'Playlist',
        url: /^https?:\/\//i.test(query) ? query : songsToAdd[0]?.url || 'https://youtube.com',
        songs: songsToAdd,
      };
    }

    if (!songsToAdd.length) {
      const err = new Error(`No playable tracks found for "${query}"`);
      err.errorCode = 'NO_RESULT';
      throw err;
    }

    const guild = voiceChannel.guild;
    let queue = queues.get(guild.id);
    if (!queue || queue.stopped) {
      let player = shoukaku.players.get(guild.id);
      if (!player) {
        player = await shoukaku.joinVoiceChannel({
          guildId: guild.id,
          channelId: voiceChannel.id,
          shardId: guild.shardId || 0,
          deaf: true,
        });
      }
      queue = createGuildQueue({ guild, voiceChannel, textChannel, player });
    } else if (textChannel && !queue.textChannel) {
      queue.textChannel = textChannel;
    }

    const isFirstSong = queue.songs.length === 0;
    queue.songs.push(...songsToAdd);

    if (isFirstSong) {
      await playNext(queue);
    }

    return { resolved: resolvedPayload, source: 'lavalink', queue };
  }

  return {
    shoukaku,
    isReady,
    getQueue,
    resolveAndPlay,
    cleanupQueue,
  };
}

module.exports = {
  createLavalinkManager,
  buildSearchIdentifier,
  mapTrackToSong,
  formatDuration,
  LAVALINK_FILTER_PRESETS,
};
