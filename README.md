# Dungeon Capes

Standalone Express 5 application adapted from [onboard.mjs](https://codeberg.org/iraqies/dungeons2-first-login/raw/commit/38e8ca3d81c72954e61ea446e8983a9e3eca78cd/onboard.mjs). Use Node.js 22.9+ and Bun.

Run `bun install --frozen-lockfile` and `bun run start`. Open http://127.0.0.1:3000. Use `bun run dev` for watch mode. No build step is required.

## Configuration

The Microsoft client ID and VEX client value are constants in src/onboard.js. The following server settings are optional.

- HOST defaults to 127.0.0.1 on the host and 0.0.0.0 in the image. PORT defaults to 3000.
- PUBLIC_ORIGIN should be the browser-facing origin, including scheme and any nonstandard port, when behind a reverse proxy. Example: `PUBLIC_ORIGIN=https://capes.example.org`.

For Docker, run `docker build -t dungeon-capes .` then `docker run --rm -p 127.0.0.1:3000:3000 dungeon-capes`. Use HTTPS and restrict access to trusted users for remote deployments. Disable proxy buffering and allow long-lived responses for POST /start.

Keep the page open during sign-in. The app streams progress without storing user tokens or account details. Closing the page cannot reverse completed game changes. Upstream services and hosting infrastructure may keep their own records.

## Optional Hero cape claim

Copy .env.example to .env if needed. Set HERO_LICENSE_JWT to the Windows entitlement body's licenseJWT value without a Bearer prefix. Set HERO_HARDWARE_ID to the matching hardwareId. Keep both private. Restart Bun or recreate the Compose service after editing .env.

The server skips owned capes and only submits a license whose LicenseTokenClaim.customDeveloperString matches the current VEX profile. It cannot mint or renew licenses. VEX validates the submission. The app checks inventory again before reporting a grant. Frosty redemption proceeds independently of the Hero result.
