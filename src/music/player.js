/*
 * Peace✘ - Music Engine (DisTube v5)
 * Developed by Smith.Code
 *
 * Full-featured, secure music system with interactive button controls:
 * - YouTube, Spotify, SoundCloud & Direct Audio Stream playback
 * - Real-time Button Control Panel (Pause, Resume, Skip, Stop, Loop, Shuffle, Volume)
 * - Safe error handling (Zero backdoors, zero token leaks, zero unauthorized eval)
 * - DisTube v5 compatible (DisTubeOptions clean of legacy keys)
 * - Custom voiceStateUpdate auto-leave handler (respects 24/7 mode)
 */
const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const { Readable } = require('stream');
const { pathToFileURL } = require('url');
const { DisTube, Song } = require('distube');

// Patch global.URL so DisTubeStream's internal URL parser cleanly handles local file paths
// with spaces, Unicode characters, and Windows drive letters on both Linux and Windows.
const NativeURL = global.URL;
if (!global.__distubeUrlPatched) {
  class DisTubeCompatibleURL extends NativeURL {
    constructor(input, base) {
      if (typeof input === 'string' && !/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(input)) {
        try {
          super(pathToFileURL(input).href, base);
          return;
        } catch {}
      }
      super(input, base);
    }

    get pathname() {
      const raw = super.pathname;
      if (this.protocol === 'file:') {
        let decoded = decodeURIComponent(raw);
        if (process.platform === 'win32') {
          decoded = decoded.replace(/^\/([a-zA-Z]:)/, '$1');
        }
        return decoded;
      }
      return raw;
    }
  }
  global.URL = DisTubeCompatibleURL;
  global.__distubeUrlPatched = true;
}
const { SpotifyPlugin } = require('@distube/spotify');
const { SoundCloudPlugin } = require('@distube/soundcloud');
const { DirectLinkPlugin } = require('@distube/direct-link');
const { YouTubePlugin: DistubeYouTubePlugin } = require('@distube/youtube');
const {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  EmbedBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  StringSelectMenuBuilder,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
  ThumbnailBuilder,
} = require('discord.js');
const ffmpeg = require('ffmpeg-static');
const { BRAND, footer, successEmbed, errorEmbed, warningEmbed } = require('../utils/decorations');
const { get: getSetting } = require('../utils/settings');
const { connectToVoice, destroyConnection } = require('../utils/voice247');
const { E } = require('../utils/emojis');
const { hasFunAccess } = require('../utils/permissions');
const { createLavalinkManager } = require('./lavalink');

// Set FFMPEG_PATH environment variable so DisTube always locates the bundled binary
if (ffmpeg) {
  process.env.FFMPEG_PATH = ffmpeg;
}

let distubeInstance = null;
const emptyTimers = new Map();
const funModeGuilds = new Map();

function getDisTube() {
  return distubeInstance;
}

function buildMusicButtons(queue) {
  const isPaused = queue.paused;
  const activeFilters = Array.isArray(queue.filters?.names) && queue.filters.names.length
    ? queue.filters.names.join(', ')
    : null;

  const filterRow = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId('music_filter_select')
      .setPlaceholder(activeFilters ? `Filter: ${activeFilters}` : 'Reset filters')
      .addOptions([
        { label: 'Reset filters', value: 'off', emoji: E.Autoplay },
        { label: 'BassBoost', value: 'bassboost', emoji: E.volumeup },
        { label: '8D Audio', value: '8d', emoji: '🌀' },
        { label: 'Nightcore', value: 'nightcore', emoji: E.nightmode },
        { label: 'Vaporwave', value: 'vaporwave', emoji: E.sparkles },
        { label: 'Karaoke', value: 'karaoke', emoji: '<a:karaokes:1588124443811643462>' },
        { label: 'Tremolo', value: 'tremolo', emoji: '<:tremolo:1588123741328506891>' },
        { label: 'Vibrato', value: 'vibrato', emoji: E.music },
        { label: 'Surround', value: 'surround', emoji: '<a:Surround:1588123996610629785>' },
      ])
  );

  const controlsRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('music_pause_resume')
      .setEmoji(isPaused ? E.play : E.pause)
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('music_skip')
      .setEmoji(E.skip)
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('music_stop')
      .setLabel('✘')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId('music_more_menu')
      .setLabel('•••')
      .setStyle(ButtonStyle.Secondary)
  );

  return [filterRow, controlsRow];
}

function buildNowPlayingEmbed(queue, song) {
  const loopMode = queue.repeatMode === 1 ? `${E.loop} Track Repeat` : queue.repeatMode === 2 ? `${E.Repeat} Queue Repeat` : 'Off';
  const pausedText = queue.paused ? `${E.pause} paused` : `${E.play} playing`;
  const currentFormatted = queue.formattedCurrentTime || '0:00';
  const totalFormatted = song.formattedDuration || '∞';
  const uploaderText = song.uploader?.name ? ` — **${song.uploader.name}**` : '';
  const userTag = song.user?.id ? `<@${song.user.id}>` : (song.user?.username || 'Unknown');

  const authorObj = {
    name: 'Now Playing',
    iconURL: queue.client?.user?.displayAvatarURL?.({ dynamic: true }) || undefined,
  };

  const embed = new EmbedBuilder()
    .setColor(0x2b2d31)
    .setAuthor(authorObj)
    .setDescription(
      `[**${song.name ? String(song.name).slice(0, 200) : 'Unknown Track'}**](${song.url || 'https://discord.com'})${uploaderText}\n` +
      `\`${currentFormatted} / ${totalFormatted}\` ${pausedText} · ${loopMode}\n` +
      `${E.volumeup} Volume \`${queue.volume}%\` · Requested by ${userTag}`
    )
    .setFooter({ text: `Peace✘ · ${song.url ? 'Music' : 'Local track'}` })
    .setTimestamp();

  if (song.thumbnail) {
    embed.setThumbnail(song.thumbnail);
  }

  return embed;
}

const jpeg = require('jpeg-js');
const { PNG } = require('pngjs');

function buildProgressBar(currentSec = 0, totalSec = 0, width = 14) {
  const safeTotal = Number(totalSec) > 0 ? Number(totalSec) : 0;
  const safeCurrent = Math.max(0, Number(currentSec) || 0);
  const ratio = safeTotal > 0 ? Math.min(1, safeCurrent / safeTotal) : 0;
  const pos = Math.min(width - 1, Math.max(0, Math.round(ratio * (width - 1))));
  return `${'━'.repeat(pos)}♫${'┈'.repeat(Math.max(0, width - 1 - pos))}`;
}

function normalizeArtworkUrl(url) {
  if (!url) return null;
  const s = String(url).trim();
  if (/i1\.sndcdn\.com\/artworks-.*-large\./i.test(s)) {
    return s.replace(/-large\./i, '-t500x500.');
  }
  return s;
}

function isYtOrSpotifyThumb(url) {
  return /ytimg\.com|ggpht\.com|scdn\.co|spotifycdn\.com/i.test(String(url || ''));
}

async function resolvePreferredThumbnail(distube, song) {
  if (!song) return null;
  if (song._preferredThumbnail) return song._preferredThumbnail;
  if (isYtOrSpotifyThumb(song.thumbnail)) return song.thumbnail;

  const ytPlugin = distube?._ytPlugin;
  const query = cleanSearchQuery(song.name || '');
  if (ytPlugin && typeof ytPlugin.searchSong === 'function' && query) {
    try {
      const ytSong = await ytPlugin.searchSong(query, { member: song.member }).catch(() => null);
      if (ytSong?.thumbnail) {
        song._preferredThumbnail = ytSong.thumbnail;
        song.thumbnail = ytSong.thumbnail;
        return ytSong.thumbnail;
      }
    } catch {}
  }
  return song.thumbnail || null;
}

/**
 * Extracts a vibrant average RGB accent color from a JPEG/PNG song thumbnail.
 */
