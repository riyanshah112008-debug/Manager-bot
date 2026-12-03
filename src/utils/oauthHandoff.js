'use strict';

const crypto = require('node:crypto');

const HANDOFF_CODE_PATTERN = /^[a-f0-9]{64}$/;

function hashHandoffCode(code) {
    return crypto.createHash('sha256').update(String(code)).digest('hex');
}

async function consumeOAuthHandoff(code, { model, decrypt, now = new Date() } = {}) {
    if (typeof code !== 'string' || !HANDOFF_CODE_PATTERN.test(code)) return null;
    if (!model || typeof model.findOneAndDelete !== 'function' || typeof decrypt !== 'function') {
        throw new TypeError('OAuth handoff storage and decryptor are required.');
    }

    // MongoDB's atomic findOneAndDelete ensures a valid handoff can be redeemed once,
    // even when multiple backend instances receive the same code concurrently.
    const handoff = await model.findOneAndDelete({
        tokenHash: hashHandoffCode(code),
        expiresAt: { $gt: now }
    }).lean();

    if (!handoff || typeof handoff.sessionTokenEncrypted !== 'string') return null;
    const sessionToken = decrypt(handoff.sessionTokenEncrypted);
    return typeof sessionToken === 'string' && /^[a-f0-9]{64}$/.test(sessionToken)
        ? sessionToken
        : null;
}

module.exports = { HANDOFF_CODE_PATTERN, hashHandoffCode, consumeOAuthHandoff };
