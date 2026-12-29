import { describe, it, expect, vi, beforeEach } from 'vitest';
const {
  ANTINUKE_MODULES,
  getAntiNukeConfig,
  saveAntiNukeConfig,
  isModuleEnabled,
  toggleModule,
} = require('../../src/security/antiNukeConfig');
const antinukeCmd = require('../../src/commands/security/antinuke');

describe('Granular Anti-Nuke Config & /antinuke Subcommands', () => {
  const guildId = 'test-guild-antinuke-1';

  beforeEach(() => {
    saveAntiNukeConfig(guildId, { enabled: false, punishment: 'ban', modules: {} });
  });

  it('exposes all 17 Anti-Nuke modules and toggles individual capabilities', () => {
    expect(ANTINUKE_MODULES.length).toBe(17);
    expect(isModuleEnabled(guildId, 'ban')).toBe(false);

    saveAntiNukeConfig(guildId, { enabled: true });
    expect(isModuleEnabled(guildId, 'ban')).toBe(true);
    expect(isModuleEnabled(guildId, 'channel.delete')).toBe(true);

    const toggledOff = toggleModule(guildId, 'antiban');
    expect(toggledOff.ok).toBe(true);
    expect(toggledOff.enabled).toBe(false);
    expect(isModuleEnabled(guildId, 'ban')).toBe(false);
    expect(isModuleEnabled(guildId, 'kick')).toBe(true);

    const toggledOn = toggleModule(guildId, 'antiban');
    expect(toggledOn.enabled).toBe(true);
    expect(isModuleEnabled(guildId, 'ban')).toBe(true);
  });

  it('registers enable, disable, show, toggle, punishment, recover, and panel subcommands', () => {
    const json = antinukeCmd.data.toJSON();
    const subs = json.options.map((o) => o.name);
    expect(subs).toEqual(['enable', 'disable', 'show', 'toggle', 'punishment', 'recover', 'panel']);
  });

  it('blocks non-owners from enabling antinuke and allows server owner', async () => {
    const mockClient = { user: { displayAvatarURL: () => null } };
    const nonOwnerReply = vi.fn().mockResolvedValue(true);
    await antinukeCmd.execute({
      client: mockClient,
      guild: { id: guildId, name: 'Test Guild', ownerId: 'owner-1' },
      user: { id: 'random-admin', username: 'admin', displayAvatarURL: () => null },
      options: { getSubcommand: () => 'enable' },
      reply: nonOwnerReply,
    });
    expect(nonOwnerReply).toHaveBeenCalledTimes(1);
    expect(getAntiNukeConfig(guildId).enabled).toBe(false);

    const ownerReply = vi.fn().mockResolvedValue(true);
    await antinukeCmd.execute({
      client: mockClient,
      guild: { id: guildId, name: 'Test Guild', ownerId: 'owner-1' },
      user: { id: 'owner-1', username: 'owner', displayAvatarURL: () => null },
      options: { getSubcommand: () => 'enable' },
      reply: ownerReply,
    });
    expect(getAntiNukeConfig(guildId).enabled).toBe(true);
  });
});
