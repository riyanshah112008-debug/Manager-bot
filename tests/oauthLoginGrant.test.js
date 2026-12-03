'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
    OAUTH_GRANT_TTL_MS,
    hashOAuthState,
    issueOAuthLoginGrant,
    consumeOAuthLoginGrant
} = require('../src/utils/oauthLoginGrant');

const state = 'a'.repeat(48);

test('OAuth login grants store only a state hash and use the short grant lifetime', async () => {
    let captured;
    let initialized = false;
    const model = {
        async init() { initialized = true; },
        async create(record) { captured = record; }
    };
    const now = Date.parse('2026-12-03T12:00:00Z');
    const result = await issueOAuthLoginGrant(state, { model, now });

    assert.deepEqual(result, { success: true });
    assert.equal(initialized, true);
    assert.equal(captured.stateHash, hashOAuthState(state));
    assert.equal(captured.stateHash.includes(state), false);
    assert.equal(captured.expiresAt.getTime(), now + OAUTH_GRANT_TTL_MS);
});

test('OAuth login grant issuance rejects invalid state and fails closed when storage is unavailable', async () => {
    let calls = 0;
    const model = { async create() { calls += 1; } };
    for (const invalid of ['', 'a'.repeat(47), 'g'.repeat(48), 'A'.repeat(48), 123]) {
        assert.equal((await issueOAuthLoginGrant(invalid, { model })).success, false);
    }
    assert.equal(calls, 0);
    assert.deepEqual(await issueOAuthLoginGrant(state, {}), {
        success: false,
        reason: 'grant_store_unavailable'
    });
    assert.equal((await issueOAuthLoginGrant(state, {
        model: { async create() { const error = new Error('duplicate'); error.code = 11000; throw error; } }
    })).reason, 'duplicate_state');
});

test('OAuth callback grants are consumed atomically and cannot be reused', async () => {
    let consumed = false;
    let query;
    const model = {
        findOneAndDelete(value) {
            query = value;
            return {
                lean: async () => {
                    if (consumed) return null;
                    consumed = true;
                    return { stateHash: hashOAuthState(state) };
                }
            };
        }
    };
    const now = new Date('2026-12-03T12:00:00Z');
    assert.equal(await consumeOAuthLoginGrant(state, { model, now }), true);
    assert.deepEqual(query, {
        stateHash: hashOAuthState(state),
        expiresAt: { $gt: now }
    });
    assert.equal(await consumeOAuthLoginGrant(state, { model, now }), false);
});

test('OAuth callback grants reject invalid or expired state without storage queries', async () => {
    let calls = 0;
    const model = {
        findOneAndDelete() {
            calls += 1;
            return { lean: async () => null };
        }
    };
    for (const invalid of ['', 'a'.repeat(47), 'g'.repeat(48), 'A'.repeat(48), 123]) {
        assert.equal(await consumeOAuthLoginGrant(invalid, { model }), false);
    }
    assert.equal(calls, 0);
    assert.equal(await consumeOAuthLoginGrant(state, { model }), false);
    assert.equal(calls, 1);
});
