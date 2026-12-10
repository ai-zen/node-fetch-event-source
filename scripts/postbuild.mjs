import { mkdirSync, writeFileSync } from 'node:fs';

/**
 * Node decides whether a `.js` file is CommonJS or ESM from the closest
 * package.json `type` field. The root package has no `type` (so `require()`
 * works out of the box), which would make the ESM build parse as CommonJS and
 * fail. Stamping each output directory keeps both builds loadable:
 * `require('@ai-zen/node-fetch-event-source')` and `import ... from ...`.
 */
const outputDirectories = [
    ['lib/cjs', { type: 'commonjs' }],
    ['lib/esm', { type: 'module' }],
];

for (const [directory, manifest] of outputDirectories) {
    mkdirSync(directory, { recursive: true });
    writeFileSync(`${directory}/package.json`, `${JSON.stringify(manifest, null, 2)}\n`);
}
