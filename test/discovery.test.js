import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  parseDevToolsActivePort,
  rewriteDevToolsUrl,
  rewriteVersionPayload,
  unique,
} from '../src/discovery.js';

describe('parseDevToolsActivePort', () => {
  it('parses Chrome DevToolsActivePort content', () => {
    const result = parseDevToolsActivePort('43362\n/devtools/browser/abc\n');

    assert.deepEqual(result, {
      port: 43362,
      browserPath: '/devtools/browser/abc',
    });
  });

  it('rejects malformed content', () => {
    assert.throws(
      () => parseDevToolsActivePort('not-a-port\n/devtools/browser/abc\n'),
      /Invalid DevToolsActivePort port/,
    );
    assert.throws(
      () => parseDevToolsActivePort('43362\n/not-devtools/abc\n'),
      /Invalid DevToolsActivePort browser path/,
    );
  });
});

describe('rewriteDevToolsUrl', () => {
  it('rewrites host and port while preserving path', () => {
    assert.equal(
      rewriteDevToolsUrl(
        'ws://127.0.0.1:43362/devtools/browser/abc',
        '172.19.176.1',
        3457,
      ),
      'ws://172.19.176.1:3457/devtools/browser/abc',
    );
  });
});

describe('rewriteVersionPayload', () => {
  it('rewrites the debugger url and browser url', () => {
    const rewritten = rewriteVersionPayload({
      Browser: 'Chrome/144',
      webSocketDebuggerUrl: 'ws://127.0.0.1:43362/devtools/browser/abc',
    }, {
      publicHost: '172.19.176.1',
      publicPort: 3457,
    });

    assert.equal(
      rewritten.webSocketDebuggerUrl,
      'ws://172.19.176.1:3457/devtools/browser/abc',
    );
    assert.equal(rewritten.browserUrl, 'http://172.19.176.1:3457');
  });
});

describe('unique', () => {
  it('deduplicates values while preserving order', () => {
    assert.deepEqual(unique(['a', 'b', 'a', 'c']), ['a', 'b', 'c']);
  });
});