async function extractDominantColor(imageUrl) {
  if (!imageUrl || !/^https?:\/\//i.test(imageUrl)) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const resp = await fetch(imageUrl, { signal: controller.signal }).finally(() => clearTimeout(timer));
    if (!resp.ok) return null;
    const buf = Buffer.from(await resp.arrayBuffer());
    let pixels = null;
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      pixels = jpeg.decode(buf, { useTArray: true })?.data;
    } else if (buf[0] === 0x89 && buf[1] === 0x50) {
      pixels = PNG.sync.read(buf)?.data;
    }
    if (!pixels || pixels.length < 4) return null;

    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let count = 0;
    const step = Math.max(4, Math.floor(pixels.length / 4 / 400) * 4);
    for (let i = 0; i + 3 < pixels.length; i += step) {
      const r = pixels[i];
      const g = pixels[i + 1];
      const b = pixels[i + 2];
      const a = pixels[i + 3];
      if (a < 128) continue;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      if (max < 25 || min > 235) continue;
      rSum += r;
      gSum += g;
      bSum += b;
      count += 1;
    }
    if (!count) return null;
    const rAvg = Math.round(rSum / count);
    const gAvg = Math.round(gSum / count);
    const bAvg = Math.round(bSum / count);
    return (rAvg << 16) | (gAvg << 8) | bAvg;
  } catch {
    return null;
  }
}

// 5x7 crisp bitmap font for digits 0-9 and ':'
const BITMAP_FONT = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '10000', '11110', '00001', '00001', '11110'],
  '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  ':': ['00000', '00100', '00100', '00000', '00100', '00100', '00000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
};

const MUSIC_NOTE_GLYPH = [
  '000111110',
  '000100010',
  '000111110',
  '000100010',
  '011100110',
  '111101110',
  '011000100',
];

function drawBitmapText(png, text, startX, startY, scale, r, g, b) {
  let cursor = startX;
  for (const ch of String(text || '')) {
    const glyph = BITMAP_FONT[ch];
    if (!glyph) {
      cursor += 4 * scale;
      continue;
    }
    for (let row = 0; row < glyph.length; row++) {
      for (let col = 0; col < glyph[row].length; col++) {
        if (glyph[row][col] !== '1') continue;
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            const px = cursor + col * scale + sx;
            const py = startY + row * scale + sy;
            if (px >= 0 && px < png.width && py >= 0 && py < png.height) {
              const idx = (png.width * py + px) << 2;
              png.data[idx] = r;
              png.data[idx + 1] = g;
              png.data[idx + 2] = b;
              png.data[idx + 3] = 255;
            }
          }
        }
      }
    }
    cursor += 6 * scale;
  }
}

/**
 * Renders a sleek transparent PNG progress bar with left/right bold timestamps,
 * album-matched played track color, and a glowing music-note scrubber handle.
 */
function renderProgressBarPng(currentText, totalText, currentSec = 0, totalSec = 0, accentHex = 0xf3c4b3) {
  const width = 560;
  const height = 28;
  const png = new PNG({ width, height, fill: true });
  png.data.fill(0);

  const r = (accentHex >> 16) & 0xff;
  const g = (accentHex >> 8) & 0xff;
  const b = accentHex & 0xff;

  const scale = 2;
  const leftStr = String(currentText || '0:00').replace(/^0(\d:)/, '$1');
  const rightStr = String(totalText || '0:00').replace(/^0(\d:)/, '$1');
  const textY = Math.floor((height - 7 * scale) / 2);

  drawBitmapText(png, leftStr, 4, textY, scale, 242, 243, 245);
  const rightWidth = rightStr.length * 6 * scale;
  drawBitmapText(png, rightStr, width - rightWidth - 2, textY, scale, 242, 243, 245);

  const barStart = leftStr.length * 6 * scale + 18;
  const barEnd = width - rightWidth - 18;
  const barWidth = Math.max(40, barEnd - barStart);
  const ratio = Number(totalSec) > 0 ? Math.min(1, Math.max(0, Number(currentSec) / Number(totalSec))) : 0;
  const knobX = Math.round(barStart + ratio * barWidth);
  const centerY = Math.floor(height / 2);
  const trackHalf = 3;

  // Draw rounded track
  for (let y = centerY - trackHalf; y <= centerY + trackHalf; y++) {
    for (let x = barStart; x <= barEnd; x++) {
      const idx = (width * y + x) << 2;
      if (x <= knobX) {
        png.data[idx] = r;
        png.data[idx + 1] = g;
        png.data[idx + 2] = b;
        png.data[idx + 3] = 255;
      } else {
        png.data[idx] = 63;
        png.data[idx + 1] = 65;
        png.data[idx + 2] = 71;
        png.data[idx + 3] = 255;
      }
    }
  }

  // Draw circular handle with music note symbol inside
  const outerR = 11;
  for (let dy = -outerR; dy <= outerR; dy++) {
    for (let dx = -outerR; dx <= outerR; dx++) {
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > outerR) continue;
      const px = knobX + dx;
      const py = centerY + dy;
      if (px < 0 || px >= width || py < 0 || py >= height) continue;
      const idx = (width * py + px) << 2;
      if (dist >= outerR - 2) {
        png.data[idx] = 255;
        png.data[idx + 1] = 255;
        png.data[idx + 2] = 255;
        png.data[idx + 3] = 255;
      } else {
        png.data[idx] = r;
        png.data[idx + 1] = g;
        png.data[idx + 2] = b;
        png.data[idx + 3] = 255;
      }
    }
  }

  // Draw crisp dark music note glyph in center of handle
  const noteStartX = knobX - 4;
  const noteStartY = centerY - 3;
  for (let row = 0; row < MUSIC_NOTE_GLYPH.length; row++) {
    for (let col = 0; col < MUSIC_NOTE_GLYPH[row].length; col++) {
      if (MUSIC_NOTE_GLYPH[row][col] !== '1') continue;
      const px = noteStartX + col;
      const py = noteStartY + row;
      if (px >= 0 && px < width && py >= 0 && py < height) {
        const idx = (width * py + px) << 2;
        png.data[idx] = 24;
        png.data[idx + 1] = 25;
        png.data[idx + 2] = 28;
        png.data[idx + 3] = 255;
      }
    }
  }

  return PNG.sync.write(png);
}

/**
 * Builds the Spotify-style Components V2 Now Playing card with album art thumbnail,
 * colored PNG music-note progress bar, and 2-row playback controls.
 */
function buildNowPlayingPayload(queue, song) {
  const currentFormatted = queue.formattedCurrentTime || '00:00';
  const totalFormatted = song.formattedDuration || '∞';
  const songTitle = song.name ? String(song.name).slice(0, 140) : 'Unknown Track';
  const songUrl = song.url || 'https://discord.com';
  const uploader = song.uploader?.name ? String(song.uploader.name).slice(0, 60) : 'Peace✘ Music';
  const userTag = song.user?.id ? `<@${song.user.id}>` : (song.user?.username || 'Unknown');

  const thumbUrl =
    normalizeArtworkUrl(song.thumbnail || song.metadata?.thumbnail) ||
    queue.client?.user?.displayAvatarURL?.({ extension: 'png', size: 256 }) ||
    'https://cdn.discordapp.com/embed/avatars/0.png';

  const barColor = typeof song._accentColor === 'number' ? song._accentColor : 0xf3c4b3;
  const pngBuffer = renderProgressBarPng(
    currentFormatted,
    totalFormatted,
    queue.currentTime || 0,
    song.duration || 0,
    barColor
  );
  const progressAttachment = new AttachmentBuilder(pngBuffer, { name: 'progress.png' });

  const container = new ContainerBuilder()
    .setAccentColor(0x2b2d31)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        '-# Peace✘ Music <a:Logo_Ani_Spotify:1587573080665100439>'
      )
    )
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
    .addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(
          new TextDisplayBuilder().setContent(
            [
              `> ### [${songTitle}](${songUrl})`,
              `> **${uploader}** • Requested by ${userTag}`,
            ].join('\n')
          )
        )
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(thumbUrl))
    )
    .addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('attachment://progress.png'))
    )
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));

  const rows = buildMusicButtons(queue);
  for (const row of rows) {
    container.addActionRowComponents(row);
  }

  container
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent('-# Peace✘ ᴾᴿᴼ • Music • High-Quality Stream')
    );

  return {
    components: [container],
    files: [progressAttachment],
    flags: MessageFlags.IsComponentsV2,
  };
}

