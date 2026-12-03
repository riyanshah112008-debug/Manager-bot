'use strict';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const MAX_TOKEN_LENGTH = 2048;

function isTurnstileConfigured(env = process.env) {
    return Boolean(
        typeof env.TURNSTILE_SITE_KEY === 'string' && env.TURNSTILE_SITE_KEY.trim() &&
        typeof env.TURNSTILE_SECRET_KEY === 'string' && env.TURNSTILE_SECRET_KEY.trim()
    );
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

        const result = await response.json().catch(() => null);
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
    verifyTurnstile
};
