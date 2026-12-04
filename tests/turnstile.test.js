'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { SITEVERIFY_URL, isTurnstileConfigured, claimTurnstileToken, verifyTurnstile } = require('../src/utils/turnstile');

const configured = {
    TURNSTILE_SITE_KEY: 'public-site-key',
    TURNSTILE_SECRET_KEY: 'private-secret'
};

test('Turnstile requires both the public site key and private secret', () => {
    assert.equal(isTurnstileConfigured(configured), true);
    assert.equal(isTurnstileConfigured({ TURNSTILE_SITE_KEY: 'public-site-key' }), false);
    assert.equal(isTurnstileConfigured({ TURNSTILE_SECRET_KEY: 'private-secret' }), false);
    assert.equal(isTurnstileConfigured({}), false);
});

test('Turnstile rejects missing, oversized and malformed inputs before network access', async () => {
    let calls = 0;
    const fetchImpl = async () => { calls += 1; return { ok: true, json: async () => ({ success: true }) }; };
    assert.equal((await verifyTurnstile({ token: '', secret: 'secret', hostname: 'example.com', fetchImpl })).success, false);
    assert.equal((await verifyTurnstile({ token: 'x'.repeat(2049), secret: 'secret', hostname: 'example.com', fetchImpl })).success, false);
    assert.equal((await verifyTurnstile({ token: 'valid', secret: 'secret', hostname: '', fetchImpl })).success, false);
    assert.equal(calls, 0);
});

test('Turnstile posts the token to Cloudflare and validates success, hostname and action', async () => {
    let captured;
    const fetchImpl = async (url, options) => {
        captured = { url, options };
        return { ok: true, json: async () => ({ success: true, hostname: 'login.example.com', action: 'login' }) };
    };
    const result = await verifyTurnstile({
        token: 'single-use-response',
        secret: 'private-secret',
        hostname: 'LOGIN.EXAMPLE.COM',
        remoteIp: '203.0.113.10',
        fetchImpl
    });

    assert.deepEqual(result, { success: true });
    assert.equal(captured.url, SITEVERIFY_URL);
    assert.equal(captured.options.method, 'POST');
    assert.equal(captured.options.headers['Content-Type'], 'application/x-www-form-urlencoded');
    const form = new URLSearchParams(captured.options.body);
    assert.equal(form.get('secret'), 'private-secret');
    assert.equal(form.get('response'), 'single-use-response');
    assert.equal(form.get('remoteip'), '203.0.113.10');
});

test('Turnstile rejects a token verified for a different hostname or action', async () => {
    const response = data => async () => ({ ok: true, json: async () => data });
    const input = { token: 'valid', secret: 'secret', hostname: 'app.example.com' };
    assert.equal((await verifyTurnstile({
        ...input,
        fetchImpl: response({ success: true, hostname: 'attacker.example.com', action: 'login' })
    })).reason, 'hostname_mismatch');
    assert.equal((await verifyTurnstile({
        ...input,
        fetchImpl: response({ success: true, hostname: 'app.example.com', action: 'signup' })
    })).reason, 'action_mismatch');
});

test('Turnstile fails closed when Cloudflare rejects, errors or cannot be reached', async () => {
    const input = { token: 'valid', secret: 'secret', hostname: 'app.example.com' };
    assert.equal((await verifyTurnstile({
        ...input,
        fetchImpl: async () => ({ ok: true, json: async () => ({ success: false }) })
    })).success, false);
    assert.equal((await verifyTurnstile({
        ...input,
        fetchImpl: async () => ({ ok: false, json: async () => ({}) })
    })).success, false);
    assert.equal((await verifyTurnstile({
        ...input,
        fetchImpl: async () => { throw new Error('network unavailable'); }
    })).reason, 'verification_unavailable');
});


test('Turnstile token claims are hashed and unique, including simultaneous replay attempts', async () => {
    const records = new Set();
    const model = {
        async create(record) {
            assert.match(record.tokenHash, /^[a-f0-9]{64}$/);
            assert.equal(record.tokenHash.includes('raw-turnstile-token'), false);
            if (records.has(record.tokenHash)) {
                const error = new Error('duplicate key');
                error.code = 11000;
                throw error;
            }
            records.add(record.tokenHash);
            assert.ok(record.expiresAt instanceof Date);
        }
    };
    const now = Date.parse('2026-12-03T12:00:00Z');
    const first = await claimTurnstileToken('raw-turnstile-token', { model, now });
    const second = await claimTurnstileToken('raw-turnstile-token', { model, now });
    assert.deepEqual(first, { success: true });
    assert.deepEqual(second, { success: false, reason: 'duplicate_token' });
    assert.equal(records.size, 1);
});

test('Turnstile token claims reject malformed tokens and fail closed when storage is unavailable', async () => {
    let calls = 0;
    const model = { create: async () => { calls += 1; throw new Error('database unavailable'); } };
    for (const token of ['', 'x'.repeat(2049), null, 123]) {
        assert.equal((await claimTurnstileToken(token, { model })).success, false);
    }
    assert.equal(calls, 0);
    assert.deepEqual(await claimTurnstileToken('valid-token', { model }), {
        success: false,
        reason: 'replay_store_unavailable'
    });
    assert.equal(calls, 1);
});


test('Turnstile response-body read failures are treated as verification service outages', async () => {
    const result = await verifyTurnstile({
        token: 'valid-token',
        secret: 'secret',
        hostname: 'app.example.com',
        fetchImpl: async () => ({
            ok: true,
            json: async () => { throw new Error('response body stream failed'); }
        })
    });
    assert.deepEqual(result, { success: false, reason: 'verification_unavailable' });
});