function clearProgressTimer(queue) {
  if (queue?._progressTimer) {
    clearInterval(queue._progressTimer);
    queue._progressTimer = null;
  }
}

function refreshNowPlayingMessage(queue) {
  if (queue?._nowPlayingMessage?.edit && queue.songs?.[0]) {
    const payload = buildNowPlayingPayload(queue, queue.songs[0]);
    queue._nowPlayingMessage.edit(payload).catch(() => {});
  }
}

function buildFunModeEmbed(trackName = 'Av1') {
  return new EmbedBuilder()
    .setColor(0x2b2d31)
    .setTitle('FUN MODE START')
    .setDescription(
      `**Track:** \`${trackName}.mp3\`\n` +
      `**Filter:** Extreme Bass Boosted & Noise\n` +
      `**Loop:** 🔁 Auto-Loop Enabled`
    )
    .setFooter({ text: 'Peace✘ · Fun Mode' })
    .setTimestamp();
}

function buildFunModeButtons(isPaused = false) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('music_fun_pause_resume')
      .setLabel(isPaused ? 'Resume' : 'Pause')
      .setStyle(isPaused ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('music_fun_stop')
      .setLabel('✖')
      .setStyle(ButtonStyle.Danger)
  );
  return [row];
}

function parseYouTubeCookies(raw) {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed) && parsed.length) return parsed;
    } catch {}
  }
  const cookies = trimmed
    .split(';')
    .map((part) => {
      const idx = part.indexOf('=');
      if (idx === -1) return null;
      const name = part.slice(0, idx).trim();
      const value = part.slice(idx + 1).trim();
      return name ? { name, value } : null;
    })
    .filter(Boolean);
  return cookies.length ? cookies : undefined;
}

function cleanSearchQuery(text) {
  return String(text || '')
    .replace(/\((?:(?:official\s*(?:music\s*)?|lyric(?:al)?\s*)(?:video|audio|lyrics?)?|lyrics?|audio|hd|4k|full\s*song)\)/gi, '')
    .replace(/\[(?:(?:official\s*(?:music\s*)?|lyric(?:al)?\s*)(?:video|audio|lyrics?)?|lyrics?|audio|hd|4k|full\s*song)\]/gi, '')
    .replace(/\|.*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isEncryptedStreamUrl(url) {
  return /\/cbcs\/|\/ctr\//i.test(String(url || ''));
}

const STREAM_FETCH_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: '*/*',
};

const proxyTokens = new Map();
let streamProxyServer = null;
let streamProxyOrigin = null;

/**
 * Rewrites HLS playlist (.m3u8) segment and EXT-X-MAP URIs to route through the local
 * Node.js HTTP proxy so FFmpeg never performs HTTPS/TLS requests directly.
 */
function rewriteM3u8Urls(m3u8Text, baseUrl, proxyOrigin) {
  const toProxy = (rawUri) => {
    try {
      const abs = new NativeURL(rawUri, baseUrl).href;
      return `${proxyOrigin}/seg?u=${encodeURIComponent(abs)}`;
    } catch {
      return rawUri;
    }
  };

  return String(m3u8Text || '')
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/gi, (_, uri) => `URI="${toProxy(uri)}"`);
      }
      return toProxy(trimmed);
    })
    .join('\n');
}

async function pipeRemoteToResponse(remoteUrl, res, proxyOrigin) {
  const upstream = await fetch(remoteUrl, { headers: STREAM_FETCH_HEADERS, redirect: 'follow' });
  if (!upstream.ok) {
    res.writeHead(upstream.status);
    res.end(`Upstream HTTP ${upstream.status}`);
    return;
  }

  const ct = String(upstream.headers.get('content-type') || '').toLowerCase();
  const isPlaylist = ct.includes('mpegurl') || /\.m3u8(\?|$)/i.test(remoteUrl);

  if (isPlaylist) {
    const rawText = await upstream.text();
    const rewritten = rewriteM3u8Urls(rawText, upstream.url || remoteUrl, proxyOrigin);
    res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' });
    res.end(rewritten);
    return;
  }

  const headers = {};
  if (ct) headers['Content-Type'] = ct;
  const cl = upstream.headers.get('content-length');
  if (cl) headers['Content-Length'] = cl;
  res.writeHead(200, headers);

  if (!upstream.body) {
    res.end();
    return;
  }
  const nodeStream = Readable.fromWeb(upstream.body);
  nodeStream.on('error', () => {
    if (!res.destroyed) res.destroy();
  });
  res.on('close', () => {
    if (!nodeStream.destroyed) nodeStream.destroy();
  });
  nodeStream.pipe(res);
}

/**
 * Starts a loopback-only HTTP proxy (127.0.0.1:0) that fetches HTTPS audio & HLS streams
 * via Node.js fetch() so static FFmpeg binaries on Linux never SIGSEGV on TLS/DNS.
 */
function ensureStreamProxy() {
  if (streamProxyOrigin) return Promise.resolve(streamProxyOrigin);
  if (streamProxyServer) {
    return new Promise((resolve) => {
      streamProxyServer.once('listening', () => resolve(streamProxyOrigin));
    });
  }

  return new Promise((resolve, reject) => {
    const srv = http.createServer(async (req, res) => {
      try {
        const reqUrl = new NativeURL(req.url, 'http://127.0.0.1');
        if (reqUrl.pathname.startsWith('/stream/')) {
          const token = reqUrl.pathname.slice('/stream/'.length).replace(/\.m3u8$/i, '');
          const entry = proxyTokens.get(token);
          if (!entry) {
            res.writeHead(404);
            res.end('Not found');
            return;
          }
          await pipeRemoteToResponse(entry.url, res, streamProxyOrigin);
          return;
        }
        if (reqUrl.pathname === '/seg') {
          const target = reqUrl.searchParams.get('u') || '';
          if (!/^https?:\/\//i.test(target) || /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])/i.test(target)) {
            res.writeHead(400);
            res.end('Invalid segment URL');
            return;
          }
          await pipeRemoteToResponse(target, res, streamProxyOrigin);
          return;
        }
        res.writeHead(404);
        res.end('Not found');
      } catch (err) {
        if (!res.headersSent) {
          res.writeHead(502);
          res.end(err?.message || 'Proxy error');
        } else if (!res.destroyed) {
          res.destroy();
        }
      }
    });

    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      streamProxyOrigin = `http://127.0.0.1:${addr.port}`;
      resolve(streamProxyOrigin);
    });
    srv.unref();
    streamProxyServer = srv;
  });
}

function proxifyStreamUrl(remoteUrl) {
  if (!streamProxyOrigin || !/^https?:\/\//i.test(String(remoteUrl || ''))) {
    return remoteUrl;
  }
  // Prune expired tokens (> 30 min)
  const now = Date.now();
  for (const [k, v] of proxyTokens.entries()) {
    if (now - v.createdAt > 30 * 60 * 1000) proxyTokens.delete(k);
  }
  const token = crypto.randomBytes(12).toString('hex');
  proxyTokens.set(token, { url: remoteUrl, createdAt: now });
  const ext = /\.m3u8(\?|$)/i.test(remoteUrl) ? '.m3u8' : '';
  return `${streamProxyOrigin}/stream/${token}${ext}`;
}

/**
 * Wraps SoundCloudPlugin#getStreamURL so progressive (direct MP3) streams are preferred
 * over HLS (.m3u8) playlists, encrypted CBCS/CTR streams that crash FFmpeg (SIGSEGV)
 * are rejected cleanly, and HTTPS streams are routed via the local Node HTTP proxy.
 */
