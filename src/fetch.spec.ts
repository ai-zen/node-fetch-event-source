import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import { describe, expect, it } from 'vitest';

import { EventStreamContentType, fetchEventSource, type EventSourceMessage } from './index.js';

type Handler = (req: IncomingMessage, res: ServerResponse, attempt: number) => void;

interface RecordedRequest {
    headers: IncomingMessage['headers'];
    method?: string;
    body: string;
    at: number;
}

interface TestServer {
    url: string;
    requests: RecordedRequest[];
}

/**
 * Runs `fn` against a fresh SSE server that records every request it receives.
 * The server is always torn down, including connections the client left open.
 */
async function withServer(handler: Handler, fn: (server: TestServer) => Promise<void>) {
    const requests: RecordedRequest[] = [];
    const httpServer = createServer((req, res) => {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', () => {
            requests.push({ headers: req.headers, method: req.method, body, at: Date.now() });
            handler(req, res, requests.length);
        });
    });

    await new Promise<void>(resolve => httpServer.listen(0, '127.0.0.1', resolve));
    const { port } = httpServer.address() as AddressInfo;

    try {
        await fn({ url: `http://127.0.0.1:${port}/sse`, requests });
    } finally {
        httpServer.closeAllConnections();
        await new Promise<void>((resolve, reject) => {
            httpServer.close(err => err ? reject(err) : resolve());
        });
    }
}

function openStream(res: ServerResponse) {
    res.writeHead(200, { 'content-type': EventStreamContentType, 'cache-control': 'no-cache' });
}

