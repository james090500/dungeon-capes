import { bindings, defineConfig } from 'cf/config'
import * as entrypoint from './src/index.js' with { type: 'cf-worker' }

export default defineConfig({
    worker: {
        name: 'dungeon-capes',
        compatibilityDate: '2026-06-01',
        compatibilityFlags: ['nodejs_compat', 'fetch_redirect_error'],
        entrypoint,
        assets: {},
        env: {
            MS_CLIENT_ID: bindings.secret(),
            D2_CLIENT_SECRET: bindings.secret(),
        },
        observability: { enabled: false },
    },
})