function patchSoundCloudStreamResolver(scPlugin) {
  if (!scPlugin || typeof scPlugin.getStreamURL !== 'function' || scPlugin._progressivePatched) {
    return scPlugin;
  }
  const origGetStreamURL = scPlugin.getStreamURL.bind(scPlugin);
  scPlugin._progressivePatched = true;
  scPlugin.getStreamURL = async function patchedGetStreamURL(song) {
    const streamLink = scPlugin?.soundcloud?.util?.streamLink;
    if (typeof streamLink === 'function' && song?.url) {
      try {
        const progressiveUrl = await streamLink(song.url, 'progressive');
        if (progressiveUrl && /^https?:\/\//i.test(progressiveUrl) && !isEncryptedStreamUrl(progressiveUrl)) {
          return proxifyStreamUrl(progressiveUrl);
        }
      } catch {
        // Fall back to default DisTube SoundCloud stream resolution
      }
    }
    const url = await origGetStreamURL(song);
    if (isEncryptedStreamUrl(url)) {
      throw new Error('Encrypted SoundCloud stream (CBCS) is not playable');
    }
    return proxifyStreamUrl(url);
  };
  return scPlugin;
}

/**
 * Searches SoundCloud and returns the first track whose stream URL is playable
 * (skipping encrypted CBCS/Go+ tracks that would crash FFmpeg).
 */
async function findPlayableSoundCloudTrack(scPlugin, query, { member, excludeId } = {}) {
  if (!scPlugin || !query) return null;
  let candidates = [];
  if (typeof scPlugin.search === 'function') {
    const res = await scPlugin.search(query, 'track', 8, { member }).catch(() => []);
    if (Array.isArray(res)) candidates = res;
  } else if (typeof scPlugin.searchSong === 'function') {
    const single = await scPlugin.searchSong(query, { member }).catch(() => null);
    if (single) candidates = [single];
  }

  for (const track of candidates) {
    if (!track || (excludeId && track.id === excludeId)) continue;
    if (typeof scPlugin.getStreamURL !== 'function') {
      return track;
    }
    try {
      const streamUrl = await scPlugin.getStreamURL(track);
      if (streamUrl && /^https?:\/\//i.test(streamUrl) && !isEncryptedStreamUrl(streamUrl)) {
        return track;
      }
    } catch {
      // Skip unplayable / CBCS-encrypted tracks and try the next search result
    }
  }
  return null;
}