function delay(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

describe('fetchEventSource', () => {
    it('delivers parsed messages and resolves when the stream ends', async () => {
        await withServer((_req, res) => {
            openStream(res);
            res.write('id: 1\nevent: tick\ndata: hello\n\n');
            res.write('data: first\ndata: second\n\n');
            res.end();
        }, async server => {
            const messages: EventSourceMessage[] = [];
            let closed = false;

            await fetchEventSource(server.url, {
                onmessage: msg => messages.push(msg),
                onclose: () => { closed = true; },
            });

            expect(messages.map(msg => [msg.id, msg.event, msg.data])).toEqual([
                ['1', 'tick', 'hello'],
                ['', '', 'first\nsecond'],
            ]);
            expect(closed).toBe(true);
            expect(server.requests).toHaveLength(1);
            // accept defaults to the event stream content type:
            expect(server.requests[0].headers.accept).toBe(EventStreamContentType);
        });
    });

    it('does not dispatch keep-alive comment blocks', async () => {
        await withServer((_req, res) => {
            openStream(res);
            res.write(': keep-alive\n\n');
            res.write('data: real\n\n');
            res.write(': keep-alive\n\n');
            res.end();
        }, async server => {
            const messages: EventSourceMessage[] = [];

            await fetchEventSource(server.url, { onmessage: msg => messages.push(msg) });

            expect(messages.map(msg => msg.data)).toEqual(['real']);
        });
    });

    it('passes the request method, headers and body through to fetch', async () => {
        await withServer((_req, res) => {
            openStream(res);
            res.end('data: ok\n\n');
        }, async server => {
            await fetchEventSource(server.url, {
                method: 'POST',
                headers: { 'content-type': 'application/json', 'x-custom': 'yes' },
                body: JSON.stringify({ foo: 'bar' }),
            });

            const [request] = server.requests;
            expect(request.method).toBe('POST');
            expect(request.headers['x-custom']).toBe('yes');
            expect(request.body).toBe('{"foo":"bar"}');
            // a custom accept header still wins, but the default is filled in when absent:
            expect(request.headers.accept).toBe(EventStreamContentType);
        });
    });

    it('keeps a caller supplied accept header', async () => {
        await withServer((_req, res) => {
            openStream(res);
            res.end('data: ok\n\n');
        }, async server => {
            await fetchEventSource(server.url, {
                headers: { accept: 'text/event-stream, application/json' },
            });

            expect(server.requests[0].headers.accept).toBe('text/event-stream, application/json');
        });
    });

    it('rejects and stops retrying when onerror rethrows', async () => {
        await withServer((_req, res) => {
            res.writeHead(500, { 'content-type': 'text/plain' });
            res.end('boom');
        }, async server => {
            const errors: unknown[] = [];

            await expect(fetchEventSource(server.url, {
                onerror(err) {
                    errors.push(err);
                    throw err;
                },
            })).rejects.toThrow(/Expected content-type to be text\/event-stream/);

            expect(errors).toHaveLength(1);
            expect(server.requests).toHaveLength(1);
        });
    });

    it('retries after the interval returned by onerror', async () => {
        await withServer((_req, res, attempt) => {
            if (attempt === 1) {
                res.writeHead(503, { 'content-type': 'text/plain' });
                res.end('unavailable');
                return;
            }
            openStream(res);
            res.end('data: ok\n\n');
        }, async server => {
            const errors: unknown[] = [];
            const messages: EventSourceMessage[] = [];

            await fetchEventSource(server.url, {
                onmessage: msg => messages.push(msg),
                onerror(err) {
                    errors.push(err);
                    return 200;
                },
            });

            expect(errors).toHaveLength(1);
            expect(messages.map(msg => msg.data)).toEqual(['ok']);
            expect(server.requests).toHaveLength(2);
            expect(server.requests[1].at - server.requests[0].at).toBeGreaterThanOrEqual(180);
        });
    });

    it('resumes with last-event-id and honours the retry interval sent by the server', async () => {
        let sawFirstMessage: (() => void) | undefined;
        const firstMessageSeen = new Promise<void>(resolve => sawFirstMessage = resolve);

        await withServer((_req, res, attempt) => {
            openStream(res);
            if (attempt === 1) {
                res.write('retry: 150\nid: 42\ndata: first\n\n');
                // drop the connection once the client has the id, so it can only
                // recover the stream by reconnecting:
                void firstMessageSeen.then(() => res.destroy());
                return;
            }
            res.end('data: second\n\n');
        }, async server => {
            const messages: EventSourceMessage[] = [];

            await fetchEventSource(server.url, {
                onmessage(msg) {
                    messages.push(msg);
                    if (msg.id === '42') sawFirstMessage?.();
                },
            });

            expect(messages.map(msg => msg.data)).toEqual(['first', 'second']);
            expect(server.requests).toHaveLength(2);
            expect(server.requests[1].headers['last-event-id']).toBe('42');
            expect(server.requests[1].at - server.requests[0].at).toBeGreaterThanOrEqual(120);
        });
    });

    it('stops sending last-event-id once the server clears the id', async () => {
        let sawFirst: (() => void) | undefined;
        let sawSecond: (() => void) | undefined;
        const firstSeen = new Promise<void>(resolve => sawFirst = resolve);
        const secondSeen = new Promise<void>(resolve => sawSecond = resolve);

        await withServer((_req, res, attempt) => {
            openStream(res);
            if (attempt === 1) {
                res.write('retry: 50\nid: 42\ndata: first\n\n');
                void firstSeen.then(() => res.destroy());
                return;
            }
            if (attempt === 2) {
                // an empty id resets the last event id, so the next retry must
                // not send the header at all:
                res.write('id:\ndata: second\n\n');
                void secondSeen.then(() => res.destroy());
                return;
            }
            res.end('data: third\n\n');
        }, async server => {
            const messages: EventSourceMessage[] = [];

            await fetchEventSource(server.url, {
                onmessage(msg) {
                    messages.push(msg);
                    if (msg.data === 'first') sawFirst?.();
                    if (msg.data === 'second') sawSecond?.();
                },
            });

            expect(messages.map(msg => msg.data)).toEqual(['first', 'second', 'third']);
            expect(server.requests).toHaveLength(3);
            expect(server.requests[1].headers['last-event-id']).toBe('42');
            expect(server.requests[2].headers['last-event-id']).toBeUndefined();
        });
    });

    it('resolves and stops when the incoming signal aborts', async () => {
        const controller = new AbortController();

        await withServer((_req, res) => {
            openStream(res);
            res.write('data: first\n\n');
            // keep the connection open: only the abort can end this stream
        }, async server => {
            const messages: EventSourceMessage[] = [];
            let closed = false;

            const done = fetchEventSource(server.url, {
                signal: controller.signal,
                onmessage(msg) {
                    messages.push(msg);
                    controller.abort();
                },
                onclose: () => { closed = true; },
            });

            await expect(done).resolves.toBeUndefined();
            expect(messages.map(msg => msg.data)).toEqual(['first']);
            expect(closed).toBe(false);
            expect(server.requests).toHaveLength(1);
        });
    });

    it('closes the stream while the document is hidden and reopens it when visible', async () => {
        class FakeDocument extends EventTarget {
            hidden = false;
        }
        const fakeDocument = new FakeDocument();
        (globalThis as any).document = fakeDocument;

        try {
            let sawFirstMessage: (() => void) | undefined;
            const firstMessageSeen = new Promise<void>(resolve => sawFirstMessage = resolve);

            await withServer((_req, res, attempt) => {
                openStream(res);
                if (attempt === 1) {
                    res.write('id: 7\ndata: first\n\n');
                    return; // stays open until the visibility handler aborts it
                }
                res.end('data: second\n\n');
            }, async server => {
                const messages: EventSourceMessage[] = [];

                const done = fetchEventSource(server.url, {
                    onmessage(msg) {
                        messages.push(msg);
                        if (msg.data === 'first') sawFirstMessage?.();
                    },
                });

                await firstMessageSeen;
                fakeDocument.hidden = true;
                fakeDocument.dispatchEvent(new Event('visibilitychange'));
                await delay(20);

                fakeDocument.hidden = false;
                fakeDocument.dispatchEvent(new Event('visibilitychange'));

                await done;

                expect(messages.map(msg => msg.data)).toEqual(['first', 'second']);
                expect(server.requests).toHaveLength(2);
                expect(server.requests[1].headers['last-event-id']).toBe('7');
            });
        } finally {
            delete (globalThis as any).document;
        }
    });

    it('keeps the stream open while hidden when openWhenHidden is set', async () => {
        class FakeDocument extends EventTarget {
            hidden = false;
        }
        const fakeDocument = new FakeDocument();
        (globalThis as any).document = fakeDocument;

        try {
            let sawFirstMessage: (() => void) | undefined;
            const firstMessageSeen = new Promise<void>(resolve => sawFirstMessage = resolve);

            await withServer((_req, res) => {
                openStream(res);
                res.write('id: 7\ndata: first\n\n');
                void firstMessageSeen.then(() => res.end('data: second\n\n'));
            }, async server => {
                const messages: EventSourceMessage[] = [];

                const done = fetchEventSource(server.url, {
                    openWhenHidden: true,
                    onmessage(msg) {
                        messages.push(msg);
                        if (msg.data === 'first') sawFirstMessage?.();
                    },
                });

                await firstMessageSeen;
                fakeDocument.hidden = true;
                fakeDocument.dispatchEvent(new Event('visibilitychange'));
                await delay(20);

                await done;

                expect(messages.map(msg => msg.data)).toEqual(['first', 'second']);
                // no reconnect: the single request survived the page being hidden
                expect(server.requests).toHaveLength(1);
            });
        } finally {
            delete (globalThis as any).document;
        }
    });

    it('does not open a connection when the signal is already aborted', async () => {
        const controller = new AbortController();
        controller.abort();

        await withServer((_req, res) => {
            openStream(res);
            res.end('data: never\n\n');
        }, async server => {
            const messages: EventSourceMessage[] = [];

            await expect(fetchEventSource(server.url, {
                signal: controller.signal,
                onmessage: msg => messages.push(msg),
            })).resolves.toBeUndefined();

            expect(server.requests).toHaveLength(0);
            expect(messages).toEqual([]);
        });
    });

    it('accepts headers as a Headers instance or as an array of pairs', async () => {
        await withServer((_req, res) => {
            openStream(res);
            res.end('data: ok\n\n');
        }, async server => {
            await fetchEventSource(server.url, { headers: new Headers({ 'x-test': 'from-headers' }) });
            await fetchEventSource(server.url, { headers: [['x-test', 'from-pairs']] });

            expect(server.requests).toHaveLength(2);
            expect(server.requests[0].headers['x-test']).toBe('from-headers');
            expect(server.requests[1].headers['x-test']).toBe('from-pairs');
            // accept is still defaulted for every accepted header shape:
            expect(server.requests[0].headers.accept).toBe(EventStreamContentType);
            expect(server.requests[1].headers.accept).toBe(EventStreamContentType);
        });
    });

    it('calls a headers factory before every attempt', async () => {
        let calls = 0;

        await withServer((_req, res, attempt) => {
            if (attempt === 1) {
                res.writeHead(503, { 'content-type': 'text/plain' });
                res.end('unavailable');
                return;
            }
            openStream(res);
            res.end('data: ok\n\n');
        }, async server => {
            await fetchEventSource(server.url, {
                headers: () => ({ 'x-attempt': String(++calls) }),
                onerror: () => 20,
            });

            expect(calls).toBe(2);
            expect(server.requests).toHaveLength(2);
            expect(server.requests[0].headers['x-attempt']).toBe('1');
            expect(server.requests[1].headers['x-attempt']).toBe('2');
        });
    });

    it('awaits an async headers factory and picks up a refreshed token', async () => {
        let token = 'stale';

        await withServer((_req, res, attempt) => {
            if (attempt === 1) {
                res.writeHead(401, { 'content-type': 'text/plain' });
                res.end('expired');
                return;
            }
            openStream(res);
            res.end('data: ok\n\n');
        }, async server => {
            const refresh = async () => {
                const current = token;
                token = 'fresh'; // the reconnect sees the refreshed value
                return { authorization: `Bearer ${current}` };
            };

            const messages: EventSourceMessage[] = [];
            await fetchEventSource(server.url, {
                headers: refresh,
                onmessage: msg => messages.push(msg),
                onerror: () => 20,
            });

            expect(server.requests[0].headers.authorization).toBe('Bearer stale');
            expect(server.requests[1].headers.authorization).toBe('Bearer fresh');
            expect(messages.map(msg => msg.data)).toEqual(['ok']);
        });
    });

    it('routes a throwing headers factory to onerror', async () => {
        const failure = new Error('token refresh failed');

        await withServer((_req, res) => {
            openStream(res);
            res.end('data: never\n\n');
        }, async server => {
            const errors: unknown[] = [];

            await expect(fetchEventSource(server.url, {
                headers: () => { throw failure; },
                onerror(err) {
                    errors.push(err);
                    throw err;
                },
            })).rejects.toBe(failure);

            expect(errors).toHaveLength(1);
            expect(server.requests).toHaveLength(0);
        });
    });

    it('combines a headers factory with last-event-id', async () => {
        let sawFirstMessage: (() => void) | undefined;
        const firstMessageSeen = new Promise<void>(resolve => sawFirstMessage = resolve);

        await withServer((_req, res, attempt) => {
            openStream(res);
            if (attempt === 1) {
                res.write('id: 99\ndata: first\n\n');
                void firstMessageSeen.then(() => res.destroy());
                return;
            }
            res.end('data: second\n\n');
        }, async server => {
            const messages: EventSourceMessage[] = [];

            await fetchEventSource(server.url, {
                // a brand new object on every attempt: last-event-id still has to
                // survive, because the library tracks it separately
                headers: () => ({ 'x-fresh': 'yes' }),
                onmessage(msg) {
                    messages.push(msg);
                    if (msg.data === 'first') sawFirstMessage?.();
                },
            });

            expect(messages.map(msg => msg.data)).toEqual(['first', 'second']);
            expect(server.requests[1].headers['last-event-id']).toBe('99');
            expect(server.requests[1].headers['x-fresh']).toBe('yes');
        });
    });

    it('does not mutate the headers object it was given', async () => {
        const headers = { 'x-test': 'yes' };

        await withServer((_req, res) => {
            openStream(res);
            res.end('data: ok\n\n');
        }, async server => {
            await fetchEventSource(server.url, { headers });

            expect(server.requests[0].headers.accept).toBe(EventStreamContentType);
            // the default accept header was added to a copy, not to the caller's object:
            expect(headers).toEqual({ 'x-test': 'yes' });
        });
    });

    it('uses a custom fetch implementation', async () => {
        const delegate = globalThis.fetch;
        const calls: string[] = [];

        await withServer((_req, res) => {
            openStream(res);
            res.end('data: ok\n\n');
        }, async server => {
            const messages: EventSourceMessage[] = [];

            await fetchEventSource(server.url, {
                fetch: ((input: any, init: any) => {
                    calls.push(String(input));
                    return delegate(input, init);
                }) as typeof fetch,
                onmessage: msg => messages.push(msg),
            });

            expect(calls).toEqual([server.url]);
            expect(messages.map(msg => msg.data)).toEqual(['ok']);
        });
    });

    it('falls back to cross-fetch when there is no global fetch', async () => {
        const originalFetch = globalThis.fetch;
        // the fallback is chosen when the request is made, not when this module loads:
        delete (globalThis as any).fetch;

        try {
            await withServer((_req, res) => {
                openStream(res);
                res.end('data: via cross-fetch\n\n');
            }, async server => {
                const messages: EventSourceMessage[] = [];

                await fetchEventSource(server.url, { onmessage: msg => messages.push(msg) });

                expect(messages.map(msg => msg.data)).toEqual(['via cross-fetch']);
            });
        } finally {
            globalThis.fetch = originalFetch;
        }
    });

    it('reports a failing custom fetch to onerror', async () => {
        const failure = new Error('no network');

        await expect(fetchEventSource('http://127.0.0.1:1/sse', {
            fetch: (() => Promise.reject(failure)) as typeof fetch,
            onerror(err) {
                throw err;
            },
        })).rejects.toBe(failure);
    });
});
