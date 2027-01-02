import { defineConfig } from 'vitest/config'

export default defineConfig({
    resolve: {
        alias: {
            // The layer for Phoenix types its JSX under a name that only TypeScript knows. It runs on React's own.
            'phoenix-views': 'react',
        },
    },
})