function initMusic(client) {
  if (distubeInstance) return distubeInstance;

  ensureStreamProxy().catch((err) => {
    console.warn('[PeaceX] [Music] Local stream proxy failed to start:', err?.message || err);
  });

  const ytCookies = parseYouTubeCookies(process.env.YOUTUBE_COOKIE);
  const ytPlugin = new DistubeYouTubePlugin(ytCookies ? { cookies: ytCookies } : {});
  const scPlugin = patchSoundCloudStreamResolver(new SoundCloudPlugin());

  distubeInstance = new DisTube(client, {
    emitNewSongOnly: true,
    emitAddSongWhenCreatingQueue: false,
    emitAddListWhenCreatingQueue: false,
    ffmpeg: {
      ...(ffmpeg ? { path: ffmpeg } : {}),
      args: {
        input: {
          reconnect: 1,
          reconnect_streamed: 1,
          reconnect_delay_max: 5,
        },
      },
    },
    customFilters: {
      extreme_bass: 'bass=g=30:f=90:w=0.6,equalizer=f=60:width_type=h:width=50:g=25,volume=2.2,alimiter=limit=0.98',
    },
    plugins: [
      ytPlugin,
      new SpotifyPlugin(),
      scPlugin,
      new DirectLinkPlugin(),
    ],
  });
  distubeInstance._scPlugin = scPlugin;
  distubeInstance._ytPlugin = ytPlugin;

  client.distube = distubeInstance;

  async function onPlaySongHandler(queue, song) {
    try {
      const isFun =
        queue._funMode ||
        song.metadata?.funMode ||
        song.isFunMode ||
        funModeGuilds.has(queue.id) ||
        (typeof song.url === 'string' && (song.url.endsWith('Av1.mp3') || song.url.endsWith('Av2.mp3')));

      if (isFun) {
        queue._funMode = true;
        const funData = funModeGuilds.get(queue.id);
        if (funData?.message && !queue._nowPlayingMessage) {
          queue._nowPlayingMessage = funData.message;
        }
        // Fun Mode card is already active via slash command reply — never send standard music embed
        if (queue._nowPlayingMessage) return;

        const trackName = song.metadata?.trackName || funData?.trackName || queue._funTrackName || song.name || 'Av1';
        const embed = buildFunModeEmbed(trackName);
        const components = buildFunModeButtons(queue.paused);
        const msg = await queue.textChannel?.send({ embeds: [embed], components });
        queue._nowPlayingMessage = msg;
        return;
      }

      // Normal music playback - ensure funMode state is cleared
      funModeGuilds.delete(queue.id);
      queue._funMode = false;
      clearProgressTimer(queue);

      if (queue._nowPlayingMessage) {
        const prevMsg = queue._nowPlayingMessage;
        queue._nowPlayingMessage = null;
        prevMsg.delete().catch(() => {});
      }

      // Prefer YouTube / Spotify artwork over SoundCloud artwork, then extract dominant bar color
      await resolvePreferredThumbnail(distubeInstance, song);
      if (!song.thumbnail && song.source === 'soundcloud' && scPlugin?.soundcloud?.tracks?.get && song.url) {
        const scTrack = await scPlugin.soundcloud.tracks.get(song.url).catch(() => null);
        const art = scTrack?.artwork_url || scTrack?.user?.avatar_url || null;
        if (art) song.thumbnail = normalizeArtworkUrl(art);
      }
      const artUrl = normalizeArtworkUrl(song.thumbnail || song.metadata?.thumbnail);
      if (artUrl && typeof song._accentColor !== 'number') {
        song._accentColor = await extractDominantColor(artUrl);
      }

      const payload = buildNowPlayingPayload(queue, song);
      const msg = await queue.textChannel?.send(payload);
      queue._nowPlayingMessage = msg;

      if (msg && Number(song?.duration) > 0) {
        queue._progressTimer = setInterval(() => {
          if (!queue.songs?.[0] || queue.stopped || !queue._nowPlayingMessage) {
            clearProgressTimer(queue);
            return;
          }
          if (!queue.paused) refreshNowPlayingMessage(queue);
        }, 5000);
        if (typeof queue._progressTimer.unref === 'function') queue._progressTimer.unref();
      }
    } catch (err) {
      console.error('[PeaceX] [Music] Failed to send playSong embed:', err.message);
    }
  }

  function onFinishQueueHandler(queue) {
    clearProgressTimer(queue);
    if (queue._funMode) return;
    if (queue._nowPlayingMessage) {
      const prevMsg = queue._nowPlayingMessage;
      queue._nowPlayingMessage = null;
      prevMsg.delete().catch(() => {});
    }
    const { channelId } = getSetting(queue.id, 'vc247') || {};
    if (!channelId) {
      queue.textChannel?.send({
        embeds: [warningEmbed({ title: 'Queue Finished', description: 'Queue has ended. Use `/play` to play more songs!' })],
      }).catch(() => {});
    } else if (queue.guild) {
      const botVcId = queue.guild.members?.me?.voice?.channelId;
      if (botVcId && botVcId !== channelId) {
        setTimeout(() => {
          destroyConnection(queue.guild);
          connectToVoice(queue.guild, channelId).catch(() => {});
        }, 1200);
      }
    }
  }

  const lavalinkManager = createLavalinkManager(client, {
    onPlaySong: onPlaySongHandler,
    onFinishSong: async (queue) => {
      clearProgressTimer(queue);
      if (queue._nowPlayingMessage) {
        const prevMsg = queue._nowPlayingMessage;
        queue._nowPlayingMessage = null;
        prevMsg.delete().catch(() => {});
      }
    },
    onFinish: onFinishQueueHandler,
    onDeleteQueue: (queue) => {
      clearProgressTimer(queue);
      if (queue._nowPlayingMessage) {
        const prevMsg = queue._nowPlayingMessage;
        queue._nowPlayingMessage = null;
        prevMsg.delete().catch(() => {});
      }
    },
    onError: (err, queue) => {
      queue?.textChannel?.send({
        embeds: [errorEmbed({ title: 'Music Playback Error', description: `An error occurred: \`${String(err?.message || err).slice(0, 150)}\`` })],
      }).catch(() => {});
    },
  });

  if (lavalinkManager) {
    distubeInstance._lavalink = lavalinkManager;
    const origGetQueue = distubeInstance.getQueue.bind(distubeInstance);
    distubeInstance.getQueue = (guildOrId) => {
      const gid = typeof guildOrId === 'string' ? guildOrId : (guildOrId?.id || guildOrId?.guild?.id);
      const llQueue = gid ? lavalinkManager.getQueue(gid) : null;
      if (llQueue && !llQueue.stopped) return llQueue;
      return origGetQueue(guildOrId);
    };
  }

  // DisTube Events
  distubeInstance.on('playSong', onPlaySongHandler);

  const ffmpegLogs = new Map();

  distubeInstance.on('finishSong', async (queue, song) => {
    clearProgressTimer(queue);
    const elapsed = Number(queue?.currentTime || 0);
    if (elapsed < 3) {
      const tail = queue?.id ? ffmpegLogs.get(queue.id) : null;
      console.warn(
        `[PeaceX] [Music] Song ended early (${elapsed}s): "${song?.name || 'unknown'}" [${song?.source || 'unknown'}]` +
          (tail?.length ? `\n[PeaceX] [FFmpeg tail]: ${tail.join(' | ')}` : '')
      );
    }
    if (queue._funMode) return;
    if (queue._nowPlayingMessage) {
      const prevMsg = queue._nowPlayingMessage;
      queue._nowPlayingMessage = null;
      prevMsg.delete().catch(() => {});
    }
  });

  // Song queue notifications are handled directly by the /play command reply
  distubeInstance.on('addSong', () => {});
  distubeInstance.on('addList', () => {});

  distubeInstance.on('finish', onFinishQueueHandler);

  distubeInstance.on('deleteQueue', (queue) => {
    clearProgressTimer(queue);
    funModeGuilds.delete(queue.id);
    if (queue._nowPlayingMessage) {
      const prevMsg = queue._nowPlayingMessage;
      queue._nowPlayingMessage = null;
      prevMsg.delete().catch(() => {});
    }
  });

  distubeInstance.on('ffmpegDebug', (line) => {
    const text = String(line || '').trim();
    if (!text) return;
    const match = /^\[(\d+)\]\s*(.*)$/.exec(text);
    const key = match ? match[1] : '_global';
    const msgLine = match ? match[2] : text;
    if (!ffmpegLogs.has(key)) ffmpegLogs.set(key, []);
    const buf = ffmpegLogs.get(key);
    buf.push(msgLine);
    if (buf.length > 8) buf.shift();
  });

  distubeInstance.on('error', async (error, queue, song) => {
    const msg = error?.message || String(error);
    const recentFfmpeg = queue?.id ? ffmpegLogs.get(queue.id) : null;
    if (/ffmpeg/i.test(msg) && recentFfmpeg?.length) {
      console.error('[PeaceX] [Music Error]:', msg, '\n[PeaceX] [FFmpeg tail]:', recentFfmpeg.join(' | '));
    } else {
      console.error('[PeaceX] [Music Error]:', msg);
    }

    const isStreamDrop = /183|403|forbidden|status code|invalid data|could not play|could not prepare player|decipher|signature|sign in to confirm|no stream url|not available/i.test(msg);
    const candidate = cleanSearchQuery(song?.name || '');

    // 1. If a non-SoundCloud track (e.g. YouTube) failed at stream prep/FFmpeg, retry once via SoundCloud
    //    after letting DisTube's #handlePlayingError finish any queue.stop() cleanup.
    if (isStreamDrop && song && song.source !== 'soundcloud' && !song._fallbackAttempted && queue?.voiceChannel && candidate) {
      song._fallbackAttempted = true;
      const vc = queue.voiceChannel;
      const tc = queue.textChannel;
      try {
        const fallbackSong = await findPlayableSoundCloudTrack(scPlugin, candidate, { member: song.member });
        if (fallbackSong) {
          fallbackSong._fallbackAttempted = true;
          await new Promise((r) => setTimeout(r, 250));
          await distubeInstance.play(vc, fallbackSong, {
            textChannel: tc,
            member: song.member,
          });
          return;
        }
      } catch {}
    }

    // 2. If a SoundCloud track itself failed (e.g. Go+/encrypted HLS), try an alternate playable SoundCloud upload.
    if (isStreamDrop && song && song.source === 'soundcloud' && !song._scAltAttempted && queue?.voiceChannel && candidate) {
      song._scAltAttempted = true;
      const vc = queue.voiceChannel;
      const tc = queue.textChannel;
      try {
        const altSong = await findPlayableSoundCloudTrack(scPlugin, candidate, {
          member: song.member,
          excludeId: song.id,
        });
        if (altSong) {
          altSong._scAltAttempted = true;
          altSong._fallbackAttempted = true;
          await new Promise((r) => setTimeout(r, 250));
          await distubeInstance.play(vc, altSong, {
            textChannel: tc,
            member: song.member,
          });
          return;
        }
      } catch {}
    }

    const textChannel = queue?.textChannel;
    if (textChannel?.send) {
      textChannel.send({
        embeds: [errorEmbed({ title: 'Music Playback Error', description: `An error occurred: \`${msg.slice(0, 150)}\`` })],
      }).catch(() => {});
    }
  });

  // Native voiceStateUpdate auto-disconnect when VC is empty of human members (respects 24/7)
  client.on('voiceStateUpdate', (oldState, newState) => {
    const guild = oldState.guild || newState.guild;
    const me = guild?.members?.me;
    if (!me?.voice?.channelId) return;

    const botChannel = me.voice.channel;
    if (!botChannel) return;

    const humanCount = botChannel.members.filter((m) => !m.user.bot).size;
    const { channelId: is247 } = getSetting(guild.id, 'vc247') || {};

    if (humanCount === 0 && !is247) {
      if (!emptyTimers.has(guild.id)) {
        const timer = setTimeout(() => {
          emptyTimers.delete(guild.id);
          const currentBotChannel = guild.members?.me?.voice?.channel;
          if (!currentBotChannel) return;
          const currentHumans = currentBotChannel.members.filter((m) => !m.user.bot).size;
          const { channelId: current247 } = getSetting(guild.id, 'vc247') || {};
          if (currentHumans === 0 && !current247) {
            const queue = distubeInstance?.getQueue(guild.id);
            if (queue) queue.stop();
            destroyConnection(guild);
            guild.members.me?.voice?.disconnect().catch(() => {});
            queue?.textChannel?.send({
              embeds: [warningEmbed({ title: 'Voice Channel Empty', description: 'Left the voice channel because everyone left.' })],
            }).catch(() => {});
          }
        }, 60000); // 1 minute delay before leaving
        emptyTimers.set(guild.id, timer);
      }
    } else {
      if (emptyTimers.has(guild.id)) {
        clearTimeout(emptyTimers.get(guild.id));
        emptyTimers.delete(guild.id);
      }
    }
  });

  console.log('[PeaceX] ✓ DisTube Music Engine initialized (YouTube First, Spotify, SoundCloud Fallback, Direct Streams).');
  return distubeInstance;
}

/**
 * Handles all interactive button presses from the Now Playing control panel.
 */
