'use strict';

const crypto = require('node:crypto');

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const MAX_TOKEN_LENGTH = 2048;
const TOKEN_LIFETIME_MS = 5 * 60 * 1000;

function isTurnstileConfigured(env = process.env) {
    return Boolean(
        typeof env.TURNSTILE_SITE_KEY === 'string' && env.TURNSTILE_SITE_KEY.trim() &&
        typeof env.TURNSTILE_SECRET_KEY === 'string' && env.TURNSTILE_SECRET_KEY.trim()
    );
}


async function claimTurnstileToken(token, { model, now = Date.now() } = {}) {
    if (typeof token !== 'string' || !token.trim() || token.length > MAX_TOKEN_LENGTH) {
        return { success: false, reason: 'invalid_token' };
    }
    if (!model || typeof model.create !== 'function') {
        return { success: false, reason: 'replay_store_unavailable' };
    }

    const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');
    try {
        // Complete index creation before relying on its uniqueness guarantee.
        if (typeof model.createIndexes === 'function') await model.createIndexes();
        else if (typeof model.init === 'function') await model.init();
        // The unique tokenHash index makes this claim atomic across backend
        // instances, including simultaneous submissions before Siteverify's
        // global replay detection has converged.
        await model.create({
            tokenHash,
            expiresAt: new Date(now + TOKEN_LIFETIME_MS)
        });
        return { success: true };
    } catch (error) {
        if (error && error.code === 11000) return { success: false, reason: 'duplicate_token' };
        return { success: false, reason: 'replay_store_unavailable' };
    }
}

async function verifyTurnstile({
    token,
    secret,
    hostname,
    remoteIp,
    fetchImpl = globalThis.fetch
} = {}) {
    if (typeof secret !== 'string' || !secret.trim()) return { success: false, reason: 'not_configured' };
    if (typeof token !== 'string' || !token.trim() || token.length > MAX_TOKEN_LENGTH) {
        return { success: false, reason: 'invalid_token' };
    }
    if (typeof hostname !== 'string' || !hostname.trim()) return { success: false, reason: 'invalid_hostname' };
    if (typeof fetchImpl !== 'function') return { success: false, reason: 'verification_unavailable' };

    const body = new URLSearchParams({
        secret: secret.trim(),
        response: token.trim()
    });
    if (typeof remoteIp === 'string' && remoteIp.trim()) body.set('remoteip', remoteIp.trim());

    try {
        const response = await fetchImpl(SITEVERIFY_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body.toString(),
            signal: AbortSignal.timeout(5000)
        });
        if (!response?.ok) return { success: false, reason: 'verification_unavailable' };

        const result = await response.json();
        const verifiedHostname = typeof result?.hostname === 'string'
            ? result.hostname.trim().toLowerCase()
            : '';
        const expectedHostname = hostname.trim().toLowerCase();

        if (result?.success !== true) return { success: false, reason: 'challenge_rejected' };
        if (!verifiedHostname || verifiedHostname !== expectedHostname) {
            return { success: false, reason: 'hostname_mismatch' };
        }
        if (result.action !== 'login') return { success: false, reason: 'action_mismatch' };

        return { success: true };
    } catch (_) {
        return { success: false, reason: 'verification_unavailable' };
    }
}

module.exports = {
    SITEVERIFY_URL,
    isTurnstileConfigured,
    claimTurnstileToken,
    verifyTurnstile
};
