/*
 * Peace✘ - Discord Bot
 * Developed by Smith.Code
 */
const { isOwner, isBotOwner, BOT_OWNER_COMMANDS } = require('../utils/owners');
const { MessageFlags } = require('discord.js');
const { reply } = require('../utils/helpers');
const { setDmNotify } = require('../utils/afk');
const { MAX_NOTES, getUserNotes, addNote, editNote } = require('../utils/notes');
const { getCommandForInteraction, getLegacyCommand } = require('../utils/commandGroups');

/* eslint-disable */
/* eslint-enable */

// DiscordAPIError codes that are harmless races (expired token, already acked,
// duplicate instance, or bot restart via `node --watch`). Never crash or spam
// logs for these.
function isTransientInteractionError(err) {
  if (typeof err?.code !== 'number') return false;
  return [10062, 10060, 40060, 10063, 50027].includes(err.code);
}

function logCommandFailure(scope, err) {
  if (isTransientInteractionError(err)) return; // silent: interaction already handled/expired
  console.error(`[PeaceX] [Commands] Error in ${scope}:`, err);
}

async function handleAfkButton(interaction) {
  const afk = require('../commands/utility/afk.js');
  const notify = interaction.customId === 'afk_dm_on';
  setDmNotify(interaction.user.id, notify);
  const panel = afk.statusPayload(interaction.user.id, interaction.user);
  await interaction.update({ ...panel }).catch(() => {});
}

async function handleNotePage(interaction) {
  const page = parseInt(interaction.customId.replace('note_page_', ''), 10);
  const note = require('../commands/utility/note.js');
  const payload = note.buildList(interaction.user.id, interaction.user, page);
  await interaction.update({ ...payload }).catch(() => {});
}

async function handleNoteModal(interaction) {
  const content = interaction.fields.getTextInputValue('note_content').trim();
  if (!content) {
    return interaction.reply({ content: 'Note content cannot be empty.', flags: MessageFlags.Ephemeral });
  }

  if (interaction.customId === 'note_add') {
    if (getUserNotes(interaction.user.id).length >= MAX_NOTES) {
      return interaction.reply({
        content: `You have reached the **${MAX_NOTES}-note** limit. Remove a note first with \`/note remove\`.`,
        flags: MessageFlags.Ephemeral,
      });
    }
    const { note } = addNote(interaction.user.id, content);
    return interaction.reply({ content: `<a:correct:1550504846199758928> Note **#${note.number}** saved.`, flags: MessageFlags.Ephemeral });
  }

  const number = parseInt(interaction.customId.replace('note_edit_', ''), 10);
  const note = editNote(interaction.user.id, number, content);
  if (!note) {
    return interaction.reply({ content: `You don't have a note **#${number}**.`, flags: MessageFlags.Ephemeral });
  }
  return interaction.reply({ content: `<a:correct:1550504846199758928> Note **#${number}** updated.`, flags: MessageFlags.Ephemeral });
}