async function handleMusicButton(interaction, client) {
  const member = interaction.member;
  const voiceChannel = member?.voice?.channel;
  const queue = client.distube?.getQueue(interaction.guildId);

  if (!queue) {
    return interaction.reply({
      content: '<a:wrong:1550504971303395430> No active music queue found in this server.',
      flags: MessageFlags.Ephemeral,
    });
  }

  // Caller must be in the same voice channel as the bot
  const botVoiceId = interaction.guild?.members?.me?.voice?.channelId;
  if (!voiceChannel || voiceChannel.id !== botVoiceId) {
    return interaction.reply({
      content: `<a:wrong:1550504971303395430> You must be in the same voice channel (<#${botVoiceId}>) to use the music controls!`,
      flags: MessageFlags.Ephemeral,
    });
  }

  const action = interaction.customId;

  if (action === 'music_fun_pause_resume' || action === 'music_fun_stop') {
    if (!hasFunAccess(interaction.member || interaction.user, interaction.guild)) {
      return interaction.reply({
        content: '<a:wrong:1550504971303395430> You do not have permission to use Fun Mode controls. Only Admins, Owners, and Whitelisted members can access this.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (action === 'music_fun_pause_resume') {
      if (queue.paused) {
        queue.resume();
        await interaction.update({ components: buildFunModeButtons(false) });
      } else {
        queue.pause();
        await interaction.update({ components: buildFunModeButtons(true) });
      }
      return;
    }

    if (action === 'music_fun_stop') {
      funModeGuilds.delete(interaction.guildId);
      queue._funMode = false;
      queue.stop();
      // Do NOT disconnect! Bot stays in VC until user runs /disconnect or all members leave
      const stoppedEmbed = new EmbedBuilder()
        .setColor(0x2b2d31)
        .setTitle('FUN MODE STOPPED')
        .setDescription(`Stopped by <@${interaction.user.id}>.`)
        .setFooter({ text: 'Peace✘ · Fun Mode' })
        .setTimestamp();
      await interaction.update({ embeds: [stoppedEmbed], components: [] });
      return;
    }
  }

  try {
    switch (action) {
      case 'music_pause_resume': {
        if (queue.paused) {
          queue.resume();
          await interaction.reply({ content: `${E.play} Resumed playback.`, flags: MessageFlags.Ephemeral });
        } else {
          queue.pause();
          await interaction.reply({ content: `${E.pause} Paused playback.`, flags: MessageFlags.Ephemeral });
        }
        // Update now playing card if message exists
        refreshNowPlayingMessage(queue);
        break;
      }

      case 'music_skip': {
        if (queue.songs.length <= 1 && !queue.autoplay) {
          queue.stop();
          await interaction.reply({ content: `${E.skip} Skipped track. No more songs left in queue.`, flags: MessageFlags.Ephemeral });
        } else {
          await queue.skip();
          await interaction.reply({ content: `${E.skip} Skipped to the next track.`, flags: MessageFlags.Ephemeral });
        }
        break;
      }

      case 'music_stop': {
        if (queue._nowPlayingMessage) {
          const prevMsg = queue._nowPlayingMessage;
          queue._nowPlayingMessage = null;
          prevMsg.delete().catch(() => {});
        }
        queue.stop();
        const { channelId } = getSetting(interaction.guildId, 'vc247') || {};
        if (!channelId) {
          destroyConnection(interaction.guild);
          interaction.guild.members.me?.voice?.disconnect().catch(() => {});
        }
        await interaction.reply({ content: `${E.wrong} Stopped music playback and cleared the queue.`, flags: MessageFlags.Ephemeral });
        break;
      }

      case 'music_loop': {
        // Cycle mode: 0 -> 1 -> 2 -> 0
        const current = queue.repeatMode;
        const next = (current + 1) % 3;
        queue.setRepeatMode(next);
        const modeName = next === 1 ? `${E.loop} Track Repeat` : next === 2 ? `${E.Repeat} Queue Repeat` : 'Disabled';
        await interaction.reply({ content: `🔁 Loop mode set to: **${modeName}**`, flags: MessageFlags.Ephemeral });
        refreshNowPlayingMessage(queue);
        break;
      }

      case 'music_shuffle': {
        queue.shuffle();
        await interaction.reply({ content: `${E.shuffle} Shuffled the song queue.`, flags: MessageFlags.Ephemeral });
        break;
      }

      case 'music_voldown': {
        const newVol = Math.max(0, queue.volume - 10);
        queue.setVolume(newVol);
        await interaction.reply({ content: `${E.volumedown} Volume decreased to **${newVol}%**.`, flags: MessageFlags.Ephemeral });
        refreshNowPlayingMessage(queue);
        break;
      }

      case 'music_volup': {
        const newVol = Math.min(100, queue.volume + 10);
        queue.setVolume(newVol);
        await interaction.reply({ content: `${E.volumeup} Volume increased to **${newVol}%**.`, flags: MessageFlags.Ephemeral });
        refreshNowPlayingMessage(queue);
        break;
      }

      case 'music_queue': {
        const songs = queue.songs;
        const current = songs[0];
        const upcoming = songs.slice(1, 10);
        const currentReq = current.user ? `<@${current.user.id}>` : 'Unknown';
        const currentLine = `-# ${E.dot} 1: ${(current.name || 'Unknown Track').slice(0, 30)} | ${currentReq} ${current.formattedDuration} ${E.yes}`;

        const upcomingLines = upcoming.map((t, i) => {
          const req = t.user ? `<@${t.user.id}>` : 'Unknown';
          return `-# ${E.dot} ${i + 2}: ${(t.name || 'Unknown Track').slice(0, 30)} | ${req} ${t.formattedDuration}`;
        });

        const list = [currentLine, ...upcomingLines];
        const extra = songs.length > 10 ? `\n...and **${songs.length - 10}** more track(s)` : '';

        const queueEmbed = new EmbedBuilder()
          .setColor(0x353535)
          .setAuthor({ name: 'Queue For Current Player', iconURL: interaction.client.user.displayAvatarURL() })
          .setDescription(list.join('\n') + extra)
          .setFooter({ text: `Total: ${songs.length} tracks ┆ ${queue.formattedDuration}` });

        await interaction.reply({ embeds: [queueEmbed], flags: MessageFlags.Ephemeral });
        break;
      }

      case 'music_filters_menu': {
        const selectMenu = new ActionRowBuilder().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId('music_filter_select')
            .setPlaceholder(`Select Filter`)
            .addOptions([
              { label: 'Reset (Clear Filters)', value: 'off', emoji: E.Autoplay },
              { label: 'BassBoost', value: 'bassboost', emoji: E.volumeup },
              { label: '8D Audio', value: '8d', emoji: '🌀' },
              { label: 'Nightcore', value: 'nightcore', emoji: E.nightmode },
              { label: 'Vaporwave', value: 'vaporwave', emoji: E.sparkles },
              { label: 'Karaoke', value: 'karaoke', emoji: '🎤' },
              { label: 'Tremolo', value: 'tremolo', emoji: '〰️' },
              { label: 'Vibrato', value: 'vibrato', emoji: E.music },
              { label: 'Surround', value: 'surround', emoji: E.volumeup },
            ])
        );
        await interaction.reply({
          content: `${E.audioFilter} Choose an audio filter to apply:`,
          components: [selectMenu],
          flags: MessageFlags.Ephemeral,
        });
        break;
      }

      case 'music_filter_select': {
        const preset = interaction.values?.[0] || 'off';
        const resumePos = Number(queue.currentTime) || 0;
        if (preset === 'off') {
          await queue.filters.clear();
          if (!queue._isLavalink && resumePos > 2 && typeof queue.seek === 'function') {
            await queue.seek(resumePos).catch(() => {});
          }
          await interaction.reply({ content: `${E.audioFilter} All audio filters cleared.`, flags: MessageFlags.Ephemeral });
        } else {
          await queue.filters.clear();
          await queue.filters.add(preset);
          if (!queue._isLavalink && resumePos > 2 && typeof queue.seek === 'function') {
            await queue.seek(resumePos).catch(() => {});
          }
          await interaction.reply({ content: `${E.audioFilter} Applied filter: **${preset}**`, flags: MessageFlags.Ephemeral });
        }
        refreshNowPlayingMessage(queue);
        break;
      }

      case 'music_more_menu': {
        const moreMenu = new ActionRowBuilder().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId('music_more_select')
            .setPlaceholder('Choose a music or player option...')
            .addOptions([
              { label: 'Queue', description: 'View upcoming songs', value: 'queue', emoji: '<:Spotify_Queue_Add:1588122926849462363>' },
              { label: 'Add a song', description: 'Add a track by name or link', value: 'add_song', emoji: '<:add_song:1588122929923629147>' },
              { label: 'Search', description: 'Find tracks to add', value: 'search', emoji: '<a:KR_1gif_search:1588122933421940928>' },
              { label: 'Lyrics', description: 'Show lyrics for the current track', value: 'lyrics', emoji: '<:lyrics:1588122936974512158>' },
              { label: 'Like track', description: 'Save the current track to your liked songs', value: 'like', emoji: '<a:LIKEBUTTON:1550504896745181234>' },
              { label: 'Volume', description: 'Set playback volume', value: 'volume', emoji: '<a:Speaker:1588122940753580032>' },
              { label: 'Seek', description: 'Jump to a position in the track', value: 'seek', emoji: '🎚️' },
              { label: 'Loop', description: 'Cycle loop mode (Off / Track / Queue)', value: 'loop', emoji: '<:loop:1550504901656977440>' },
              { label: 'Autoplay', description: 'Keep music going when the queue ends', value: 'autoplay', emoji: '<:Autoplay:1550504837148319884>' },
            ])
        );
        await interaction.reply({
          components: [moreMenu],
          flags: MessageFlags.Ephemeral,
        });
        break;
      }

      case 'music_more_select': {
        const choice = interaction.values?.[0];
        if (choice === 'queue') {
          const songs = queue.songs;
          const current = songs[0];
          const upcoming = songs.slice(1, 10);
          const currentReq = current.user ? `<@${current.user.id}>` : 'Unknown';
          const currentLine = `-# ${E.dot} 1: ${(current.name || 'Unknown Track').slice(0, 30)} | ${currentReq} ${current.formattedDuration} ${E.yes}`;
          const upcomingLines = upcoming.map((t, i) => {
            const req = t.user ? `<@${t.user.id}>` : 'Unknown';
            return `-# ${E.dot} ${i + 2}: ${(t.name || 'Unknown Track').slice(0, 30)} | ${req} ${t.formattedDuration}`;
          });
          const extra = songs.length > 10 ? `\n...and **${songs.length - 10}** more track(s)` : '';
          const queueEmbed = new EmbedBuilder()
            .setColor(0x353535)
            .setAuthor({ name: 'Queue For Current Player', iconURL: interaction.client.user.displayAvatarURL() })
            .setDescription([currentLine, ...upcomingLines].join('\n') + extra)
            .setFooter({ text: `Total: ${songs.length} tracks ┆ ${queue.formattedDuration}` });
          await interaction.reply({ embeds: [queueEmbed], flags: MessageFlags.Ephemeral });
          break;
        }
        if (choice === 'add_song' || choice === 'search') {
          const modal = new ModalBuilder()
            .setCustomId(`music_modal:${choice}`)
            .setTitle(choice === 'add_song' ? 'Add a Song' : 'Search Tracks')
            .addComponents(
              new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                  .setCustomId('music_query')
                  .setLabel('Song name or URL')
                  .setPlaceholder('e.g. Harleys In Hawaii or YouTube/Spotify link')
                  .setStyle(TextInputStyle.Short)
                  .setRequired(true)
              )
            );
          await interaction.showModal(modal);
          break;
        }
        if (choice === 'volume') {
          const modal = new ModalBuilder()
            .setCustomId('music_modal:volume')
            .setTitle('Set Playback Volume')
            .addComponents(
              new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                  .setCustomId('music_volume')
                  .setLabel('Volume (0 - 100)')
                  .setValue(String(queue.volume ?? 50))
                  .setStyle(TextInputStyle.Short)
                  .setRequired(true)
              )
            );
          await interaction.showModal(modal);
          break;
        }
        if (choice === 'seek') {
          const modal = new ModalBuilder()
            .setCustomId('music_modal:seek')
            .setTitle('Seek Track Position')
            .addComponents(
              new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                  .setCustomId('music_seek')
                  .setLabel('Timestamp (e.g. 1:30 or 90)')
                  .setPlaceholder('0:45')
                  .setStyle(TextInputStyle.Short)
                  .setRequired(true)
              )
            );
          await interaction.showModal(modal);
          break;
        }
        if (choice === 'loop') {
          const next = (queue.repeatMode + 1) % 3;
          queue.setRepeatMode(next);
          const modeName = next === 1 ? 'Track Repeat' : next === 2 ? 'Queue Repeat' : 'Off';
          await interaction.reply({ content: `🔁 Loop mode set to: **${modeName}**`, flags: MessageFlags.Ephemeral });
          refreshNowPlayingMessage(queue);
          break;
        }
        if (choice === 'autoplay') {
          const enabled = queue.toggleAutoplay();
          await interaction.reply({
            content: `♾️ Autoplay is now **${enabled ? 'Enabled' : 'Disabled'}**.`,
            flags: MessageFlags.Ephemeral,
          });
          break;
        }
        if (choice === 'like') {
          const current = queue.songs[0];
          if (!current) {
            await interaction.reply({ content: 'No track is currently playing.', flags: MessageFlags.Ephemeral });
            break;
          }
          const likedPath = path.join(__dirname, '..', '..', 'data', 'likedSongs.json');
          let liked = {};
          try {
            if (fs.existsSync(likedPath)) liked = JSON.parse(fs.readFileSync(likedPath, 'utf8'));
          } catch {}
          const list = Array.isArray(liked[interaction.user.id]) ? liked[interaction.user.id] : [];
          if (!list.some((s) => s.url === current.url)) {
            list.unshift({ name: current.name, url: current.url, savedAt: Date.now() });
            liked[interaction.user.id] = list.slice(0, 100);
            fs.mkdirSync(path.dirname(likedPath), { recursive: true });
            fs.writeFileSync(likedPath, JSON.stringify(liked, null, 2), 'utf8');
          }
          await interaction.reply({
            content: `🤍 Saved **${current.name}** to your liked tracks (${liked[interaction.user.id].length} total).`,
            flags: MessageFlags.Ephemeral,
          });
          break;
        }
        if (choice === 'lyrics') {
          const current = queue.songs[0];
          const cleanTitle = cleanSearchQuery(current?.name || '');
          const parts = cleanTitle.split(/\s*-\s*/);
          const artist = parts.length > 1 ? parts[0].trim() : (current?.uploader?.name || '');
          const title = parts.length > 1 ? parts.slice(1).join(' - ').trim() : cleanTitle;
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          let lyricsText = null;
          if (artist && title) {
            try {
              const resp = await fetch(
                `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`
              );
              if (resp.ok) {
                const data = await resp.json();
                if (data?.lyrics) lyricsText = String(data.lyrics).trim();
              }
            } catch {}
          }
          if (!lyricsText) {
            await interaction.editReply({
              embeds: [warningEmbed({ title: 'Lyrics Not Found', description: `Could not find lyrics for **${cleanTitle || 'this track'}**.` })],
            });
          } else {
            await interaction.editReply({
              embeds: [
                new EmbedBuilder()
                  .setColor(0x2b2d31)
                  .setTitle(`🎵 Lyrics — ${cleanTitle.slice(0, 200)}`)
                  .setDescription(lyricsText.slice(0, 3900)),
              ],
            });
          }
          break;
        }
        break;
      }

      default:
        await interaction.reply({ content: 'Unknown music action.', flags: MessageFlags.Ephemeral });
    }
  } catch (err) {
    console.error(`[PeaceX] [Music Button ${action} Error]:`, err.message);
    if (!interaction.replied && !interaction.deferred) {
      await interaction.reply({
        content: `<a:wrong:1550504971303395430> Action failed: ${err.message}`,
        flags: MessageFlags.Ephemeral,
      }).catch(() => {});
    }
  }
}

