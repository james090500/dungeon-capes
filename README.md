# Dungeon Capes

JavaScript Cloudflare Worker adapted from [onboard.mjs](https://codeberg.org/iraqies/dungeons2-first-login/raw/commit/38e8ca3d81c72954e61ea446e8983a9e3eca78cd/onboard.mjs).

Run `bun install` in WSL.

Run `bun run build` to build the Worker and public assets with cf and Vite. Keep the WSL symlink `cloudflare.config.ts` pointing at `cloudflare.config.js` for cf discovery. All configuration code is JavaScript.

For the first deployment, authenticate with `bunx cf auth login`. Use `bun run deploy` for subsequent deployments with unchanged secrets. Sign-in stays disabled until both are set. Restrict access to trusted users before enabling it. Use a Workers plan with enough subrequests for the polling interval plus about 20 game requests. A 50-request cap can interrupt slower sign-ins.

One POST streams the entire session. Keep the page open while signing in. Clear removes the visible log. Closing the page cannot undo completed game changes. No application storage, analytics, console logging, or refresh-token flow is used. Infrastructure and upstream service logs are outside this guarantee.

The Hero inventory check does not grant a license. The promotional claim is separate. HTTP 409 is interpreted as already redeemed following the supplied script. Game service availability, client authorization, and promotion eligibility are external dependencies.

