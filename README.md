# Dungeon Capes

Cloudflare Workers application adapted from [onboard.mjs](https://codeberg.org/iraqies/dungeons2-first-login/raw/commit/38e8ca3d81c72954e61ea446e8983a9e3eca78cd/onboard.mjs).

The Worker serves the existing browser application from `public/` and streams
onboarding progress as NDJSON from `POST /start`. There is no Express server,
Docker image, separate static host, or database.

## Development

Install Node.js 22.19+ (Node.js 24 LTS recommended). The Cloudflare CLI must
run on **Node.js**, not the Bun runtime.

```sh
npm ci
npm run dev
```

Open the local URL printed by `cf dev` (normally http://localhost:8787).

The project uses the Cloudflare `cf` CLI and `cloudflare.config.ts`.
`wrangler.config.ts` only configures the bundler and static asset directory
used underneath `cf`; no separate Wrangler deployment is required.

## HTTP transport

All upstream requests use the transport configured by `HTTP_TRANSPORT`:

- `fetch` (default): standard Workers fetch API.
- `tcp`: outbound TLS sockets through `cloudflare:sockets`, with HTTP/1.1.
  Supports HTTPS, Content-Length, chunked and connection-close responses,
  interim responses, gzip/deflate, and cancellation. Responses in this mode
  are buffered and limited to 8 MiB. It does not follow redirects or retry
  requests automatically.

Select the transport in your local `.env` (or `.dev.vars`) file, or set it
when starting the development server or deploying:

```sh
HTTP_TRANSPORT=tcp npm run dev
HTTP_TRANSPORT=tcp npm run deploy
```

TCP connections are subject to Workers networking restrictions and upstream
service policies. A rate-limited response is still an error; neither
transport automatically switches or retries it.

## Optional Hero configuration

Use your existing `.env` for local development (or copy `.env.example` if
you do not already have a file). Use `.dev.vars` instead only if you prefer
it; do not use both files together.

The optional Hero step reads the following Worker environment bindings:

- `HERO_AUTH`
- `HERO_IDENTITY`
- `HERO_REFERENCE`

Keep these values private. Configure them as encrypted Worker secrets in the
Cloudflare dashboard or with the CLI after the initial deploy:

```sh
npx cf workers secrets update HERO_AUTH --worker dungeon-capes
npx cf workers secrets update HERO_IDENTITY --worker dungeon-capes
npx cf workers secrets update HERO_REFERENCE --worker dungeon-capes
```

The Hero step is skipped if any of these credentials are missing, or if
inventory already contains the cape. Frosty redemption is independent of
the optional Hero result.

## Validate and deploy

```sh
npm test
npm run build
npx cf auth login
npm run deploy
```

For CI, provide Cloudflare credentials through the platform's secret store
if deploying. The included GitHub Actions workflow only validates tests and
the Worker build; it does not publish automatically.

Keep the browser tab open during sign-in. The application does not retain
user tokens or account details. Closing the tab cancels the session, but
cannot undo upstream changes that have already completed.