module.exports = {
  name: 'interactionCreate',
  async execute(client, interaction) {
    if (interaction.isChatInputCommand()) {
      let registeredCommand = client.commands.get(interaction.commandName);
      let legacy = null;
      if (!registeredCommand) {
        legacy = getLegacyCommand(interaction.commandName);
        if (legacy) {
          registeredCommand = legacy.command;
        }
      }

      if (!registeredCommand) {
        // Stale global copy or a removed command — reply instead of timing out.
        return interaction
          .reply({
            content: '<a:wrong:1550504971303395430> This command is outdated — the owner needs to re-sync commands (`/refresh`).',
            flags: MessageFlags.Ephemeral,
          })
          .catch(() => {});
      }

      const { hasAccess } = require('../utils/permissions');
      const sub = interaction.options.getSubcommand(false) || (legacy ? legacy.subName : null);
      const command = getCommandForInteraction(registeredCommand, sub);

      // Check Bot-Owner-Only restriction first
      const isBotOnly = command.botOwnerOnly || BOT_OWNER_COMMANDS.has(command.data?.name) || (sub && BOT_OWNER_COMMANDS.has(sub));
      if (isBotOnly && !isBotOwner(interaction.user.id)) {
        return interaction.reply({
          content: '<a:wrong:1550504971303395430> This command is strictly reserved for the **Bot Owner**.',
          flags: MessageFlags.Ephemeral,
        });
      }

      const allowed = command.ownerOnly
        ? isOwner(interaction.user.id, interaction.guild?.id, interaction.guild)
        : hasAccess(interaction.member || interaction.user, interaction.guild, command.data?.name, sub);
      if (!allowed) {
        return interaction.reply({ content: '<a:wrong:1550504971303395430> You don\'t have permission to use this command.', flags: MessageFlags.Ephemeral });
      }

      try {
        const previous = client.embedModule;
        client.embedModule = command.__folder || (legacy && legacy.command?.__folder);
        try {
          await command.execute(interaction, client);
        } finally {
          client.embedModule = previous;
        }
      } catch (err) {
        if (isTransientInteractionError(err)) return;
        logCommandFailure(`/${interaction.commandName}`, err);
        // Never crash the process on a failed reply (stale/duplicate interactions).
        const content = { content: 'Something went wrong while running this command.', flags: MessageFlags.Ephemeral };
        const attempt =
          interaction.deferred || interaction.replied ? interaction.followUp(content) : interaction.reply(content);
        await attempt.catch(() => {});
      }
    }

    if (interaction.isMessageContextMenuCommand() || interaction.isUserContextMenuCommand()) {
      const command = client.commands.get(interaction.commandName);
      if (!command) {
        return interaction
          .reply({
            content: '<a:wrong:1550504971303395430> This command is outdated — the owner needs to re-sync commands (`/refresh`).',
            flags: MessageFlags.Ephemeral,
          })
          .catch(() => {});
      }
      const { hasAccess } = require('../utils/permissions');
      const isBotOnly = command.botOwnerOnly || BOT_OWNER_COMMANDS.has(command.data?.name);
      if (isBotOnly && !isBotOwner(interaction.user.id)) {
        return interaction.reply({
          content: '<a:wrong:1550504971303395430> This command is strictly reserved for the **Bot Owner**.',
          flags: MessageFlags.Ephemeral,
        });
      }
      const allowed = command.ownerOnly
        ? isOwner(interaction.user.id, interaction.guild?.id, interaction.guild)
        : hasAccess(interaction.member || interaction.user, interaction.guild, command.data?.name, undefined);
      if (!allowed) {
        return interaction.reply({ content: '<a:wrong:1550504971303395430> You don\'t have permission to use this command.', flags: MessageFlags.Ephemeral });
      }

      try {
        const previous = client.embedModule;
        client.embedModule = command.__folder;
        try {
          await command.execute(interaction, client);
        } finally {
          client.embedModule = previous;
        }
      } catch (err) {
        if (isTransientInteractionError(err)) return;
        logCommandFailure(`${interaction.commandName} (context menu)`, err);
        const content = { content: 'Something went wrong while running this command.', flags: MessageFlags.Ephemeral };
        const attempt =
          interaction.deferred || interaction.replied ? interaction.followUp(content) : interaction.reply(content);
        await attempt.catch(() => {});
      }
    }

    if (interaction.isButton()) {
      if (interaction.customId.startsWith('trap_revive_btn:')) {
        const { handleTrapReviveButton } = require('../security/trap');
        await handleTrapReviveButton(interaction, client);
        return;
      }
      if (interaction.customId.startsWith('music_move_')) {
        const { handleMusicMoveButton } = require('../commands/music/play');
        await handleMusicMoveButton(interaction, client);
        return;
      }
      if (interaction.customId.startsWith('music_')) {
        const { handleMusicButton } = require('../music/player');
        await handleMusicButton(interaction, client);
        return;
      }
      if (interaction.customId.startsWith('incident:')) {
        const { handleButton } = require('../security/playbooks/runner');
        await handleButton(interaction, client);
        return;
      }
      if (interaction.customId.startsWith('sec:')) {
        const { handleComponent } = require('../utils/securityPanel');
        await handleComponent(interaction);
        return;
      }
      if (interaction.customId === 'namestyle_color') {
        const { handleNameStyleComponent } = require('../utils/nameStylePanel');
        await handleNameStyleComponent(interaction);
        return;
      }
      if (interaction.customId === 'server_verify_btn') {
        const { get } = require('../utils/settings');
        const config = get(interaction.guild.id, 'verification');
        
        if (!config || !config.roleId) {
          return interaction.reply({ content: '<a:wrong:1550504971303395430> Verification system is currently disabled.', flags: MessageFlags.Ephemeral });
        }

        const role = interaction.guild.roles.cache.get(config.roleId) || await interaction.guild.roles.fetch(config.roleId).catch(() => null);
        if (!role) {
          return interaction.reply({ content: '<a:wrong:1550504971303395430> The verification role is no longer valid or has been deleted.', flags: MessageFlags.Ephemeral });
        }

        const alreadyHasRole = interaction.member.roles.cache.has(role.id);
        const hasRemoveRole = config.removeRoleId ? interaction.member.roles.cache.has(config.removeRoleId) : false;

        if (alreadyHasRole && !hasRemoveRole) {
          return interaction.reply({ content: '<a:correct:1550504846199758928> You are already verified!', flags: MessageFlags.Ephemeral });
        }

        try {
          if (!alreadyHasRole) {
            await interaction.member.roles.add(role, 'User verified themselves via panel');
          }
          // Remove specifically configured removeRole
          if (config.removeRoleId) {
            const removeRole = interaction.guild.roles.cache.get(config.removeRoleId) || await interaction.guild.roles.fetch(config.removeRoleId).catch(() => null);
            if (removeRole && interaction.member.roles.cache.has(removeRole.id)) {
              await interaction.member.roles.remove(removeRole, 'User verified themselves via panel (removed unverified role)').catch((err) => {
                console.error(`[PeaceX] [Verification] Could not remove unverified role:`, err.message);
              });
            }
          }
          // Also remove server autorole (if set and different from verified role)
          const autoRoleConfig = get(interaction.guild.id, 'autorole');
          if (autoRoleConfig?.roleId && autoRoleConfig.roleId !== config.roleId) {
            const autoRole = interaction.guild.roles.cache.get(autoRoleConfig.roleId) || await interaction.guild.roles.fetch(autoRoleConfig.roleId).catch(() => null);
            if (autoRole && interaction.member.roles.cache.has(autoRole.id)) {
              await interaction.member.roles.remove(autoRole, 'User verified (removing unverified autorole)').catch(() => {});
            }
          }
          return interaction.reply({ content: '<a:correct:1550504846199758928> You have been verified successfully!', flags: MessageFlags.Ephemeral });
        } catch (err) {
          console.error(`[PeaceX] [Verification] Could not assign role:`, err.message);
          return interaction.reply({ content: '<a:wrong:1550504971303395430> I could not assign the verification role. Ensure my role is higher than the verification role.', flags: MessageFlags.Ephemeral });
        }
      }
      if (interaction.customId.startsWith('afk_')) {
        await handleAfkButton(interaction);
        return;
      }
      if (interaction.customId.startsWith('note_page_')) {
        await handleNotePage(interaction);
        return;
      }
      if (interaction.customId === 'ticket_guide' || interaction.customId === 'ticket_rules') {
        await interaction.reply({
          content:
            interaction.customId === 'ticket_guide'
              ? '📘 **Ticket Guide**\nPick a category in the menu below to open a private ticket. A staff member will assist you inside the ticket channel. Press **Close Ticket** when finished.'
              : '📜 **Server Rules**\nFollow the server rules at all times. Tickets found to be abusing the system may be closed without notice.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      if (interaction.customId.startsWith('log_panel:')) {
        const { handleLogPanelInteraction } = require('../utils/logPanel');
        await handleLogPanelInteraction(interaction);
        return;
      }
      if (interaction.customId.startsWith('clone:')) {
        const { handleClonePanelInteraction } = require('../utils/clonePanel');
        await handleClonePanelInteraction(interaction);
        return;
      }
      if (interaction.customId === 'ticket_close') {
        const { closeTicketFlow } = require('../commands/moderation/ticketpanel.js');
        await closeTicketFlow(interaction, client);
        return;
      }
      if (interaction.customId === 'ticket_claim') {
        const { claimTicketFlow } = require('../commands/moderation/ticketpanel.js');
        await claimTicketFlow(interaction);
        return;
      }
      if (interaction.customId === 'ticket_transcript') {
        const { saveTranscriptFlow } = require('../commands/moderation/ticketpanel.js');
        await saveTranscriptFlow(interaction, client, { closeAfter: false });
        return;
      }
      if (interaction.customId === 'ticket_cat_open') {
        const { buildCategoryManagerContent } = require('../commands/moderation/ticketpanel.js');
        await interaction.reply(buildCategoryManagerContent(interaction.guild));
        return;
      }
      if (interaction.customId === 'ticket_cat_add' || interaction.customId === 'ticket_cat_reset') {
        const { handleTicketCategoryInteraction } = require('../commands/moderation/ticketpanel.js');
        await handleTicketCategoryInteraction(interaction);
        return;
      }
      // Acknowledge buttons from older/removed panels so Discord does not show
      // "The application did not respond" for stale component messages.
      await interaction.deferUpdate().catch(() => {});
      return;
    }

    if (interaction.isModalSubmit()) {
      if (interaction.customId.startsWith('trap_revive_modal:')) {
        const { handleTrapReviveModal } = require('../security/trap');
        await handleTrapReviveModal(interaction, client);
        return;
      }
      if (interaction.customId === 'welcome_dm_modal') {
        const { handleWelcomeDmModal } = require('../utils/welcome');
        await handleWelcomeDmModal(interaction);
        return;
      }
      if (interaction.customId.startsWith('sec:add:')) {
        const { handleComponent } = require('../utils/securityPanel');
        await handleComponent(interaction);
        return;
      }
      if (interaction.customId === 'note_add' || interaction.customId.startsWith('note_edit_')) {
        await handleNoteModal(interaction);
      }
      if (interaction.customId === 'namestyle_modal') {
        const { handleNameStyleModal } = require('../utils/nameStylePanel');
        await handleNameStyleModal(interaction);
      }
      if (interaction.customId === 'ticket_cat_add_modal') {
        const { handleTicketCategoryInteraction } = require('../commands/moderation/ticketpanel.js');
        await handleTicketCategoryInteraction(interaction);
        return;
      }
      if (interaction.customId.startsWith('music_modal:')) {
        const { handleMusicModal } = require('../music/player');
        await handleMusicModal(interaction, client);
        return;
      }
      if (interaction.customId.startsWith('tempvc:modal:')) {
        const { handleModal } = require('../utils/tempvcPanel');
        await handleModal(interaction).catch(() => {});
      }
      return;
    }

    if (interaction.isStringSelectMenu()) {
      if (interaction.customId.startsWith('log_panel:')) {
        const { handleLogPanelInteraction } = require('../utils/logPanel');
        await handleLogPanelInteraction(interaction);
        return;
      }
      if (interaction.customId.startsWith('music_move_')) {
        const { handleMusicMoveButton } = require('../commands/music/play');
        await handleMusicMoveButton(interaction, client);
        return;
      }
      if (interaction.customId.startsWith('music_')) {
        const { handleMusicButton } = require('../music/player');
        await handleMusicButton(interaction, client);
        return;
      }
      if (interaction.customId === 'namestyle_font') {
        const { handleNameStyleComponent } = require('../utils/nameStylePanel');
        await handleNameStyleComponent(interaction);
        return;
      }
      if (interaction.customId.startsWith('sec:')) {
        const { handleComponent } = require('../utils/securityPanel');
        await handleComponent(interaction);
        return;
      }
      if (interaction.customId.startsWith('tempvc:')) {
        const { handlePanel } = require('../utils/tempvcPanel');
        await handlePanel(interaction).catch(() => {});
        return;
      }
      if (interaction.customId === 'ticket_cat_remove' && interaction.values?.[0]) {
        const { handleTicketCategoryInteraction } = require('../commands/moderation/ticketpanel.js');
        await handleTicketCategoryInteraction(interaction);
        return;
      }
      if (interaction.customId === 'ticket_select' && interaction.values?.[0]) {
        const { openTicketFlow } = require('../commands/moderation/ticketpanel.js');
        await openTicketFlow(interaction, interaction.values[0]);
        return;
      }
      if (interaction.customId === 'help_menu') {
        const help = require('../commands/utility/help.js');
        const embed =
          interaction.values[0] === 'home'
            ? help.buildHomeEmbed(client, interaction.user, interaction.guild)
            : help.buildModuleEmbed(client, interaction.values[0], interaction.user, interaction.guild);
        await interaction.update({ embeds: [embed], components: [help.buildSelectMenu(client, interaction.user, interaction.guild)] });
      }
      // Acknowledge stale or unsupported select menus instead of leaving them
      // spinning until Discord reports an interaction timeout.
      if (!interaction.replied && !interaction.deferred) await interaction.deferUpdate().catch(() => {});
      return;
    }

    if (interaction.isChannelSelectMenu()) {
      if (interaction.customId.startsWith('log_panel:')) {
        const { handleLogPanelInteraction } = require('../utils/logPanel');
        await handleLogPanelInteraction(interaction);
        return;
      }
      await interaction.deferUpdate().catch(() => {});
      return;
    }

    if (interaction.isAutocomplete()) {
      const command = client.commands.get(interaction.commandName);
      if (!command?.autocomplete) return;
      try {
        await command.autocomplete(interaction);
      } catch (err) {
        console.error(`[PeaceX] [Commands] Autocomplete error in /${interaction.commandName}:`, err);
      }
    }
  },
};
