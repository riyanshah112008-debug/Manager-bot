const mongoose = require('mongoose');

// Persistent record of roles removed from a member, so a moderator can give
// them back later with the /restore-roles command.
const removedRoleLogSchema = new mongoose.Schema({
    guildId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    userTag: { type: String, default: 'Unknown User' },
    roles: [{
        roleId: { type: String, required: true },
        roleName: { type: String, default: 'unknown-role' }
    }],
    removedBy: { type: String, default: 'unknown' }, // Moderator ID, bot ID, or 'unknown'
    removedByTag: { type: String, default: 'Unknown' },
    reason: { type: String, default: 'No reason provided' },
    removedAt: { type: Date, default: Date.now, index: true },
    restored: { type: Boolean, default: false },
    restoredAt: { type: Date, default: null },
    restoredBy: { type: String, default: null }
});

removedRoleLogSchema.index({ guildId: 1, userId: 1, restored: 1 });

// Never lets a logging failure break the role-removal flow.
removedRoleLogSchema.statics.logRemoval = async function (data) {
    try {
        return await this.create(data);
    } catch (err) {
        console.warn('RemovedRoleLog write deferred:', err.message);
        return null;
    }
};

module.exports = mongoose.models.RemovedRoleLog || mongoose.model('RemovedRoleLog', removedRoleLogSchema);
