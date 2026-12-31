import { describe, it, expect, vi } from 'vitest';
import { MessageFlags, ComponentType } from 'discord.js';
import {
  buildMusicButtons,
  buildNowPlayingEmbed,
  buildProgressBar,
  buildNowPlayingPayload,
  handleMusicButton,
  parseYouTubeCookies,
  cleanSearchQuery,
  rewriteM3u8Urls,
  patchSoundCloudStreamResolver,
  findPlayableSoundCloudTrack,
  playTrackWithFallback,
} from '../src/music/player';
import { YouTubePlugin } from '../src/music/youtubePlugin';
import playCommand from '../src/commands/music/play';
const {
  buildSearchIdentifier,
  mapTrackToSong,
  formatDuration,
  LAVALINK_FILTER_PRESETS,
} = require('../src/music/lavalink');
import pauseCommand from '../src/commands/music/pause';
import resumeCommand from '../src/commands/music/resume';
import skipCommand from '../src/commands/music/skip';
import queueCommand from '../src/commands/music/queue';
import nowplayingCommand from '../src/commands/music/nowplaying';
import volumeCommand from '../src/commands/music/volume';
import loopCommand from '../src/commands/music/loop';
import shuffleCommand from '../src/commands/music/shuffle';
import filterCommand from '../src/commands/music/filter';
import seekCommand from '../src/commands/music/seek';

