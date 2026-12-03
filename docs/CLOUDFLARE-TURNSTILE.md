# Cloudflare Turnstile for Starry sign-in

Starry protects the Discord OAuth entry point with a Cloudflare Turnstile Managed challenge. A browser challenge is not trusted by itself: the backend submits the response token to Cloudflare Siteverify and checks the verified hostname and the `login` action before creating a Discord OAuth redirect.

## Configure Cloudflare

1. Create a Turnstile widget using the **Managed** widget mode.
2. Add the hostname that serves the backend login challenge. The challenge is rendered by the Render backend, so add the Render service hostname (and any custom backend hostname used for sign-in).
3. Copy the widget's Site Key and Secret Key.

## Configure Render

In the Starry Render service's Environment settings, add:

- `TURNSTILE_SITE_KEY`: the Cloudflare public Site Key.
- `TURNSTILE_SECRET_KEY`: the Cloudflare Secret Key. Keep this private.

The Render blueprint declares both variables as `sync: false`; enter their values in Render's private environment settings. Do not commit the Secret Key, put it in frontend JavaScript, or send it in chat. Restart/redeploy the service after setting both values.

## Runtime behavior

- `GET /auth/login` renders the Turnstile challenge.
- `POST /auth/login` sends the token to Cloudflare Siteverify from the backend.
- Sign-in continues only when Siteverify reports success, the verified hostname matches the request hostname, and the action is `login`.
- Missing configuration, expired/replayed/invalid tokens, hostname/action mismatches, and Siteverify network errors fail closed.
- Login attempts are rate-limited. Challenge responses are marked no-store and have a restrictive Content Security Policy.
- Starry stores only a SHA-256 hash of each submitted challenge token under a unique MongoDB index before calling Siteverify. This blocks duplicate submissions locally, including closely spaced replays while Cloudflare's global replay detection converges. Receipts expire after five minutes.
- After Discord approves OAuth, the backend sends only a 60-second, one-use handoff code in the URL fragment. The browser exchanges it for the dashboard session; the long-lived session token is not placed in the URL query or request logs.
- A separate 10-minute server-side login grant is issued only after a successful Turnstile verification. The OAuth callback atomically consumes that grant as well as validating the state cookie, so a client cannot bypass the challenge by calling Discord OAuth and fabricating its own state/cookie pair. The grant stores only a hash of the random OAuth state and is single-use.

The public `/auth/status` endpoint reports only whether both Turnstile keys are configured. It never returns either value.

## Deployment note

Set both Render values before deploying the change to production. Until then, the login route intentionally returns a setup error rather than silently bypassing the CAPTCHA. Use a staging Render service for the OWASP runtime assessment; do not run active security scans against the production bot or website.