async function handleMusicModal(interaction, client) {
  const kind = interaction.customId.split(':')[1];
  const voiceChannel = interaction.member?.voice?.channel;
  const queue = client.distube?.getQueue(interaction.guildId);
  if (!queue || !voiceChannel) {
    return interaction.reply({
      content: '<a:wrong:1550504971303395430> You must be in the active voice channel to use this.',
      flags: MessageFlags.Ephemeral,
    });
  }

  if (kind === 'volume') {
    const raw = Number(interaction.fields.getTextInputValue('music_volume'));
    if (!Number.isFinite(raw) || raw < 0 || raw > 100) {
      return interaction.reply({ content: 'Please enter a volume between 0 and 100.', flags: MessageFlags.Ephemeral });
    }
    const vol = Math.round(raw);
    queue.setVolume(vol);
    return interaction.reply({ content: `🔊 Volume set to **${vol}%**.`, flags: MessageFlags.Ephemeral });
  }

  if (kind === 'seek') {
    const raw = interaction.fields.getTextInputValue('music_seek').trim();
    let seconds = 0;
    if (/^\d+:\d{1,2}$/.test(raw)) {
      const [m, s] = raw.split(':').map(Number);
      seconds = m * 60 + s;
    } else {
      seconds = Number(raw);
    }
    if (!Number.isFinite(seconds) || seconds < 0) {
      return interaction.reply({ content: 'Invalid timestamp. Try `1:30` or `90`.', flags: MessageFlags.Ephemeral });
    }
    await queue.seek(seconds);
    refreshNowPlayingMessage(queue);
    return interaction.reply({ content: `🎚️ Seeked to **${raw}**.`, flags: MessageFlags.Ephemeral });
  }

  if (kind === 'add_song' || kind === 'search') {
    const query = interaction.fields.getTextInputValue('music_query').trim();
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      const { resolved } = await playTrackWithFallback(client, voiceChannel, query, {
        textChannel: interaction.channel,
        member: interaction.member,
      });
      return interaction.editReply({
        content: `➕ Added **${resolved?.name || query}** to the queue!`,
      });
    } catch (err) {
      return interaction.editReply({
        content: `<a:wrong:1550504971303395430> Could not add track: ${err?.message || err}`,
      });
    }
  }
}

