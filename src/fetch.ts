/// <reference lib="dom" />

import { EventSourceMessage, getBytes, getLines, getMessages } from './parse.js';
import crossFetch from 'cross-fetch';

export const EventStreamContentType = 'text/event-stream';

const DefaultRetryInterval = 1000;
const LastEventId = 'last-event-id';

export interface FetchEventSourceInit extends RequestInit {
    /**
     * The request headers, in any form `fetch` accepts: a plain object, a `Headers`
     * instance, or an array of `[name, value]` pairs. They are copied before use,
     * so the caller's object is never mutated.
     */
    headers?: HeadersInit,

    /**
     * Called when a response is received. Use this to validate that the response
     * actually matches what you expect (and throw if it doesn't.) If not provided,
     * will default to a basic validation to ensure the content-type is text/event-stream.
     */
    onopen?: (response: Response) => Promise<void>,

    /**
     * Called when a message is received. NOTE: Unlike the default browser
     * EventSource.onmessage, this callback is called for _all_ events,
     * even ones with a custom `event` field. Blocks that carry no `data` field
     * at all (comments such as `: keep-alive`, or `id`/`retry`-only blocks) are
     * not dispatched, per the Event Stream specification.
     */
    onmessage?: (ev: EventSourceMessage) => void;

    /**
     * Called when a response finishes. If you don't expect the server to kill
     * the connection, you can throw an exception here and retry using onerror.
     */
    onclose?: () => void;

    /**
     * Called when there is any error making the request / processing messages /
     * handling callbacks etc. Use this to control the retry strategy: if the
     * error is fatal, rethrow the error inside the callback to stop the entire
     * operation. Otherwise, you can return an interval (in milliseconds) after
     * which the request will automatically retry (with the last-event-id).
     * If this callback is not specified, or it returns undefined, fetchEventSource
     * will treat every error as retriable and will try again after 1 second.
     */
    onerror?: (err: any) => number | null | undefined | void,

    /**
     * If true, will keep the request open even if the document is hidden.
     * By default, fetchEventSource will close the request and reopen it
     * automatically when the document becomes visible again.
     */
    openWhenHidden?: boolean;

    /** The Fetch function to use. Defaults to window.fetch */
    fetch?: typeof fetch;
}

export function fetchEventSource(input: RequestInfo, {
    signal: inputSignal,
    headers: inputHeaders,
    onopen: inputOnOpen,
    onmessage,
    onclose,
    onerror,
    openWhenHidden,
    fetch: inputFetch,
    ...rest
}: FetchEventSourceInit) {
    return new Promise<void>((resolve, reject) => {
        // make a mutable copy of the input headers, since we add `accept` and
        // rewrite `last-event-id` on every attempt - never touch the caller's:
        const headers = toPlainHeaders(inputHeaders);
        if (!headers.accept) {
            headers.accept = EventStreamContentType;
        }

        // A signal that was aborted before this call can never fire the 'abort'
        // event below, so without this check the request would be opened and
        // streamed (or retried) even though the caller already cancelled:
        if (inputSignal?.aborted) {
            resolve();
            return;
        }

        let curRequestController: AbortController | undefined;
        function onVisibilityChange() {
            curRequestController?.abort(); // close existing request on every visibility change
            if (!document.hidden) {
                create(); // page is now visible again, recreate request.
            }
        }

        if ((typeof document !== 'undefined') && !openWhenHidden) {
            document.addEventListener('visibilitychange', onVisibilityChange);
        }

        let retryInterval = DefaultRetryInterval;
        let retryTimer: ReturnType<typeof setTimeout> | undefined;
        function dispose() {
            if ((typeof document !== 'undefined') && !openWhenHidden) {
                document.removeEventListener('visibilitychange', onVisibilityChange);
            }
            clearTimeout(retryTimer);
            curRequestController?.abort();
        }

        // if the incoming signal aborts, dispose resources and resolve:
        inputSignal?.addEventListener('abort', () => {
            dispose();
            resolve(); // don't waste time constructing/logging errors
        });

        const fetchFn = (() => {
            if (inputFetch) return inputFetch;
            if (typeof fetch !== 'undefined') return fetch;
            return crossFetch;
        })()

        const onopen = inputOnOpen ?? defaultOnOpen;
        async function create() {
            // track the controller of *this* attempt: an error from an attempt
            // we already aborted ourselves must never schedule a retry, even if
            // another attempt has started in the meantime (e.g. the page became
            // visible again while the aborted read was still unwinding).
            const requestController = new AbortController();
            curRequestController = requestController;
            try {
                const response = await fetchFn(input, {
                    ...rest,
                    headers,
                    signal: requestController.signal,
                });

                await onopen(response);

                await getBytes(response.body!, getLines(getMessages(id => {
                    if (id) {
                        // store the id and send it back on the next retry:
                        headers[LastEventId] = id;
                    } else {
                        // don't send the last-event-id header anymore:
                        delete headers[LastEventId];
                    }
                }, retry => {
                    retryInterval = retry;
                }, onmessage)));

                onclose?.();
                dispose();
                resolve();
            } catch (err) {
                if (!requestController.signal.aborted) {
                    // if we haven't aborted the request ourselves:
                    try {
                        // check if we need to retry:
                        const interval: any = onerror?.(err) ?? retryInterval;
                        clearTimeout(retryTimer);
                        retryTimer = setTimeout(create, interval);
                    } catch (innerErr) {
                        // we should not retry anymore:
                        dispose();
                        reject(innerErr);
                    }
                }
            }
        }

        create();
    });
}

function defaultOnOpen(response: Response) {
    const contentType = response.headers.get('content-type');
    if (!contentType?.startsWith(EventStreamContentType)) {
        throw new Error(`Expected content-type to be ${EventStreamContentType}, Actual: ${contentType}`);
    }
}

/**
 * Normalises whatever the caller passed as `headers` into a plain object.
 *
 * `fetch` accepts three shapes, but this library needs a mutable bag it can
 * rewrite on every attempt (`accept`, `last-event-id`). Spreading a `Headers`
 * instance with `{ ...headers }` yields `{}` - no own enumerable properties - so
 * custom headers used to disappear without any error. Doing the copy explicitly
 * keeps all three shapes working while leaving the caller's object untouched.
 */
function toPlainHeaders(input?: HeadersInit): Record<string, string> {
    if (!input) {
        return {};
    }

    // an array of [name, value] pairs. Checked before the Headers-like branch
    // below, because arrays have a forEach method of their own:
    if (Array.isArray(input)) {
        const headers: Record<string, string> = {};
        for (const [key, value] of input) {
            headers[key] = value;
        }
        return headers;
    }

    // a Headers instance, or anything Headers-like (fetch polyfills, undici):
    if (typeof (input as Headers).forEach === 'function') {
        const headers: Record<string, string> = {};
        (input as Headers).forEach((value, key) => {
            headers[key] = value;
        });
        return headers;
    }

    // a plain object (the only shape left once the two above are excluded):
    return { ...(input as Record<string, string>) };
}

