import { defineConfig, globalIgnores } from 'eslint/config'
import globals from 'globals'
import pluginJs from '@eslint/js'
import eslintPluginPrettierRecommended from 'eslint-plugin-prettier/recommended'

export default defineConfig([
    globalIgnores([
        '.cloudflare/**',
        '.wrangler/**',
        'node_modules/**',
        'dist/**',
    ]),
    pluginJs.configs.recommended,
    {
        files: ['**/*.{js,mjs,cjs}'],
        rules: {
            'prefer-const': [
                'error',
                {
                    destructuring: 'any',
                    ignoreReadBeforeAssign: false,
                },
            ],
        },
    },
    {
        files: ['*.config.{js,mjs,cjs}', 'test/**/*.{js,mjs,cjs}'],
        languageOptions: {
            globals: globals.node,
        },
    },
    {
        files: ['src/**/*.js'],
        languageOptions: {
            globals: { ...globals.serviceworker, ...globals.nodeBuiltin },
        },
    },
    {
        files: ['public/**/*.js'],
        languageOptions: {
            globals: globals.browser,
        },
    },
    eslintPluginPrettierRecommended,
])
