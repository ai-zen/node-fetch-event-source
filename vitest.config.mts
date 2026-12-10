import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        environment: 'node',
        include: ['src/**/*.spec.ts'],
        // the fetch tests drive real sockets and wait out retry intervals:
        testTimeout: 10_000,
        hookTimeout: 10_000,
        coverage: {
            provider: 'v8',
            include: ['src/**/*.ts'],
            // index.ts is nothing but re-exports, so it has no statements to cover:
            exclude: ['src/**/*.spec.ts', 'src/index.ts'],
            reporter: ['text', 'html'],
        },
    },
});
