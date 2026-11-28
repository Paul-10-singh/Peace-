import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const settings = require('../../src/utils/settings.js');
const antiBot = require('../../src/security/antiBot.js');
const antibotCmd = require('../../src/commands/security/antibot.js');
const securityPanel = require('../../src/utils/securityPanel.js');

const {
  isBotWhitelisted,
  listWhitelistedBots,
  whitelistBot,
  unwhitelistBot,
  recordAdminStrike,
  getAdminStrikes,
  clearAdminStrikes,
  clearHandledBots,
  formatOwnerWhitelistCard,
  formatAdminWarningCard,
  formatAdminKickedCard,
  formatOwnerBotBlockedCard,
  handleBotJoin,
} = antiBot;

describe('Zero-Trust Anti-Bot Defense System', () => {
  const guildId = 'guild_antibot_123';
  const ownerId = 'owner_999999999';
  const adminId = 'admin_888888888';
  const rogueBotId = 'bot_777777777';
  const approvedBotId = 'bot_666666666';

  beforeEach(() => {
    clearHandledBots();
    settings.set(guildId, 'security', {
      enabled: true,
      antiBot: {
        enabled: true,
        whitelistedBots: [],
        strikes: {},
      },
    });
  });

  describe('Whitelist Management & Owner DM Notification', () => {
    it('whitelists a bot and dispatches a clean Markdown Card DM (non-embed) to the Server Owner', async () => {
      let ownerDmSent = null;

      const mockOwner = {
        id: ownerId,
        send: vi.fn(async (payload) => {
          ownerDmSent = payload;
          return true;
        }),
      };

      const mockClient = {
        users: {
          fetch: vi.fn(async (id) => (id === ownerId ? mockOwner : null)),
        },
      };

      const mockGuild = {
        id: guildId,
        name: 'TNC OFFICIAL',
        ownerId,
      };

      const mockAdmin = {
        id: adminId,
        tag: 'ACE_XD#0001',
        username: 'ACE_XD',
      };

      const mockBot = {
        id: approvedBotId,
        tag: 'MusicBot#1234',
        username: 'MusicBot',
      };

      const res = await whitelistBot(mockClient, mockGuild, mockBot, mockAdmin, 'Music VC companion');

      expect(res.success).toBe(true);
      expect(isBotWhitelisted(guildId, approvedBotId)).toBe(true);

      const list = listWhitelistedBots(guildId);
      expect(list).toHaveLength(1);
      expect(list[0].id).toBe(approvedBotId);
      expect(list[0].reason).toBe('Music VC companion');

      // Verify non-embed Markdown Card sent to Server Owner
      expect(ownerDmSent).not.toBeNull();
      expect(ownerDmSent.embeds).toBeUndefined(); // MUST NOT BE AN EMBED!
      expect(typeof ownerDmSent.content).toBe('string');
      expect(ownerDmSent.content).toContain('TNC OFFICIAL');
      expect(ownerDmSent.content).toContain(adminId);
      expect(ownerDmSent.content).toContain('ACE_XD');
      expect(ownerDmSent.content).toContain(approvedBotId);
      expect(ownerDmSent.content).toContain('MusicBot');
      expect(ownerDmSent.content).toContain('Music VC companion');
    });

    it('unwhitelists a bot cleanly', () => {
      const cfg = settings.get(guildId, 'security');
      cfg.antiBot.whitelistedBots.push({ id: approvedBotId, name: 'MusicBot' });
      settings.set(guildId, 'security', cfg);

      expect(isBotWhitelisted(guildId, approvedBotId)).toBe(true);
      const removed = unwhitelistBot(guildId, approvedBotId);
      expect(removed).toBe(true);
      expect(isBotWhitelisted(guildId, approvedBotId)).toBe(false);
    });
  });

  describe('Bot Join Interception: Server Owner & Bot Owner Exemption', () => {
    it('allows a bot to join freely with no restriction when invited by the Server Owner', async () => {
      const mockGuild = {
        id: guildId,
        name: 'TNC OFFICIAL',
        ownerId,
        fetchAuditLogs: vi.fn(async () => ({
          entries: {
            find: () => ({
              targetId: rogueBotId,
              executor: { id: ownerId, tag: 'ServerOwner#0001' },
              createdTimestamp: Date.now(),
            }),
            first: () => ({
              targetId: rogueBotId,
              executor: { id: ownerId, tag: 'ServerOwner#0001' },
              createdTimestamp: Date.now(),
            }),
          },
        })),
      };

      const mockBotMember = {
        id: rogueBotId,
        user: { id: rogueBotId, bot: true, tag: 'RandomBot#9999' },
        guild: mockGuild,
        kick: vi.fn(async () => true),
      };

      const mockClient = { users: { fetch: vi.fn() } };

      const res = await handleBotJoin(mockClient, mockBotMember);
      expect(res.action).toBe('allowed');
      expect(res.reason).toBe('owner_inviter');
      expect(mockBotMember.kick).not.toHaveBeenCalled();
    });
  });

  describe('Bot Join Interception: Whitelisted Bot Addition', () => {
    it('allows an administrator to add a pre-approved whitelisted bot without kick', async () => {
      const cfg = settings.get(guildId, 'security');
      cfg.antiBot.whitelistedBots.push({ id: approvedBotId, name: 'VerifiedBot' });
      settings.set(guildId, 'security', cfg);

      const mockGuild = {
        id: guildId,
        name: 'TNC OFFICIAL',
        ownerId,
        fetchAuditLogs: vi.fn(async () => ({
          entries: {
            find: () => ({
              targetId: approvedBotId,
              executor: { id: adminId, tag: 'Admin#0001' },
              createdTimestamp: Date.now(),
            }),
            first: () => ({
              targetId: approvedBotId,
              executor: { id: adminId, tag: 'Admin#0001' },
              createdTimestamp: Date.now(),
            }),
          },
        })),
      };

      const mockBotMember = {
        id: approvedBotId,
        user: { id: approvedBotId, bot: true, tag: 'VerifiedBot#1111' },
        guild: mockGuild,
        kick: vi.fn(async () => true),
      };

      const mockClient = { users: { fetch: vi.fn() } };

      const res = await handleBotJoin(mockClient, mockBotMember);
      expect(res.action).toBe('allowed');
      expect(res.reason).toBe('whitelisted');
      expect(mockBotMember.kick).not.toHaveBeenCalled();
    });
  });

  describe('Unauthorized Bot Addition & 3-Strike Rule Enforcement', () => {
    it('enforces 3-strike escalation: 2 warnings, 3rd unapproved bot invite kicks the Administrator', async () => {
      let adminDms = [];
      let ownerDms = [];

      const mockAdminUser = {
        id: adminId,
        tag: 'RogueAdmin#1234',
        send: vi.fn(async (payload) => {
          adminDms.push(payload);
          return true;
        }),
      };

      const mockOwnerUser = {
        id: ownerId,
        tag: 'ServerOwner#0001',
        send: vi.fn(async (payload) => {
          ownerDms.push(payload);
          return true;
        }),
      };

      const mockAdminMember = {
        id: adminId,
        kickable: true,
        kick: vi.fn(async () => true),
      };

      const mockGuild = {
        id: guildId,
        name: 'TNC OFFICIAL',
        ownerId,
        members: {
          fetch: vi.fn(async (id) => (id === adminId ? mockAdminMember : null)),
        },
        fetchAuditLogs: vi.fn(async () => ({
          entries: {
            find: () => ({
              targetId: 'target_bot_any',
              executor: mockAdminUser,
              createdTimestamp: Date.now(),
            }),
            first: () => ({
              targetId: 'target_bot_any',
              executor: mockAdminUser,
              createdTimestamp: Date.now(),
            }),
          },
        })),
      };

      const mockClient = {
        users: {
          fetch: vi.fn(async (id) => {
            if (id === ownerId) return mockOwnerUser;
            if (id === adminId) return mockAdminUser;
            return null;
          }),
        },
      };

      // ── STRIKE 1 ───────────────────────────────────────────────────────────
      const mockBot1 = {
        id: 'bot_unauth_1',
        user: { id: 'bot_unauth_1', bot: true, tag: 'NukerBot1#0001' },
        guild: mockGuild,
        kick: vi.fn(async () => true),
      };

      const res1 = await handleBotJoin(mockClient, mockBot1);
      expect(res1.action).toBe('blocked');
      expect(res1.strike).toBe(1);
      expect(res1.adminKicked).toBe(false);
      expect(mockBot1.kick).toHaveBeenCalled();
      expect(mockAdminMember.kick).not.toHaveBeenCalled();
      expect(getAdminStrikes(guildId, adminId)).toBe(1);

      // Admin receives Strike 1 warning card
      expect(adminDms).toHaveLength(1);
      expect(adminDms[0].content).toContain('Strike 1/3');
      expect(ownerDms[0].content).toContain('Strike 1/3');

      // ── STRIKE 2 ───────────────────────────────────────────────────────────
      const mockBot2 = {
        id: 'bot_unauth_2',
        user: { id: 'bot_unauth_2', bot: true, tag: 'NukerBot2#0002' },
        guild: mockGuild,
        kick: vi.fn(async () => true),
      };

      const res2 = await handleBotJoin(mockClient, mockBot2);
      expect(res2.action).toBe('blocked');
      expect(res2.strike).toBe(2);
      expect(res2.adminKicked).toBe(false);
      expect(mockBot2.kick).toHaveBeenCalled();
      expect(mockAdminMember.kick).not.toHaveBeenCalled();
      expect(getAdminStrikes(guildId, adminId)).toBe(2);

      // Admin receives Strike 2 final warning card
      expect(adminDms).toHaveLength(2);
      expect(adminDms[1].content).toContain('Strike 2/3');
      expect(adminDms[1].content).toContain('FINAL WARNING');

      // ── STRIKE 3: KICK ADMINISTRATOR ───────────────────────────────────────
      const mockBot3 = {
        id: 'bot_unauth_3',
        user: { id: 'bot_unauth_3', bot: true, tag: 'NukerBot3#0003' },
        guild: mockGuild,
        kick: vi.fn(async () => true),
      };

      const res3 = await handleBotJoin(mockClient, mockBot3);
      expect(res3.action).toBe('blocked');
      expect(res3.strike).toBe(3);
      expect(res3.adminKicked).toBe(true);
      expect(mockBot3.kick).toHaveBeenCalled();
      expect(mockAdminMember.kick).toHaveBeenCalled(); // ADMIN IS KICKED!
      expect(getAdminStrikes(guildId, adminId)).toBe(3);

      // Admin receives Account Removed Notice
      expect(adminDms).toHaveLength(3);
      expect(adminDms[2].content).toContain('Administrator Kicked');

      // Owner receives Threat Interception Card showing Admin was kicked
      expect(ownerDms).toHaveLength(3);
      expect(ownerDms[2].content).toContain('ADMIN KICKED FROM SERVER');
    });

    it('can reset strikes for an administrator or server-wide', () => {
      recordAdminStrike(guildId, adminId, rogueBotId);
      expect(getAdminStrikes(guildId, adminId)).toBe(1);

      clearAdminStrikes(guildId, adminId);
      expect(getAdminStrikes(guildId, adminId)).toBe(0);
    });
  });

  describe('/antibot Slash Command Integration', () => {
    it('supports /antibot add subcommand and notifies server owner', async () => {
      let ownerDm = null;
      const mockOwner = {
        id: ownerId,
        send: vi.fn(async (m) => { ownerDm = m; return true; }),
      };

      const mockBotUser = {
        id: '1202689641757806602',
        tag: 'WhitelistedBot#0001',
        bot: true,
      };

      let replied = null;
      let edited = null;

      const mockInteraction = {
        guild: { id: guildId, name: 'TNC OFFICIAL', ownerId },
        user: { id: adminId, tag: 'Admin#0001' },
        client: {
          users: {
            fetch: vi.fn(async (id) => {
              if (id === ownerId) return mockOwner;
              if (id === mockBotUser.id) return mockBotUser;
              return null;
            }),
          },
        },
        options: {
          getSubcommand: () => 'add',
          getString: (name) => {
            if (name === 'bot') return mockBotUser.id;
            if (name === 'reason') return 'Official Music App';
            return null;
          },
        },
        deferReply: vi.fn(async () => true),
        editReply: vi.fn(async (payload) => { edited = payload; return payload; }),
        reply: vi.fn(async (payload) => { replied = payload; return payload; }),
      };

      await antibotCmd.execute(mockInteraction);

      expect(edited).not.toBeNull();
      expect(edited.embeds[0].data.title).toContain('Whitelisted Successfully');
      expect(isBotWhitelisted(guildId, mockBotUser.id)).toBe(true);
      expect(ownerDm).not.toBeNull();
      expect(ownerDm.content).toContain('Official Music App');
    });

    it('supports /antibot list subcommand', async () => {
      const cfg = settings.get(guildId, 'security');
      cfg.antiBot.whitelistedBots.push({ id: approvedBotId, name: 'ApprovedMusic', addedBy: adminId });
      settings.set(guildId, 'security', cfg);

      let replied = null;
      const mockInteraction = {
        guild: { id: guildId, name: 'TNC OFFICIAL', ownerId },
        user: { id: adminId },
        options: {
          getSubcommand: () => 'list',
        },
        reply: vi.fn(async (payload) => { replied = payload; return payload; }),
      };

      await antibotCmd.execute(mockInteraction);

      expect(replied).not.toBeNull();
      expect(replied.embeds[0].data.title).toContain('Whitelisted Bots (1)');
      expect(replied.embeds[0].data.description).toContain('ApprovedMusic');
    });
  });

  describe('securityPanel Anti-Bot Components & Modals', () => {
    it('ensures no duplicated custom_id in antibot panel components', () => {
      const mockInteraction = {
        guild: { id: guildId, ownerId },
        user: { id: ownerId },
      };
      const payload = securityPanel.panelPayload(mockInteraction, 'antiBot');
      const customIds = [];
      for (const row of payload.components) {
        for (const comp of row.components) {
          if (comp.data?.custom_id) {
            customIds.push(comp.data.custom_id);
          }
        }
      }
      const unique = new Set(customIds);
      expect(unique.size).toBe(customIds.length);
    });

    it('opens whitelist modal on sec:modal:antiBot:whitelist', async () => {
      let shownModal = null;
      const mockInteraction = {
        customId: 'sec:modal:antiBot:whitelist',
        guild: { id: guildId, ownerId },
        user: { id: ownerId },
        member: { permissions: { has: () => true } },
        showModal: vi.fn(async (m) => { shownModal = m; return true; }),
        reply: vi.fn(async () => true),
      };

      await securityPanel.handleComponent(mockInteraction);
      expect(shownModal).not.toBeNull();
      expect(shownModal.data.title).toContain('Whitelist Bot');
    });

    it('processes modal submission to whitelist bot and update panel', async () => {
      settings.addToList(guildId, 'security', 'whitelist', adminId);
      let ownerDm = null;
      const mockOwner = {
        id: ownerId,
        send: vi.fn(async (m) => { ownerDm = m; return true; }),
      };

      const newBotId = '111122223333444455';
      const mockBotUser = {
        id: newBotId,
        tag: 'PanelWhitelisted#9999',
        bot: true,
      };

      let replied = null;
      let edited = null;
      let followedUp = null;

      const mockInteraction = {
        customId: 'sec:add:antiBot:whitelist',
        guild: { id: guildId, name: 'TNC OFFICIAL', ownerId },
        user: { id: adminId, tag: 'Admin#0001' },
        member: { permissions: { has: () => true } },
        client: {
          users: {
            fetch: vi.fn(async (id) => {
              if (id === ownerId) return mockOwner;
              if (id === newBotId) return mockBotUser;
              return null;
            }),
          },
        },
        fields: {
          getTextInputValue: (field) => {
            if (field === 'sec_value_botid') return newBotId;
            if (field === 'sec_value_botreason') return 'Added via Panel';
            return '';
          },
        },
        deferReply: vi.fn(async () => true),
        editReply: vi.fn(async (payload) => { edited = payload; return payload; }),
        followUp: vi.fn(async (payload) => { followedUp = payload; return payload; }),
        reply: vi.fn(async (payload) => { replied = payload; return payload; }),
      };

      await securityPanel.handleComponent(mockInteraction);

      expect(edited).not.toBeNull();
      expect(edited.embeds[0].data.title).toContain('Whitelisted Successfully');
      expect(isBotWhitelisted(guildId, newBotId)).toBe(true);
      expect(ownerDm).not.toBeNull();
      expect(ownerDm.content).toContain('PanelWhitelisted');
    });
  });
});
