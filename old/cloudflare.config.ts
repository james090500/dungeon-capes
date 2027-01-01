import { bindings, defineConfig } from 'cf/config'

export default defineConfig({
    worker: {
        name: 'dungeon-capes',
        entrypoint: './src/index.js',
        compatibilityDate: '2026-12-28',
        compatibilityFlags: ['nodejs_compat'],
        assets: {
            runWorkerFirst: true,
        },
        workersDev: false,
        previewUrls: false,
        domains: ['dungeons.james090500.dev'],
        observability: {
            enabled: true,
            issues: {
                enabled: true,
            },
        },
        env: {
            ASSETS: bindings.assets(),
            HTTP_TRANSPORT: bindings.text('tcp'),

            HERO_AUTH: bindings.secret(),
            HERO_IDENTITY: bindings.secret(),
            HERO_REFERENCE: bindings.secret(),
        },
    },
})
