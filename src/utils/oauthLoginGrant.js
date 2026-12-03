'use strict';

const crypto = require('node:crypto');

const OAUTH_STATE_PATTERN = /^[a-f0-9]{48}$/;
const OAUTH_GRANT_TTL_MS = 10 * 60 * 1000;

function hashOAuthState(state) {
    return crypto.createHash('sha256').update(String(state)).digest('hex');
}

async function issueOAuthLoginGrant(state, { model, now = Date.now() } = {}) {
    if (typeof state !== 'string' || !OAUTH_STATE_PATTERN.test(state)) {
        return { success: false, reason: 'invalid_state' };
    }
    if (!model || typeof model.create !== 'function') {
        return { success: false, reason: 'grant_store_unavailable' };
    }

    try {
        if (typeof model.createIndexes === 'function') await model.createIndexes();
        else if (typeof model.init === 'function') await model.init();
        await model.create({
            stateHash: hashOAuthState(state),
            expiresAt: new Date(now + OAUTH_GRANT_TTL_MS)
        });
        return { success: true };
    } catch (error) {
        if (error && error.code === 11000) return { success: false, reason: 'duplicate_state' };
        return { success: false, reason: 'grant_store_unavailable' };
    }
}

async function consumeOAuthLoginGrant(state, { model, now = new Date() } = {}) {
    if (typeof state !== 'string' || !OAUTH_STATE_PATTERN.test(state)) return false;
    if (!model || typeof model.findOneAndDelete !== 'function') {
        throw new TypeError('OAuth login grant storage is required.');
    }

    const grant = await model.findOneAndDelete({
        stateHash: hashOAuthState(state),
        expiresAt: { $gt: now }
    }).lean();

    return Boolean(grant);
}

module.exports = {
    OAUTH_STATE_PATTERN,
    OAUTH_GRANT_TTL_MS,
    hashOAuthState,
    issueOAuthLoginGrant,
    consumeOAuthLoginGrant
};
