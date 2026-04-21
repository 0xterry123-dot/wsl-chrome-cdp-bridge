import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { resolveConfig } from '../src/config.js';

describe('resolveConfig', () => {
  it('uses stable defaults', () => {
    const config = resolveConfig({}, { platform: 'linux', cwd: '/repo' });

    assert.equal(config.bridgeHost, '0.0.0.0');
    assert.equal(config.bridgePort, 3457);
    assert.equal(config.chromeHost, '127.0.0.1');
    assert.equal(config.chromePort, 0);
    assert.equal(config.bridgeDir, '/mnt/e/lsy-wsl-data/tmp/wsl-chrome-cdp-bridge');
  });

  it('honors environment overrides', () => {
    const config = resolveConfig({
      BRIDGE_HOST: '127.0.0.1',
      BRIDGE_PORT: '4567',
      CHROME_DEBUG_HOST: 'localhost',
      CHROME_DEBUG_PORT: '9333',
      BRIDGE_DIR: '/tmp/bridge',
    }, { platform: 'linux', cwd: '/repo' });

    assert.equal(config.bridgeHost, '127.0.0.1');
    assert.equal(config.bridgePort, 4567);
    assert.equal(config.chromeHost, 'localhost');
    assert.equal(config.chromePort, 9333);
    assert.equal(config.bridgeDir, '/tmp/bridge');
  });

  it('rejects invalid ports', () => {
    assert.throws(() => resolveConfig({ BRIDGE_PORT: '70000' }), /Invalid BRIDGE_PORT/);
    assert.throws(() => resolveConfig({ CHROME_DEBUG_PORT: 'x' }), /Invalid CHROME_DEBUG_PORT/);
  });
});