async function playFunTrack(interaction, client, trackNumber) {
  const member = interaction.member;
  const voiceChannel = member?.voice?.channel;

  if (!hasFunAccess(member || interaction.user, interaction.guild)) {
    return interaction.reply({
      content: '<a:wrong:1550504971303395430> You do not have permission to use Fun Mode commands. Only Admins, Owners, and Whitelisted members can access this.',
      flags: MessageFlags.Ephemeral,
    });
  }

  if (!voiceChannel) {
    return interaction.reply({
      embeds: [errorEmbed({ description: `You must be in a voice channel to use \`/p${trackNumber}\`!` })],
      flags: MessageFlags.Ephemeral,
    });
  }

  const permissions = voiceChannel.permissionsFor(interaction.guild?.members?.me || client.user);
  if (!permissions?.has(PermissionFlagsBits.Connect) || !permissions?.has(PermissionFlagsBits.Speak)) {
    return interaction.reply({
      embeds: [errorEmbed({ description: 'I do not have permission to **Connect** or **Speak** in your voice channel!' })],
      flags: MessageFlags.Ephemeral,
    });
  }

  const trackName = trackNumber === '2' ? 'Av2' : 'Av1';
  const filePath = path.join(__dirname, 'lib', `${trackName}.mp3`);
  if (!fs.existsSync(filePath)) {
    return interaction.reply({
      embeds: [errorEmbed({ description: `Audio file \`${trackName}.mp3\` not found in \`src/music/lib\`.` })],
      flags: MessageFlags.Ephemeral,
    });
  }

  await interaction.deferReply();

  try {
    const me = interaction.guild?.members?.me;
    const currentBotChannelId = me?.voice?.channelId;
    const distubeVoice = client.distube?.voices?.get(interaction.guildId);
    const isVoiceReady = distubeVoice?.connection?.state?.status === 'ready';

    if (!currentBotChannelId || !isVoiceReady || currentBotChannelId !== voiceChannel.id) {
      destroyConnection(interaction.guild);
    }

    const fileUrl = pathToFileURL(filePath).href;

    const song = new Song(
      {
        source: 'local_file',
        id: fileUrl,
        name: trackName,
        url: fileUrl,
      },
      { member: interaction.member, metadata: { funMode: true, trackName } }
    );
    song.stream.playFromSource = true;
    song.stream.url = fileUrl;

    const replyMsg = await interaction.editReply({
      embeds: [buildFunModeEmbed(trackName)],
      components: buildFunModeButtons(false),
    });

    const existingQueue = client.distube?.getQueue(interaction.guildId);
    if (existingQueue) {
      existingQueue.stop();
    }

    // Register fun mode state on guild BEFORE dispatching playback so playSong never sends standard Now Playing card
    funModeGuilds.set(interaction.guildId, { trackName, message: replyMsg });

    await client.distube?.play(voiceChannel, song, {
      textChannel: interaction.channel,
      member: interaction.member,
      metadata: { funMode: true, trackName },
    });

    const queue = client.distube?.getQueue(interaction.guildId);
    if (queue) {
      queue._funMode = true;
      queue._funTrackName = trackName;
      queue._nowPlayingMessage = replyMsg;
      queue.setRepeatMode(1); // Auto-loop indefinitely
      if (!queue.filters.has('extreme_bass')) {
        queue.filters.add('extreme_bass');
      }
    }
  } catch (err) {
    console.error(`[PeaceX] [P${trackNumber} Error]:`, err);
    return interaction.editReply({
      embeds: [errorEmbed({ title: 'Playback Failed', description: `Could not play track: \`${(err?.message || String(err)).slice(0, 200)}\`` })],
    });
  }
}

async function playTrackWithFallback(client, voiceChannel, query, { textChannel, member } = {}) {
  const distube = client?.distube || distubeInstance;
  if (!distube) throw new Error('Music engine is not initialized');

  // Primary: Lavalink v4 (Shoukaku) when configured and connected
  if (distube._lavalink?.isReady?.()) {
    return distube._lavalink.resolveAndPlay(voiceChannel, query, { textChannel, member });
  }

  let resolved = null;
  try {
    resolved = await distube.handler.resolve(query, { member });
    // Pre-verify stream URL before distube.play() so YouTube decipher/player errors fall back cleanly
    // without racing DisTube's internal #handlePlayingError -> queue.stop().
    if (
      resolved &&
      !Array.isArray(resolved.songs) &&
      resolved.source !== 'soundcloud' &&
      typeof distube.handler?.attachStreamInfo === 'function'
    ) {
      await distube.handler.attachStreamInfo(resolved);
    }
    await distube.play(voiceChannel, resolved, { textChannel, member });
    return { resolved, source: resolved?.source || 'youtube' };
  } catch (primaryErr) {
    // Do not retry Voice Connect errors or local files
    if (primaryErr?.errorCode === 'VOICE_CONNECT_FAILED') {
      throw primaryErr;
    }

    const scPlugin =
      distube._scPlugin ||
      (Array.isArray(distube.plugins)
        ? distube.plugins.find((p) => p?.constructor?.name === 'SoundCloudPlugin')
        : null);

    const isDirectUrl = /^https?:\/\/soundcloud\.com\//i.test(query);
    if (!scPlugin || typeof scPlugin.searchSong !== 'function' || isDirectUrl) {
      throw primaryErr;
    }

    const searchCandidate = cleanSearchQuery(
      resolved?.name && !/^https?:\/\//i.test(resolved.name) ? resolved.name : query
    );
    if (!searchCandidate) throw primaryErr;

    console.warn(`[PeaceX] [Music] Primary YouTube lookup failed (${primaryErr?.message || primaryErr}), trying SoundCloud fallback for "${searchCandidate}"`);
    const scSong = await findPlayableSoundCloudTrack(scPlugin, searchCandidate, { member });
    if (!scSong) {
      throw primaryErr;
    }

    if (resolved?.thumbnail) {
      scSong._preferredThumbnail = resolved.thumbnail;
      scSong.thumbnail = resolved.thumbnail;
    }

    await distube.play(voiceChannel, scSong, { textChannel, member });
    return { resolved: scSong, source: 'soundcloud' };
  }
}

module.exports = {
  initMusic,
  getDisTube,
  parseYouTubeCookies,
  cleanSearchQuery,
  rewriteM3u8Urls,
  ensureStreamProxy,
  patchSoundCloudStreamResolver,
  findPlayableSoundCloudTrack,
  playTrackWithFallback,
  buildMusicButtons,
  buildNowPlayingEmbed,
  buildProgressBar,
  buildNowPlayingPayload,
  buildFunModeEmbed,
  buildFunModeButtons,
  playFunTrack,
  handleMusicButton,
  handleMusicModal,
};
