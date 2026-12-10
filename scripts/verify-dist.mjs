import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

/**
 * Guards the packaging contract: both builds must be loadable by their intended
 * consumer, expose the same public API, and ship self-contained source maps.
 * Run after `npm run build`.
 */
const require = createRequire(import.meta.url);

const builds = {
    cjs: require('../lib/cjs/index.js'),
    esm: await import('../lib/esm/index.js'),
};

for (const [name, build] of Object.entries(builds)) {
    assert.equal(typeof build.fetchEventSource, 'function', `${name}: fetchEventSource is exported`);
    assert.equal(build.EventStreamContentType, 'text/event-stream', `${name}: EventStreamContentType is exported`);
    assert.deepEqual(
        Object.keys(build).filter(key => key !== 'default').sort(),
        ['EventStreamContentType', 'fetchEventSource'],
        `${name}: unexpected runtime exports`,
    );
}

// `src/` is not part of the published package, so a source map that only points
// at it makes webpack / create-react-app's source-map-loader emit a warning for
// every file it touches. inlineSources keeps the maps self-contained.
for (const dir of ['lib/cjs', 'lib/esm']) {
    for (const file of readdirSync(new URL(`../${dir}/`, import.meta.url))) {
        if (!file.endsWith('.js.map')) continue;

        const map = JSON.parse(readFileSync(new URL(`../${dir}/${file}`, import.meta.url), 'utf8'));
        assert.ok(
            Array.isArray(map.sourcesContent) && map.sourcesContent.length > 0 && map.sourcesContent.every(Boolean),
            `${dir}/${file}: source map does not embed its sources (enable inlineSources in tsconfig)`,
        );
    }
}

console.log('verify:dist ok - lib/cjs and lib/esm load, expose the public API, and ship self-contained source maps');
