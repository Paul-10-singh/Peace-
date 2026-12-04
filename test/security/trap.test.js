import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const settings = require('../../src/utils/settings');
const trap = require('../../src/security/trap');
const setCmd = require('../../src/commands/security/set');

describe('Zero-Trust Honeypot Trap System (/set trap)', () => {
  const guildId = 'guild_trap_999';
  const ownerId = 'owner_100';
  const adminId = 'admin_200';
  const offenderId = 'user_300';
  const trapChannelId = 'ch_trap_400';

  beforeEach(() => {
    settings.set(guildId, 'trap', {
      enabled: false,
      channelId: null,
      messageId: null,
      trappedUsers: {},
    });
  });

  it('registers /set trap command with channel option', () => {
    const json = setCmd.data.toJSON();
    expect(json.name).toBe('set');
    const trapSub = json.options.find((o) => o.name === 'trap');
    expect(trapSub).toBeDefined();
    expect(trapSub.options[0].name).toBe('channel');
    expect(trapSub.options[0].required).toBe(true);
  });

  it('sets up trap channel via /set trap and posts Honeypot warning + Revive Me button', async () => {
    let channelMsg = null;
    const mockChannel = {
      id: trapChannelId,
      name: 'scam-trap',
      isTextBased: () => true,
      send: vi.fn(async (payload) => {
        channelMsg = payload;
        return { id: 'msg_trap_warning_1' };
      }),
    };

    let edited = null;
    const mockInteraction = {
      guild: { id: guildId, name: 'TNC OFFICIAL', ownerId },
      user: { id: adminId },
      client: { user: { displayAvatarURL: () => 'https://cdn.example.com/bot.png' } },
      options: {
        getSubcommand: () => 'trap',
        getChannel: () => mockChannel,
      },
      deferReply: vi.fn(async () => true),
      editReply: vi.fn(async (p) => { edited = p; return p; }),
    };

    await setCmd.execute(mockInteraction, mockInteraction.client);

    const saved = settings.get(guildId, 'trap');
    expect(saved.enabled).toBe(true);
    expect(saved.channelId).toBe(trapChannelId);
    expect(saved.messageId).toBe('msg_trap_warning_1');

    expect(channelMsg).not.toBeNull();
    expect(channelMsg.embeds[0].data.title).toContain('RESTRICTED SECURITY TRAP');
    expect(channelMsg.components[0].components[0].data.label).toBe('Revive Me');
    expect(channelMsg.components[0].components[0].data.custom_id).toBe(`trap_revive_btn:${guildId}`);
    expect(edited.embeds[0].data.title).toContain('Security Trap Armed');
  });

  it('traps any message (links/images/text), deletes it, applies 1-day timeout, and DMs Owner + User', async () => {
    settings.set(guildId, 'trap', {
      enabled: true,
      channelId: trapChannelId,
      messageId: 'msg_warn',
      trappedUsers: {},
    });

    let ownerDm = null;
    let userDm = null;

    const mockOwner = {
      id: ownerId,
      send: vi.fn(async (p) => { ownerDm = p; return true; }),
    };

    const mockGuild = {
      id: guildId,
      name: 'TNC OFFICIAL',
      ownerId,
      iconURL: () => 'https://cdn.example.com/guild.png',
    };

    const mockMember = {
      id: offenderId,
      moderatable: true,
      timeout: vi.fn(async () => true),
    };

    const mockMessage = {
      guild: mockGuild,
      channel: { id: trapChannelId, name: 'scam-trap' },
      author: {
        id: offenderId,
        bot: false,
        tag: 'HackedUser#0001',
        username: 'HackedUser',
        displayAvatarURL: () => 'https://cdn.example.com/user.png',
        send: vi.fn(async (p) => { userDm = p; return true; }),
      },
      member: mockMember,
      content: 'https://free-nitro-scam.xyz claim now!',
      attachments: new Map([
        ['att1', { name: 'scam.gif', contentType: 'image/gif' }],
      ]),
      delete: vi.fn(async () => true),
    };

    const mockClient = {
      guilds: { cache: new Map([[guildId, mockGuild]]) },
      users: {
        fetch: vi.fn(async (id) => (id === ownerId ? mockOwner : null)),
      },
    };

    const intercepted = await trap.handleTrapMessage(mockClient, mockMessage);

    expect(intercepted).toBe(true);
    expect(mockMessage.delete).toHaveBeenCalledTimes(1);
    expect(mockMember.timeout).toHaveBeenCalledWith(
      trap.ONE_DAY_MS,
      expect.stringContaining('Security Trap')
    );

    expect(ownerDm).not.toBeNull();
    expect(ownerDm.embeds[0].data.title).toContain('Security Trap Triggered');
    expect(ownerDm.embeds[0].data.description).toContain(offenderId);
    expect(ownerDm.embeds[0].data.description).toContain('scam.gif');

    expect(userDm).not.toBeNull();
    expect(userDm.embeds[0].data.description).toContain('1-Day Timeout');
    expect(userDm.components[0].components[0].data.label).toBe('Revive Me');
    expect(userDm.components[0].components[0].data.custom_id).toBe(`trap_revive_btn:${guildId}`);
  });

  it('opens verification modal on Revive Me click and removes timeout when human check passes', async () => {
    settings.set(guildId, 'trap', {
      enabled: true,
      channelId: trapChannelId,
      messageId: 'msg_warn',
      trappedUsers: {
        [offenderId]: {
          trappedAt: Date.now(),
          expiresAt: Date.now() + trap.ONE_DAY_MS,
          question: '5 + 4',
          answer: '9',
        },
      },
    });

    const mockMember = {
      id: offenderId,
      communicationDisabledUntilTimestamp: Date.now() + 60_000,
      timeout: vi.fn(async () => true),
    };

    const mockGuild = {
      id: guildId,
      name: 'TNC OFFICIAL',
      members: {
        cache: new Map([[offenderId, mockMember]]),
        fetch: vi.fn(async () => mockMember),
      },
    };

    const mockClient = {
      guilds: { cache: new Map([[guildId, mockGuild]]) },
    };

    let shownModal = null;
    const btnInteraction = {
      customId: `trap_revive_btn:${guildId}`,
      user: { id: offenderId },
      showModal: vi.fn(async (m) => { shownModal = m; return true; }),
      reply: vi.fn(async () => true),
    };

    await trap.handleTrapReviveButton(btnInteraction, mockClient);
    expect(shownModal).not.toBeNull();
    expect(shownModal.data.custom_id).toBe(`trap_revive_modal:${guildId}`);

    let modalReply = null;
    const modalInteraction = {
      customId: `trap_revive_modal:${guildId}`,
      user: { id: offenderId },
      fields: {
        getTextInputValue: () => '9',
      },
      reply: vi.fn(async (p) => { modalReply = p; return p; }),
    };

    await trap.handleTrapReviveModal(modalInteraction, mockClient);

    expect(mockMember.timeout).toHaveBeenCalledWith(null, expect.stringContaining('Revive'));
    expect(modalReply.content).toContain('Revived');
    expect(settings.get(guildId, 'trap').trappedUsers[offenderId]).toBeUndefined();
  });
});
