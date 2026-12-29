import { describe, it, expect, beforeEach } from 'vitest';
import { MessageFlags, ComponentType } from 'discord.js';
const {
  DEFAULT_CATEGORIES,
  getCategories,
  addCategory,
  removeCategory,
  resetCategories,
  updateConfig,
} = require('../src/utils/tickets');
const { buildPanelContent, buildTranscriptLogPayload } = require('../src/commands/moderation/ticketpanel');
const { generateTranscript } = require('../src/utils/transcript');

describe('Customizable Ticket System & Discord HTML Transcripts', () => {
  const guildA = 'test-guild-ticket-a';
  const guildB = 'test-guild-ticket-b';

  beforeEach(() => {
    resetCategories(guildA);
    resetCategories(guildB);
    updateConfig(guildA, { bannerUrl: null, helpChannel: null, rulesUrl: null, prefix: 'PX' });
  });

  it('provides the 4 default categories and isolates custom categories per server', () => {
    expect(DEFAULT_CATEGORIES.map((c) => c.label)).toEqual([
      'General Support',
      'Report / Scam',
      'Guild Joining',
      'Partnership',
    ]);

    const added = addCategory(guildA, { label: 'Item Lost', emoji: '🎒', description: 'Recover lost items' });
    expect(added.ok).toBe(true);
    expect(getCategories(guildA).some((c) => c.label === 'Item Lost')).toBe(true);
    expect(getCategories(guildB).some((c) => c.label === 'Item Lost')).toBe(false);

    const removed = removeCategory(guildA, added.category.id);
    expect(removed.ok).toBe(true);
    expect(getCategories(guildA).some((c) => c.label === 'Item Lost')).toBe(false);
  });

  it('builds Components V2 panel and omits MediaGallery when bannerUrl is not set', () => {
    const guild = { id: guildA, name: 'Vagos Roleplay' };
    const noBanner = buildPanelContent({}, guild);
    expect(noBanner.flags & MessageFlags.IsComponentsV2).toBeTruthy();

    const jsonNoBanner = noBanner.components[0].toJSON();
    const hasGalleryNoBanner = jsonNoBanner.components.some((c) => c.type === ComponentType.MediaGallery);
    expect(hasGalleryNoBanner).toBe(false);

    updateConfig(guildA, { bannerUrl: 'https://cdn.discordapp.com/attachments/1/2/banner.png' });
    const withBanner = buildPanelContent({}, guild);
    const jsonWithBanner = withBanner.components[0].toJSON();
    const hasGalleryWithBanner = jsonWithBanner.components.some((c) => c.type === ComponentType.MediaGallery);
    expect(hasGalleryWithBanner).toBe(true);
  });

  it('builds Components V2 transcript log card with FileBuilder and category type', () => {
    const payload = buildTranscriptLogPayload({
      ticketLabel: 'PX-0042',
      creatorId: '111111',
      closedById: '222222',
      categoryLabel: 'Report / Scam',
      htmlBuffer: Buffer.from('<html></html>'),
    });

    expect(payload.flags & MessageFlags.IsComponentsV2).toBeTruthy();
    expect(payload.files[0].name).toBe('transcript-PX-0042.html');

    const json = payload.components[0].toJSON();
    const textJoined = json.components
      .filter((c) => c.type === ComponentType.TextDisplay)
      .map((c) => c.content)
      .join('\n');
    expect(textJoined).toContain('PX-0042');
    expect(textJoined).toContain('<@111111>');
    expect(textJoined).toContain('<@222222>');
    expect(textJoined).toContain('Report / Scam');
    expect(json.components.some((c) => c.type === ComponentType.File)).toBe(true);
  });

  it('generates Discord dark-theme HTML transcript with server header and mentions', async () => {
    const fakeGuild = {
      name: 'PeaceX HQ',
      iconURL: () => 'https://cdn.discordapp.com/icons/1/abc.png',
      members: { cache: new Map([['10', { displayName: 'ACE XD', user: { username: 'paul.code' } }]]) },
      roles: { cache: new Map([['20', { name: 'Ticket Staff', hexColor: '#faa61a' }]]) },
      channels: { cache: new Map() },
    };
    const fakeMessages = new Map([
      [
        'm1',
        {
          id: 'm1',
          system: false,
          createdTimestamp: Date.now(),
          author: { id: '10', username: 'paul.code', bot: false, displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png' },
          member: { displayName: 'ACE XD', displayHexColor: '#eb459e' },
          guild: fakeGuild,
          content: 'Hello <@10> and <@&20>',
          embeds: [],
          attachments: new Map(),
          mentions: { users: new Map(), roles: new Map(), channels: new Map() },
        },
      ],
    ]);
    const fakeChannel = {
      name: 'ticket-general-support-0001',
      guild: fakeGuild,
      messages: { fetch: async () => fakeMessages },
    };

    const html = await generateTranscript({ user: { id: 'bot' } }, fakeChannel);
    expect(html).toContain('#313338');
    expect(html).toContain('PeaceX HQ');
    expect(html).toContain('#ticket-general-support-0001');
    expect(html).toContain('@ACE XD');
    expect(html).toContain('@Ticket Staff');
  });
});
