'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { hashHandoffCode, consumeOAuthHandoff } = require('../src/utils/oauthHandoff');

const code = 'a'.repeat(64);

test('OAuth handoff stores only a SHA-256 hash and redeems the session through atomic deletion', async () => {
    let capturedQuery;
    let consumed = false;
    const model = {
        findOneAndDelete(query) {
            capturedQuery = query;
            return {
                lean: async () => {
                    if (consumed) return null;
                    consumed = true;
                    return { sessionTokenEncrypted: 'encrypted-session-token' };
                }
            };
        }
    };
    const decrypt = value => {
        assert.equal(value, 'encrypted-session-token');
        return 'raw-dashboard-session';
    };

    const redeemed = await consumeOAuthHandoff(code, { model, decrypt, now: new Date('2026-12-03T00:00:00Z') });
    assert.equal(redeemed, 'raw-dashboard-session');
    assert.deepEqual(capturedQuery, {
        tokenHash: hashHandoffCode(code),
        expiresAt: { $gt: new Date('2026-12-03T00:00:00Z') }
    });
    assert.equal(await consumeOAuthHandoff(code, { model, decrypt }), null);
});

test('OAuth handoff rejects malformed codes without querying storage', async () => {
    let calls = 0;
    const model = { findOneAndDelete() { calls += 1; return { lean: async () => null }; } };
    for (const invalid of [undefined, null, '', 'short', 'g'.repeat(64), 'A'.repeat(64), 'a'.repeat(65), 123]) {
        assert.equal(await consumeOAuthHandoff(invalid, { model, decrypt: value => value }), null);
    }
    assert.equal(calls, 0);
});

test('OAuth handoff rejects expired or already-consumed records', async () => {
    const model = {
        findOneAndDelete: () => ({ lean: async () => null })
    };
    assert.equal(await consumeOAuthHandoff(code, { model, decrypt: value => value }), null);
});


test('OAuth handoff rejects decrypted values that are not valid session tokens', async () => {
    const model = {
        findOneAndDelete: () => ({
            lean: async () => ({ sessionTokenEncrypted: 'tampered-or-invalid' })
        })
    };
    assert.equal(await consumeOAuthHandoff(code, { model, decrypt: () => 'not-a-session-token' }), null);
});
