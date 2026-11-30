// ==========================================
// 🔁 ROLE RESTORE TRACKER
// File Path: src/modules/roleRestoreTracker.js
// Watches role removals via guildMemberUpdate and stores them in
// RemovedRoleLog so /restore-roles can give them back later.
// ==========================================
const { Events, AuditLogEvent } = require('discord.js');
const RemovedRoleLog = require('../models/RemovedRoleLog');

// Pure diff helper: which roles the member had before but not after.
function computeRemovedRoles(oldRoles, newRoles) {
    if (!oldRoles || typeof oldRoles.filter !== 'function') return [];
    if (!newRoles || typeof newRoles.has !== 'function') return [];
    return oldRoles
        .filter(role => {
            if (!role || !role.id) return false;
            if (role.id === role.guild?.id) return false; // never track @everyone
            return !newRoles.has(role.id);
        })
        .map(role => ({ roleId: role.id, roleName: role.name || 'unknown-role' }));
}

// Best-effort lookup of the human moderator behind a bot-executed role change.
async function resolveExecutor(guild, targetId) {
    if (!guild || typeof guild.fetchAuditLogs !== 'function') return null;
    try {
        const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.MemberRoleUpdate, limit: 5 });
        const entry = (logs?.entries || []).find(e =>
            e?.target?.id === targetId &&
            (Date.now() - (e.createdTimestamp || 0)) < 5 * 60 * 1000 &&
            (e.changes || []).some(change => change?.key === '$remove')
        );
        return entry?.executor || null;
    } catch (e) {
        return null;
    }
}

async function recordRoleRemovals(oldMember, newMember) {
    const removed = computeRemovedRoles(oldMember?.roles?.cache, newMember?.roles?.cache);
    if (!removed.length) return;
    const guild = newMember?.guild;
    const user = newMember?.user;
    if (!guild?.id || !user?.id) return;

    const executor = await resolveExecutor(guild, user.id);
    await RemovedRoleLog.logRemoval({
        guildId: guild.id,
        userId: user.id,
        userTag: user.tag || user.username || 'Unknown User',
        roles: removed,
        removedBy: executor ? executor.id : 'unknown',
        removedByTag: executor ? (executor.tag || executor.username) : 'Unknown / Automatic',
        reason: 'Roles removed while member was in the server'
    });
}

function initRoleRestoreTracker(client) {
    if (!client || client._roleRestoreTrackerAttached) return;
    client._roleRestoreTrackerAttached = true;
    client.on(Events.GuildMemberUpdate, async (oldMember, newMember) => {
        try {
            await recordRoleRemovals(oldMember, newMember);
        } catch (e) {
            console.warn('⚠️ [Role Restore Tracker] removal capture failed:', e.message);
        }
    });
    console.log('✅ [Role Restore Tracker] Watching member role removals for /restore-roles.');
}

module.exports = {
    computeRemovedRoles,
    resolveExecutor,
    recordRoleRemovals,
    initRoleRestoreTracker
};
