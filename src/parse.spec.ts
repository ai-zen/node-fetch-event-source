import { describe, expect, it } from 'vitest';

import * as parse from './parse.js';

describe('parse', () => {
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();

    describe('getBytes', () => {
        it('reads a ReadableStream through its reader', async () => {
            const stream = new ReadableStream<Uint8Array>({
                start(controller) {
                    controller.enqueue(encoder.encode('abc'));
                    controller.enqueue(encoder.encode('def'));
                    controller.close();
                },
            });

            const chunks: string[] = [];
            await parse.getBytes(stream, arr => chunks.push(decoder.decode(arr)));

            expect(chunks).toEqual(['abc', 'def']);
        });

        it('reads an async iterable (e.g. a node stream)', async () => {
            async function* generate() {
                yield encoder.encode('abc');
                yield encoder.encode('def');
            }

            const chunks: string[] = [];
            await parse.getBytes(generate() as any, arr => chunks.push(decoder.decode(arr)));

            expect(chunks).toEqual(['abc', 'def']);
        });

        it('rejects a stream that is neither readable nor async iterable', async () => {
            await expect(parse.getBytes({} as any, () => { })).rejects.toThrow(/Unsupported stream type/);
        });
    });

    describe('getLines', () => {
        it('single line', () => {
            // arrange:
            let lineNum = 0;
            const next = parse.getLines((line, fieldLength) => {
                ++lineNum;
                expect(decoder.decode(line)).toEqual('id: abc');
                expect(fieldLength).toEqual(2);
            });

            // act:
            next(encoder.encode('id: abc\n'));

            // assert:
            expect(lineNum).toBe(1);
        });

        it('multiple lines', () => {
            // arrange:
            let lineNum = 0;
            const next = parse.getLines((line, fieldLength) => {
                ++lineNum;
                expect(decoder.decode(line)).toEqual(lineNum === 1 ? 'id: abc' : 'data: def');
                expect(fieldLength).toEqual(lineNum === 1 ? 2 : 4);
            });

            // act:
            next(encoder.encode('id: abc\n'));
            next(encoder.encode('data: def\n'));

            // assert:
            expect(lineNum).toBe(2);
        });

        it('single line split across multiple arrays', () => {
            // arrange:
            let lineNum = 0;
            const next = parse.getLines((line, fieldLength) => {
                ++lineNum;
                expect(decoder.decode(line)).toEqual('id: abc');
                expect(fieldLength).toEqual(2);
            });

            // act:
            next(encoder.encode('id: a'));
            next(encoder.encode('bc\n'));

            // assert:
            expect(lineNum).toBe(1);
        });

        it('multiple lines split across multiple arrays', () => {
            // arrange:
            let lineNum = 0;
            const next = parse.getLines((line, fieldLength) => {
                ++lineNum;
                expect(decoder.decode(line)).toEqual(lineNum === 1 ? 'id: abc' : 'data: def');
                expect(fieldLength).toEqual(lineNum === 1 ? 2 : 4);
            });

            // act:
            next(encoder.encode('id: ab'));
            next(encoder.encode('c\nda'));
            next(encoder.encode('ta: def\n'));

            // assert:
            expect(lineNum).toBe(2);
        });

        it('new line', () => {
            // arrange:
            let lineNum = 0;
            const next = parse.getLines((line, fieldLength) => {
                ++lineNum;
                expect(decoder.decode(line)).toEqual('');
                expect(fieldLength).toEqual(-1);
            });

            // act:
            next(encoder.encode('\n'));

            // assert:
            expect(lineNum).toBe(1);
        });

        it('comment line', () => {
            // arrange:
            let lineNum = 0;
            const next = parse.getLines((line, fieldLength) => {
                ++lineNum;
                expect(decoder.decode(line)).toEqual(': this is a comment');
                expect(fieldLength).toEqual(0);
            });

            // act:
            next(encoder.encode(': this is a comment\n'));

            // assert:
            expect(lineNum).toBe(1);
        });

        it('line with no field', () => {
            // arrange:
            let lineNum = 0;
            const next = parse.getLines((line, fieldLength) => {
                ++lineNum;
                expect(decoder.decode(line)).toEqual('this is an invalid line');
                expect(fieldLength).toEqual(-1);
            });

            // act:
            next(encoder.encode('this is an invalid line\n'));

            // assert:
            expect(lineNum).toBe(1);
        });

        it('line with multiple colons', () => {
            // arrange:
            let lineNum = 0;
            const next = parse.getLines((line, fieldLength) => {
                ++lineNum;
                expect(decoder.decode(line)).toEqual('id: abc: def');
                expect(fieldLength).toEqual(2);
            });

            // act:
            next(encoder.encode('id: abc: def\n'));

            // assert:
            expect(lineNum).toBe(1);
        });

        it('single byte array with multiple lines separated by \\n', () => {
            // arrange:
            let lineNum = 0;
            const next = parse.getLines((line, fieldLength) => {
                ++lineNum;
                expect(decoder.decode(line)).toEqual(lineNum === 1 ? 'id: abc' : 'data: def');
                expect(fieldLength).toEqual(lineNum === 1 ? 2 : 4);
            });

            // act:
            next(encoder.encode('id: abc\ndata: def\n'));

            // assert:
            expect(lineNum).toBe(2);
        });

        it('single byte array with multiple lines separated by \\r', () => {
            // arrange:
            let lineNum = 0;
            const next = parse.getLines((line, fieldLength) => {
                ++lineNum;
                expect(decoder.decode(line)).toEqual(lineNum === 1 ? 'id: abc' : 'data: def');
                expect(fieldLength).toEqual(lineNum === 1 ? 2 : 4);
            });

            // act:
            next(encoder.encode('id: abc\rdata: def\r'));

            // assert:
            expect(lineNum).toBe(2);
        });

        it('single byte array with multiple lines separated by \\r\\n', () => {
            // arrange:
            let lineNum = 0;
            const next = parse.getLines((line, fieldLength) => {
                ++lineNum;
                expect(decoder.decode(line)).toEqual(lineNum === 1 ? 'id: abc' : 'data: def');
                expect(fieldLength).toEqual(lineNum === 1 ? 2 : 4);
            });

            // act:
            next(encoder.encode('id: abc\r\ndata: def\r\n'));

            // assert:
            expect(lineNum).toBe(2);
        });
    });

    describe('getMessages', () => {
        it('happy path', () => {
            // arrange:
            let msgNum = 0;
            const next = parse.getMessages(id => {
                expect(id).toEqual('abc');
            }, retry => {
                expect(retry).toEqual(42);
            }, msg => {
                ++msgNum;
                expect(msg).toEqual({
                    retry: 42,
                    id: 'abc',
                    event: 'def',
                    data: 'ghi'
                });
            });

            // act:
            next(encoder.encode('retry: 42'), 5);
            next(encoder.encode('id: abc'), 2);
            next(encoder.encode('event:def'), 5);
            next(encoder.encode('data:ghi'), 4);
            next(encoder.encode(''), -1);

            // assert:
            expect(msgNum).toBe(1);
        });

        it('skips unknown fields', () => {
            const ids: string[] = [];
            const retries: number[] = [];
            let msgNum = 0;
            const next = parse.getMessages(id => ids.push(id), retry => retries.push(retry), () => ++msgNum);

            // act:
            next(encoder.encode('id: abc'), 2);
            next(encoder.encode('foo: null'), 3);
            next(encoder.encode(''), -1);

            // assert:
            expect(ids).toEqual(['abc']);
            expect(retries).toEqual([]);
            // the message has no data, so it is not dispatched:
            expect(msgNum).toBe(0);
        });

        it('ignores a non-integer retry', () => {
            const retries: number[] = [];
            let msgNum = 0;
            const next = parse.getMessages(() => { }, retry => retries.push(retry), () => ++msgNum);

            // act:
            next(encoder.encode('retry: def'), 5);
            next(encoder.encode(''), -1);

            // assert:
            expect(retries).toEqual([]);
            expect(msgNum).toBe(0);
        });

        it('skips comment-only messages', () => {
            // arrange:
            const ids: string[] = [];
            let msgNum = 0;
            const next = parse.getMessages(id => ids.push(id), () => {
                throw new Error('retry should not be called');
            }, () => ++msgNum);

            // act: a keep-alive block, i.e. exactly what servers send between events
            next(encoder.encode(':'), 0);
            next(encoder.encode(':    '), 0);
            next(encoder.encode(': keep-alive'), 0);
            next(encoder.encode(''), -1);

            // assert:
            expect(ids).toEqual([]);
            expect(msgNum).toBe(0);
        });

        it('skips messages whose data field is empty', () => {
            let msgNum = 0;
            const next = parse.getMessages(() => { }, () => { }, () => ++msgNum);

            // act: field present but no value, then a real message
            next(encoder.encode('data:'), 4);
            next(encoder.encode(''), -1);
            next(encoder.encode('data: real'), 4);
            next(encoder.encode(''), -1);

            // assert:
            expect(msgNum).toBe(1);
        });

        it('dispatches a message carrying only an event type once data arrives', () => {
            const messages: parse.EventSourceMessage[] = [];
            const next = parse.getMessages(() => { }, () => { }, msg => messages.push(msg));

            // act: the `event` buffered by the first block is not dispatched on its
            // own, but it does not leak into the next message either
            next(encoder.encode('event: ping'), 5);
            next(encoder.encode(''), -1);
            next(encoder.encode('data: payload'), 4);
            next(encoder.encode(''), -1);

            // assert:
            expect(messages).toEqual([{ id: '', event: '', data: 'payload', retry: undefined }]);
        });

        it('should append data split across multiple lines', () => {
            // arrange:
            let msgNum = 0;
            const next = parse.getMessages(() => {
                throw new Error('id should not be called');
            }, () => {
                throw new Error('retry should not be called');
            }, msg => {
                ++msgNum;
                expect(msg).toEqual({
                    data: 'YHOO\n+2\n\n10',
                    id: '',
                    event: '',
                    retry: undefined,
                });
            });

            // act:
            next(encoder.encode('data:YHOO'), 4);
            next(encoder.encode('data: +2'), 4);
            next(encoder.encode('data'), 4);
            next(encoder.encode('data: 10'), 4);
            next(encoder.encode(''), -1);

            // assert:
            expect(msgNum).toBe(1);
        });

        it('should reset id if sent multiple times', () => {
            // arrange:
            const ids: string[] = [];
            const next = parse.getMessages(id => ids.push(id), () => {
                throw new Error('retry should not be called');
            }, msg => {
                // the `id`-only block is not dispatched, so only the second one lands here
                expect(msg.data).toEqual('after reset');
            });

            // act:
            next(encoder.encode('id: foo'), 2);
            next(encoder.encode(''), -1);
            next(encoder.encode('id'), 2);
            next(encoder.encode(''), -1);
            next(encoder.encode('data: after reset'), 4);
            next(encoder.encode(''), -1);

            // assert:
            expect(ids).toEqual(['foo', '']);
        });
    });
});
