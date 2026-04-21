import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  isWebSocketUpgrade,
  rewriteTargetList,
  targetInfosToJsonList,
  selectPublicHost,
  synthesizeVersionPayload,
} from '../src/bridge.js';

describe('rewriteTargetList', () => {
  it('rewrites target websocket urls', () => {
    const targets = [{
      id: 'page-1',
      webSocketDebuggerUrl: 'ws://127.0.0.1:43362/devtools/page/page-1',
    }];

    assert.deepEqual(rewriteTargetList(targets, {
      publicHost: '172.19.176.1',
      publicPort: 3457,
    }), [{
      id: 'page-1',
      webSocketDebuggerUrl: 'ws://172.19.176.1:3457/devtools/page/page-1',
    }]);
  });
});

describe('selectPublicHost', () => {
  it('prefers configured public host', () => {
    assert.equal(selectPublicHost({
      configuredPublicHost: 'example.test',
      requestHost: '127.0.0.1:3457',
      bridgeHost: '0.0.0.0',
    }), 'example.test');
  });

  it('uses request host when bridge is wildcard', () => {
    assert.equal(selectPublicHost({
      configuredPublicHost: '',
      requestHost: '172.19.176.1:3457',
      bridgeHost: '0.0.0.0',
    }), '172.19.176.1');
  });
});

describe('isWebSocketUpgrade', () => {
  it('detects websocket upgrade requests', () => {
    assert.equal(isWebSocketUpgrade({
      headers: {
        upgrade: 'websocket',
        connection: 'keep-alive, Upgrade',
      },
    }), true);
  });

  it('rejects normal http requests', () => {
    assert.equal(isWebSocketUpgrade({ headers: {} }), false);
  });
});

describe('synthesizeVersionPayload', () => {
  it('builds a CDP-compatible version response from DevToolsActivePort data', () => {
    assert.deepEqual(synthesizeVersionPayload({
      chromeHost: '127.0.0.1',
      chromePort: 43362,
      browserPath: '/devtools/browser/abc',
    }), {
      Browser: 'Chrome',
      'Protocol-Version': '1.3',
      webSocketDebuggerUrl: 'ws://127.0.0.1:43362/devtools/browser/abc',
    });
  });
});

describe('targetInfosToJsonList', () => {
  it('converts browser Target.getTargets result to /json/list shape', () => {
    assert.deepEqual(targetInfosToJsonList([{
      targetId: 'page-1',
      type: 'page',
      title: 'Example',
      url: 'https://example.com/',
      attached: false,
    }], {
      chromeHost: '127.0.0.1',
      chromePort: 43362,
    }), [{
      id: 'page-1',
      type: 'page',
      title: 'Example',
      url: 'https://example.com/',
      attached: false,
      webSocketDebuggerUrl: 'ws://127.0.0.1:43362/devtools/page/page-1',
    }]);
  });
});
