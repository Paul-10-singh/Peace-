import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { MessageFlags, PermissionFlagsBits } = require('discord.js');
const {
  buildWelcomePayload,
  buildExitPayload,
  resolveWelcomeChannel,
  resolveExitChannel,
} = require('../src/utils/welcome');
const welcomeCmd = require('../src/commands/owner/welcome');
const exitCmd = require('../src/commands/owner/exit');
const { hasAccess } = require('../src/utils/permissions');

describe('Welcome and Exit Card System (Components V2)', () => {
  const mockGuild = {
    id: '1340379968571576341',
    name: 'TNC OFFICIAL',
    ownerId: 'owner_111',
    memberCount: 1106,
    channels: {
      cache: new Map([
        ['c_welcm', { id: 'c_welcm', name: '⸝⸝-welcm-•', isTextBased: () => true }],
        ['c_exit', { id: 'c_exit', name: '⸝⸝-exit-•', isTextBased: () => true }],
      ]),
    },
  };

  const mockMember = {
    id: '1535951318441664604',
    user: {
      id: '1535951318441664604',
      username: '.nu.ke',
      createdTimestamp: Date.now() - 117 * 86_400_000,
      displayAvatarURL: () => 'https://cdn.discordapp.com/avatars/1535951318441664604/avatar.png',
    },
  };

  it('buildWelcomePayload builds a Components V2 Member Joined Card (non-embed)', () => {
    const payload = buildWelcomePayload({
      guild: mockGuild,
      member: mockMember,
    });

    expect(payload.embeds).toBeUndefined();
    expect(payload.flags).toBe(MessageFlags.IsComponentsV2);
    expect(payload.components).toHaveLength(1);

    const json = payload.components[0].toJSON();
    expect(json.type).toBe(17); // Container
    const serialized = JSON.stringify(json);
    expect(serialized).toContain('Member Joined');
    expect(serialized).toContain('1535951318441664604');
    expect(serialized).toContain('117 days');
    expect(serialized).toContain('Server Members:');
    expect(serialized).toContain('1106');
    expect(serialized).toContain('<@1535951318441664604>');
    expect(serialized).toContain('.nu.ke');
    expect(serialized).toContain('https://cdn.discordapp.com/avatars/1535951318441664604/avatar.png');
  });

  it('buildExitPayload builds a Components V2 Member Left Card with Roles (non-embed)', () => {
    const payload = buildExitPayload({
      guild: mockGuild,
      user: {
        id: '1495840583091093596',
        username: 'apc__636',
        displayAvatarURL: () => 'https://cdn.discordapp.com/avatars/1495840583091093596/avatar.png',
      },
      roles: [{ id: 'role_1' }, { id: 'role_2' }],
      memberCount: 1107,
    });

    expect(payload.embeds).toBeUndefined();
    expect(payload.flags).toBe(MessageFlags.IsComponentsV2);
    expect(payload.components).toHaveLength(1);

    const json = payload.components[0].toJSON();
    expect(json.type).toBe(17);
    const serialized = JSON.stringify(json);
    expect(serialized).toContain('Member Left');
    expect(serialized).toContain('1495840583091093596');
    expect(serialized).toContain('<@&role_1> <@&role_2>');
    expect(serialized).toContain('1107');
    expect(serialized).toContain('<@1495840583091093596>');
    expect(serialized).toContain('apc__636');
    expect(serialized).toContain('https://cdn.discordapp.com/avatars/1495840583091093596/avatar.png');
  });

  it('requires explicit channelId configuration and does NOT auto-detect #welcome or #exit', () => {
    expect(resolveWelcomeChannel(mockGuild, {})).toBeNull();
    expect(resolveExitChannel(mockGuild, {})).toBeNull();

    const welcomeCh = resolveWelcomeChannel(mockGuild, { channelId: 'c_welcm' });
    expect(welcomeCh).not.toBeNull();
    expect(welcomeCh.id).toBe('c_welcm');

    const exitCh = resolveExitChannel(mockGuild, { channelId: 'c_exit' });
    expect(exitCh).not.toBeNull();
    expect(exitCh.id).toBe('c_exit');
  });

  it('/welcome setup only accepts the channel option (removed rules/chat/apply/role)', () => {
    const json = welcomeCmd.data.toJSON();
    const setupSub = json.options.find((o) => o.name === 'setup');
    expect(setupSub).toBeDefined();
    expect(setupSub.options).toHaveLength(1);
    expect(setupSub.options[0].name).toBe('channel');
  });

  it('/exit setup accepts the channel option', () => {
    const json = exitCmd.data.toJSON();
    const setupSub = json.options.find((o) => o.name === 'setup');
    expect(setupSub).toBeDefined();
    expect(setupSub.options).toHaveLength(1);
    expect(setupSub.options[0].name).toBe('channel');
  });

  it('allows Server Owner and Administrator members to access /welcome, /exit, and /set', () => {
    const ownerMember = { id: 'owner_111', permissions: { has: () => false } };
    const adminMember = {
      id: 'admin_222',
      permissions: { has: (p) => p === PermissionFlagsBits.Administrator },
    };
    const normalMember = { id: 'normal_333', permissions: { has: () => false } };

    for (const cmd of ['welcome', 'exit', 'set']) {
      expect(hasAccess(ownerMember, mockGuild, cmd)).toBe(true);
      expect(hasAccess(adminMember, mockGuild, cmd)).toBe(true);
      expect(hasAccess(normalMember, mockGuild, cmd)).toBe(false);
    }
  });
});
