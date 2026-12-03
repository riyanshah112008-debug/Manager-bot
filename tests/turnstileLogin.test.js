'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { setupTurnstileLoginRoutes } = require('../src/modules/turnstileLogin');

async function withServer(app, callback) {
    const server = await new Promise((resolve, reject) => {
        const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
        instance.once('error', reject);
    });
    try {
        const address = server.address();
        await callback('http://127.0.0.1:' + address.port);
    } finally {
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
}

function setTurnstileEnvironment(siteKey, secretKey) {
    const previous = {
        siteKey: process.env.TURNSTILE_SITE_KEY,
        secretKey: process.env.TURNSTILE_SECRET_KEY
    };
    if (siteKey === undefined) delete process.env.TURNSTILE_SITE_KEY;
    else process.env.TURNSTILE_SITE_KEY = siteKey;
    if (secretKey === undefined) delete process.env.TURNSTILE_SECRET_KEY;
    else process.env.TURNSTILE_SECRET_KEY = secretKey;
    return () => {
        if (previous.siteKey === undefined) delete process.env.TURNSTILE_SITE_KEY;
        else process.env.TURNSTILE_SITE_KEY = previous.siteKey;
        if (previous.secretKey === undefined) delete process.env.TURNSTILE_SECRET_KEY;
        else process.env.TURNSTILE_SECRET_KEY = previous.secretKey;
    };
}

test('OAuth login route fails closed when Turnstile is not configured', async () => {
    const restore = setTurnstileEnvironment(undefined, undefined);
    try {
        const app = express();
        app.use(express.urlencoded({ extended: false }));
        setupTurnstileLoginRoutes(app, {});
        await withServer(app, async baseUrl => {
            const response = await fetch(baseUrl + '/auth/login');
            const html = await response.text();
            assert.equal(response.status, 503);
            assert.match(html, /TURNSTILE_SITE_KEY/);
            assert.match(html, /TURNSTILE_SECRET_KEY/);
        });
    } finally {
        restore();
    }
});

test('OAuth login renders the public widget key but never the private secret', async () => {
    const restore = setTurnstileEnvironment('public-widget-key', 'private-server-secret');
    try {
        const app = express();
        app.use(express.urlencoded({ extended: false }));
        setupTurnstileLoginRoutes(app, {});
        await withServer(app, async baseUrl => {
            const response = await fetch(baseUrl + '/auth/login');
            const html = await response.text();
            assert.equal(response.status, 200);
            assert.match(html, /data-sitekey="public-widget-key"/);
            assert.match(html, /data-action="login"/);
            assert.doesNotMatch(html, /private-server-secret/);
            assert.match(response.headers.get('content-security-policy'), /challenges\.cloudflare\.com/);
            assert.equal(response.headers.get('cache-control'), 'no-store, private');
        });
    } finally {
        restore();
    }
});

test('OAuth login rejects a missing Turnstile response before redirecting to Discord', async () => {
    const restore = setTurnstileEnvironment('public-widget-key', 'private-server-secret');
    try {
        const app = express();
        app.use(express.urlencoded({ extended: false }));
        setupTurnstileLoginRoutes(app, {});
        await withServer(app, async baseUrl => {
            const response = await fetch(baseUrl + '/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: 'cf-turnstile-response='
            });
            const html = await response.text();
            assert.equal(response.status, 403);
            assert.match(html, /security check did not pass/i);
            assert.equal(response.headers.get('location'), null);
        });
    } finally {
        restore();
    }
});
