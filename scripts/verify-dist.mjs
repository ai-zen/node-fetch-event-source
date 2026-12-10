import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

/**
 * Guards the packaging contract: both builds must be loadable by their intended
 * consumer and expose the same public API. Run after `npm run build`.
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

console.log('verify:dist ok - lib/cjs and lib/esm both load and expose the public API');