describe('Music System & Interactive Button Controls', () => {
  it('exports valid slash command builders for all music commands', () => {
    const commands = [
      playCommand,
      pauseCommand,
      resumeCommand,
      skipCommand,
      queueCommand,
      nowplayingCommand,
      volumeCommand,
      loopCommand,
      shuffleCommand,
      filterCommand,
      seekCommand,
    ];

    for (const cmd of commands) {
      expect(cmd.data).toBeDefined();
      expect(typeof cmd.data.name).toBe('string');
      expect(typeof cmd.data.description).toBe('string');
      expect(typeof cmd.execute).toBe('function');
    }
  });

  it('builds interactive button rows with correct custom IDs, emoji-only for controls, and label-only for stop', () => {
    const mockQueue = {
      paused: false,
      repeatMode: 0,
    };

    const rows = buildMusicButtons(mockQueue);
    expect(rows.length).toBe(2);

    // Row 1: Filter StringSelectMenu
    expect(rows[0].components[0].data.custom_id).toBe('music_filter_select');
    expect(rows[0].components[0].data.placeholder).toBe('Reset filters');

    // Row 2: 4 clean buttons (Pause/Resume, Skip, ✘ Stop, ••• More)
    const row2Buttons = rows[1].components.map((c) => c.data.custom_id);
    expect(row2Buttons).toEqual(['music_pause_resume', 'music_skip', 'music_stop', 'music_more_menu']);

    // Verify Stop button has ✘ label only (no emoji) and Danger style
    const stopBtn = rows[1].components.find((c) => c.data.custom_id === 'music_stop');
    expect(stopBtn.data.label).toBe('✘');
    expect(stopBtn.data.emoji).toBeUndefined();
    expect(stopBtn.data.style).toBe(4); // ButtonStyle.Danger

    const moreBtn = rows[1].components.find((c) => c.data.custom_id === 'music_more_menu');
    expect(moreBtn.data.label).toBe('•••');
    expect(moreBtn.data.style).toBe(2); // ButtonStyle.Secondary

    // Verify Pause and Skip use Secondary style (no background color) and emojis only
    const emojiButtons = rows[1].components.filter((c) => c.data.custom_id === 'music_pause_resume' || c.data.custom_id === 'music_skip');
    for (const btn of emojiButtons) {
      expect(btn.data.label).toBeUndefined();
      expect(btn.data.emoji).toBeDefined();
      expect(btn.data.style).toBe(2); // ButtonStyle.Secondary
    }
  });

  it('builds now playing embed with track metadata and status', () => {
    const mockQueue = {
      paused: false,
      repeatMode: 1,
      volume: 80,
      songs: [{ name: 'Test Song', url: 'https://youtube.com', formattedDuration: '3:30', user: { id: '123' } }],
      filters: { names: ['bassboost'] },
    };

    const embed = buildNowPlayingEmbed(mockQueue, mockQueue.songs[0]);
    expect(embed.data.description).toContain('Test Song');
    expect(embed.data.description).toContain('https://youtube.com');
    expect(embed.data.description).toContain('3:30');
    expect(embed.data.description).toContain('80%');
    expect(embed.data.description).toContain('Track Repeat');
  });

  it('rejects button interaction if member is not in the same voice channel', async () => {
    const replyMock = vi.fn().mockResolvedValue(true);
    const mockInteraction = {
      guildId: 'g1',
      member: {
        voice: { channel: { id: 'vc1' } },
      },
      guild: {
        members: {
          me: { voice: { channelId: 'vc2' } },
        },
      },
      customId: 'music_skip',
      reply: replyMock,
    };

    const mockClient = {
      distube: {
        getQueue: () => ({ songs: [{ name: 'Song 1' }] }),
      },
    };

    await handleMusicButton(mockInteraction, mockClient);
    expect(replyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.stringContaining('same voice channel'),
      })
    );
  });

  it('validates and extracts YouTube URLs cleanly with YouTubePlugin', async () => {
    const plugin = new YouTubePlugin();
    expect(plugin.type).toBe('info-extractor');

    // Positive validations
    expect(plugin.validate('https://www.youtube.com/watch?v=z5y8Clp_TdE')).toBe(true);
    expect(plugin.validate('https://youtu.be/z5y8Clp_TdE')).toBe(true);
    expect(plugin.validate('https://www.youtube.com/shorts/z5y8Clp_TdE')).toBe(true);
    expect(plugin.validate('https://music.youtube.com/watch?v=z5y8Clp_TdE')).toBe(true);

    // Negative validations
    expect(plugin.validate('https://open.spotify.com/track/123')).toBe(false);
    expect(plugin.validate('https://soundcloud.com/artist/track')).toBe(false);
    expect(plugin.validate('not a url')).toBe(false);

    // Resolution & search query generation
    const song = await plugin.resolve('https://www.youtube.com/watch?v=z5y8Clp_TdE');
    expect(song.source).toBe('youtube');
    expect(song.stream.playFromSource).toBe(false);
    expect(song.url).toBe('https://www.youtube.com/watch?v=z5y8Clp_TdE');
    expect(song.thumbnail).toContain('z5y8Clp_TdE');

    const query = plugin.createSearchQuery(song);
    expect(typeof query).toBe('string');
    expect(query.length).toBeGreaterThan(0);
  });

  it('parses YOUTUBE_COOKIE and cleans noisy song search queries', () => {
    expect(parseYouTubeCookies('SID=abc123; HSID=xyz789')).toEqual([
      { name: 'SID', value: 'abc123' },
      { name: 'HSID', value: 'xyz789' },
    ]);
    expect(parseYouTubeCookies('[{"name":"SAPISID","value":"v1"}]')).toEqual([
      { name: 'SAPISID', value: 'v1' },
    ]);
    expect(parseYouTubeCookies('')).toBeUndefined();

    expect(cleanSearchQuery('Mozhigalin Mounathiley (Official Video) | Ragul T')).toBe('Mozhigalin Mounathiley');
    expect(cleanSearchQuery('Arabic Kuthu [Lyrical Video]')).toBe('Arabic Kuthu');
  });

  it('plays via YouTube first and falls back to SoundCloud when YouTube fails', async () => {
    const ytSong = { name: 'Mozhigalin Mounathiley', source: 'youtube' };
    const scSong = { name: 'Mozhigalin Mounathiley (SC)', source: 'soundcloud' };

    // 1. Primary YouTube succeeds
    const mockClientOk = {
      distube: {
        handler: { resolve: vi.fn(async () => ytSong) },
        play: vi.fn(async () => true),
        _scPlugin: { searchSong: vi.fn() },
      },
    };
    const res1 = await playTrackWithFallback(mockClientOk, { id: 'vc1' }, 'Mozhigalin Mounathiley', {});
    expect(res1.source).toBe('youtube');
    expect(mockClientOk.distube._scPlugin.searchSong).not.toHaveBeenCalled();

    // 2. Primary YouTube fails -> falls back to SoundCloud cleanly
    const mockClientFallback = {
      distube: {
        handler: { resolve: vi.fn(async () => { throw new Error('Sign in to confirm you are not a bot'); }) },
        play: vi.fn(async () => true),
        _scPlugin: { searchSong: vi.fn(async () => scSong) },
      },
    };
    const res2 = await playTrackWithFallback(mockClientFallback, { id: 'vc1' }, 'Mozhigalin Mounathiley (Official Audio)', {});
    expect(res2.source).toBe('soundcloud');
    expect(mockClientFallback.distube._scPlugin.searchSong).toHaveBeenCalledWith('Mozhigalin Mounathiley', { member: undefined });
    expect(mockClientFallback.distube.play).toHaveBeenCalledWith({ id: 'vc1' }, scSong, { textChannel: undefined, member: undefined });
  });

  it('prefers progressive MP3 SoundCloud streams and falls back to default HLS resolver', async () => {
    const origGetStreamURL = vi.fn(async () => 'https://cf-hls-media.sndcdn.com/playlist/fallback.m3u8');
    const streamLink = vi.fn(async () => 'https://cf-media.sndcdn.com/progressive.mp3');
    const mockScPlugin = {
      soundcloud: { util: { streamLink } },
      getStreamURL: origGetStreamURL,
    };

    patchSoundCloudStreamResolver(mockScPlugin);
    const url1 = await mockScPlugin.getStreamURL({ url: 'https://soundcloud.com/katyperry/harleys-in-hawaii' });
    expect(url1).toBe('https://cf-media.sndcdn.com/progressive.mp3');
    expect(streamLink).toHaveBeenCalledWith('https://soundcloud.com/katyperry/harleys-in-hawaii', 'progressive');
    expect(origGetStreamURL).not.toHaveBeenCalled();

    // When progressive returns null, falls back to original HLS resolver
    streamLink.mockResolvedValueOnce(null);
    const url2 = await mockScPlugin.getStreamURL({ url: 'https://soundcloud.com/katyperry/legendary-lovers' });
    expect(url2).toBe('https://cf-hls-media.sndcdn.com/playlist/fallback.m3u8');
    expect(origGetStreamURL).toHaveBeenCalledTimes(1);

    // Rejects encrypted CBCS streams so FFmpeg never segfaults on them
    streamLink.mockResolvedValueOnce(null);
    origGetStreamURL.mockResolvedValueOnce('https://playback.media-streaming.soundcloud.cloud/cbcs/RZkTCXLUfEwD/aac_160k/playlist.m3u8');
    await expect(mockScPlugin.getStreamURL({ url: 'https://soundcloud.com/katyperry/harleys-in-hawaii' })).rejects.toThrow(/CBCS/i);
  });

  it('skips CBCS-encrypted SoundCloud candidates and picks the first playable track', async () => {
    const cbcsSong = { id: '1', name: 'Harleys In Hawaii', url: 'https://soundcloud.com/katyperry/harleys-in-hawaii' };
    const playableSong = { id: '2', name: 'Harleys In Hawaii (Audio)', url: 'https://soundcloud.com/user/harleys-in-hawaii' };
    const mockScPlugin = {
      search: vi.fn(async () => [cbcsSong, playableSong]),
      getStreamURL: vi.fn(async (song) => {
        if (song.id === '1') throw new Error('Encrypted SoundCloud stream (CBCS) is not playable');
        return 'https://cf-media.sndcdn.com/playable.mp3';
      }),
    };

    const chosen = await findPlayableSoundCloudTrack(mockScPlugin, 'Katy Perry - Harleys In Hawaii');
    expect(chosen).toBe(playableSong);
  });

  it('rewrites HLS m3u8 segment and EXT-X-MAP URIs through the local HTTP stream proxy', () => {
    const sampleM3u8 = [
      '#EXTM3U',
      '#EXT-X-VERSION:7',
      '#EXT-X-MAP:URI="init.mp4?token=abc"',
      '#EXTINF:4.0,',
      'seg-001.m4s?token=abc',
      '#EXTINF:4.0,',
      'https://cdn.example.com/seg-002.m4s',
      '#EXT-X-ENDLIST',
    ].join('\n');

    const rewritten = rewriteM3u8Urls(
      sampleM3u8,
      'https://playback.media-streaming.soundcloud.cloud/track/aac_160k/playlist.m3u8',
      'http://127.0.0.1:45678'
    );

    expect(rewritten).toContain('#EXT-X-MAP:URI="http://127.0.0.1:45678/seg?u=https%3A%2F%2Fplayback.media-streaming.soundcloud.cloud%2Ftrack%2Faac_160k%2Finit.mp4%3Ftoken%3Dabc"');
    expect(rewritten).toContain('http://127.0.0.1:45678/seg?u=https%3A%2F%2Fplayback.media-streaming.soundcloud.cloud%2Ftrack%2Faac_160k%2Fseg-001.m3u8%3Ftoken%3Dabc'.replace('m3u8', 'm4s'));
    expect(rewritten).toContain('http://127.0.0.1:45678/seg?u=https%3A%2F%2Fcdn.example.com%2Fseg-002.m4s');
  });

  it('builds Spotify-style Components V2 Now Playing card with progress bar and thumbnail', () => {
    expect(buildProgressBar(0, 200, 10)).toBe('♫┈┈┈┈┈┈┈┈┈');
    expect(buildProgressBar(100, 200, 10)).toBe('━━━━━♫┈┈┈┈');

    const mockQueue = {
      paused: false,
      repeatMode: 1,
      volume: 70,
      currentTime: 90,
      formattedCurrentTime: '01:30',
      songs: [
        {
          name: 'Sunday Morning',
          url: 'https://soundcloud.com/artist/sunday-morning',
          thumbnail: 'https://i1.sndcdn.com/artworks-123-large.jpg',
          formattedDuration: '03:00',
          duration: 180,
          uploader: { name: 'Hidden Jewels' },
          user: { id: '999' },
          _accentColor: 0xab4512,
        },
      ],
      filters: { names: ['bassboost'] },
    };

    const payload = buildNowPlayingPayload(mockQueue, mockQueue.songs[0]);
    expect(payload.flags & MessageFlags.IsComponentsV2).toBeTruthy();
    expect(payload.files?.[0]?.name).toBe('progress.png');
    expect(Buffer.isBuffer(payload.files?.[0]?.attachment)).toBe(true);

    const json = payload.components[0].toJSON();
    expect(json.accent_color).toBe(0x2b2d31);
    const section = json.components.find((c) => c.type === ComponentType.Section);
    expect(section).toBeDefined();
    expect(section.accessory.type).toBe(ComponentType.Thumbnail);
    expect(section.accessory.media.url).toBe('https://i1.sndcdn.com/artworks-123-t500x500.jpg');
    const gallery = json.components.find((c) => c.type === ComponentType.MediaGallery);
    expect(gallery).toBeDefined();
    expect(gallery.items[0].media.url).toBe('attachment://progress.png');

    const allText = [
      ...section.components.map((c) => c.content),
      ...json.components.filter((c) => c.type === ComponentType.TextDisplay).map((c) => c.content),
    ].join('\n');
    expect(allText).toContain('Peace✘ Music <a:Logo_Ani_Spotify:1587573080665100439>');
    expect(allText).not.toContain('NOW PLAYING');
    expect(allText).toContain('Sunday Morning');
    expect(allText).toContain('Hidden Jewels');
    expect(allText).not.toContain('▶️');
    expect(allText).not.toContain('Filter:');
    expect(allText).not.toContain(':play:');
    expect(allText).not.toContain(':volumeup:');
  });

  it('creates 24/7 Move Here / Cancel prompt and handles Cancel cleanly', async () => {
    const prompt = playCommand.createMovePrompt('g1', 'user-1', 'vc-target', 'vc-247', 'Harleys In Hawaii');
    expect(prompt.components[0].components.map((b) => b.data.label)).toEqual(['Move Here', 'Cancel']);

    const updateMock = vi.fn().mockResolvedValue(true);
    await playCommand.handleMusicMoveButton(
      {
        customId: `music_move_cancel:${prompt.token}`,
        user: { id: 'user-1' },
        update: updateMock,
      },
      {}
    );
    expect(updateMock).toHaveBeenCalledWith(expect.objectContaining({ components: [] }));
  });

  it('routes /play to Lavalink when ready and maps Lavalink v4 tracks cleanly', async () => {
    expect(buildSearchIdentifier('Harleys In Hawaii')).toBe('ytmsearch:Harleys In Hawaii');
    expect(buildSearchIdentifier('https://open.spotify.com/track/123')).toBe('https://open.spotify.com/track/123');
    expect(formatDuration(185000)).toBe('03:05');
    expect(LAVALINK_FILTER_PRESETS.bassboost.equalizer.length).toBeGreaterThan(0);

    const mapped = mapTrackToSong(
      {
        encoded: 'abc123',
        info: {
          title: 'Idhu Varai',
          author: 'Yuvan Shankar Raja',
          uri: 'https://www.youtube.com/watch?v=xyz123',
          identifier: 'xyz123',
          sourceName: 'youtube',
          length: 285000,
        },
      },
      { id: 'u1', user: { id: 'u1' } }
    );
    expect(mapped.name).toBe('Idhu Varai');
    expect(mapped.thumbnail).toBe('https://i.ytimg.com/vi/xyz123/hqdefault.jpg');
    expect(mapped.formattedDuration).toBe('04:45');

    const resolveAndPlay = vi.fn(async () => ({ resolved: mapped, source: 'lavalink' }));
    const mockClient = {
      distube: {
        _lavalink: { isReady: () => true, resolveAndPlay },
      },
    };
    const res = await playTrackWithFallback(mockClient, { id: 'vc1' }, 'Idhu Varai', {});
    expect(res.source).toBe('lavalink');
    expect(resolveAndPlay).toHaveBeenCalledTimes(1);
  });
});
