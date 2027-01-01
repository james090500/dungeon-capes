import { defineConfig } from 'cf/config'

export default defineConfig({
    worker: {
        name: 'dungeon-capes',
        compatibilityDate: '2026-12-28',
        workersDev: false,
        previewUrls: false,
        domains: ['dungeons.james090500.dev'],
    },
})
