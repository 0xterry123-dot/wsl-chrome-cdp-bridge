import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  buildWindowsStartScript,
  inferWslHostFromRouteTable,
  parseArgs,
  windowsBridgeCommand,
} from '../src/cli.js';

describe('parseArgs', () => {
  it('parses command and long flags', () => {
    assert.deepEqual(parseArgs(['start', '--bridge-port', '4567', '--verbose']), {
      command: 'start',
      flags: {
        bridgePort: '4567',
        verbose: true,
      },
    });
  });
});

describe('windowsBridgeCommand', () => {
  it('builds a Windows node command for the bridge server', () => {
    const command = windowsBridgeCommand({
      bridgeDirWin: 'E:\\bridge',
      bridgeHost: '0.0.0.0',
      bridgePort: 3457,
      chromeHost: '127.0.0.1',
      chromePort: 43362,
      publicHost: '172.19.176.1',
    });

    assert.match(command, /set BRIDGE_HOST=0\.0\.0\.0/);
    assert.match(command, /set CHROME_DEBUG_PORT=43362/);
    assert.match(command, /node "%~dp0server\.js"/);
  });
});

describe('buildWindowsStartScript', () => {
  it('wraps the command in a hidden PowerShell start process', () => {
    const script = buildWindowsStartScript('E:\\bridge\\start.cmd');

    assert.match(script, /Start-Process/);
    assert.match(script, /WindowStyle Hidden/);
  });
});

describe('inferWslHostFromRouteTable', () => {
  it('decodes the default gateway from /proc/net/route', () => {
    const routeTable = [
      'Iface\tDestination\tGateway',
      'eth0\t00000000\t01B013AC',
    ].join('\n');

    assert.equal(inferWslHostFromRouteTable(routeTable), '172.19.176.1');
  });
});
