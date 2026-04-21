import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { resolveConfig } from './config.js';
import {
  discoverDevToolsActivePort,
  toWindowsPath,
} from './discovery.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const POWERSHELL_EXE = '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';

function camelCaseFlag(flag) {
  return flag.replace(/-([a-z])/g, (_, char) => char.toUpperCase());
}

export function parseArgs(argv) {
  const [command = 'help', ...rest] = argv;
  const flags = {};
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index];
    if (!arg.startsWith('--')) continue;
    const name = camelCaseFlag(arg.slice(2));
    const next = rest[index + 1];
    if (!next || next.startsWith('--')) {
      flags[name] = true;
    } else {
      flags[name] = next;
      index += 1;
    }
  }
  return { command, flags };
}

export function windowsBridgeCommand({
  bridgeHost,
  bridgePort,
  bridgeDirWin,
  chromeHost,
  chromePort,
  publicHost = '',
}) {
  return [
    '@echo off',
    `set BRIDGE_HOST=${bridgeHost}`,
    `set BRIDGE_PORT=${bridgePort}`,
    `set BRIDGE_PUBLIC_HOST=${publicHost}`,
    `set CHROME_DEBUG_HOST=${chromeHost}`,
    `set CHROME_DEBUG_PORT=${chromePort}`,
    'node "%~dp0server.js"',
    '',
  ].join('\r\n');
}

export function buildWindowsStartScript(cmdPathWin) {
  const escaped = cmdPathWin.replaceAll("'", "''");
  return `Start-Process -FilePath '${escaped}' -WindowStyle Hidden`;
}

function writeBridgeFiles(config, discovery) {
  fs.mkdirSync(config.bridgeDir, { recursive: true });
  const serverEntry = [
    "import { createBridgeServer } from './bridge.js';",
    "import { resolveConfig } from './config.js';",
    "import { discoverDevToolsActivePort } from './discovery.js';",
    '',
    'const config = resolveConfig();',
    'const discovery = discoverDevToolsActivePort();',
    'if (!config.chromePort && discovery?.port) config.chromePort = discovery.port;',
    'const app = createBridgeServer({ ...config, browserPath: discovery?.browserPath });',
    'await app.listen();',
    'console.log(JSON.stringify({ ok: true, bridgeHost: config.bridgeHost, bridgePort: config.bridgePort, chromeHost: config.chromeHost, chromePort: config.chromePort }));',
    '',
  ].join('\n');

  for (const file of ['bridge.js', 'config.js', 'discovery.js']) {
    fs.copyFileSync(path.join(ROOT, 'src', file), path.join(config.bridgeDir, file));
  }
  fs.writeFileSync(path.join(config.bridgeDir, 'server.js'), serverEntry, 'utf8');

  const cmd = windowsBridgeCommand({
    bridgeDirWin: toWindowsPath(config.bridgeDir),
    bridgeHost: config.bridgeHost,
    bridgePort: config.bridgePort,
    chromeHost: config.chromeHost,
    chromePort: config.chromePort || discovery?.port,
    publicHost: config.publicHost,
  });
  fs.writeFileSync(path.join(config.bridgeDir, 'start.cmd'), cmd, 'utf8');
}

function spawnPowerShell(command) {
  const child = spawn(POWERSHELL_EXE, ['-NoProfile', '-Command', command], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
}

async function httpJson(url, timeoutMs = 2000) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

export function inferWslHostFromRouteTable(routeTable) {
  const route = String(routeTable)
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .find((fields) => fields[1] === '00000000' && fields[2]);
  if (!route?.[2]) return '';
  const bytes = route[2].match(/../g)?.map((part) => parseInt(part, 16));
  return bytes?.length === 4 ? bytes.reverse().join('.') : '';
}

function inferWslHost() {
  try {
    const host = inferWslHostFromRouteTable(fs.readFileSync('/proc/net/route', 'utf8'));
    if (host) return host;
  } catch {}

  try {
    const resolv = fs.readFileSync('/etc/resolv.conf', 'utf8');
    return resolv.split(/\r?\n/).map((line) => line.match(/^nameserver\s+(\S+)/)?.[1]).find(Boolean) || '127.0.0.1';
  } catch {
    return '127.0.0.1';
  }
}

function printJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

export async function runCli(argv = process.argv.slice(2), env = process.env) {
  const { command, flags } = parseArgs(argv);
  const config = resolveConfig({
    ...env,
    BRIDGE_PORT: flags.bridgePort || env.BRIDGE_PORT,
    BRIDGE_HOST: flags.bridgeHost || env.BRIDGE_HOST,
    CHROME_DEBUG_PORT: flags.chromePort || env.CHROME_DEBUG_PORT,
    CHROME_DEBUG_HOST: flags.chromeHost || env.CHROME_DEBUG_HOST,
    BRIDGE_PUBLIC_HOST: flags.publicHost || env.BRIDGE_PUBLIC_HOST,
  });

  if (command === 'help' || flags.help) {
    process.stdout.write([
      'Usage: wsl-chrome-cdp-bridge <command> [options]',
      '',
      'Commands:',
      '  doctor   Check WSL, Chrome, and bridge reachability',
      '  start    Start the Windows-side CDP bridge',
      '  status   Print bridge health and integration URLs',
      '  stop     Stop node bridge processes launched from the bridge directory',
      '',
      'Options:',
      '  --bridge-port <port>   Bridge port exposed to WSL (default 3457)',
      '  --bridge-host <host>   Bridge bind host on Windows (default 0.0.0.0)',
      '  --chrome-port <port>   Chrome DevTools port; auto-detected when omitted',
      '  --public-host <host>   Host written into rewritten WebSocket URLs',
      '',
    ].join('\n'));
    return 0;
  }

  const discovery = discoverDevToolsActivePort(env);
  if (!config.chromePort && discovery) {
    config.chromePort = discovery.port;
  }

  if (command === 'doctor') {
    const host = config.publicHost || inferWslHost();
    const healthUrl = `http://${host}:${config.bridgePort}/health`;
    let health = null;
    try {
      health = await httpJson(healthUrl);
    } catch (error) {
      health = { ok: false, error: error.message };
    }
    printJson({
      ok: Boolean(discovery && config.chromePort),
      isWsl: Boolean(env.WSL_INTEROP || env.WSL_DISTRO_NAME || fs.existsSync('/mnt/c')),
      powershell: fs.existsSync(POWERSHELL_EXE),
      chrome: discovery,
      bridge: {
        dir: config.bridgeDir,
        host,
        port: config.bridgePort,
        health,
      },
    });
    return health?.ok ? 0 : 1;
  }

  if (command === 'start') {
    if (!config.chromePort) {
      throw new Error('Chrome DevTools port not found. Enable Chrome remote debugging or pass --chrome-port.');
    }
    writeBridgeFiles(config, discovery);
    const cmdPathWin = toWindowsPath(path.join(config.bridgeDir, 'start.cmd'));
    spawnPowerShell(buildWindowsStartScript(cmdPathWin));
    printJson({
      ok: true,
      bridgeDir: config.bridgeDir,
      chromePort: config.chromePort,
      bridgePort: config.bridgePort,
      next: `wsl-chrome-cdp-bridge doctor --bridge-port ${config.bridgePort}`,
    });
    return 0;
  }

  if (command === 'status') {
    const host = config.publicHost || inferWslHost();
    const baseUrl = `http://${host}:${config.bridgePort}`;
    let health = null;
    try {
      health = await httpJson(`${baseUrl}/health`);
    } catch (error) {
      health = { ok: false, error: error.message };
    }
    printJson({
      baseUrl,
      health,
      env: {
        CHROME_DEBUG_HOST: host,
        CHROME_DEBUG_PORT: String(config.bridgePort),
        CDP_PROXY_URL: baseUrl,
      },
      chromeDevToolsMcp: `chrome-devtools-mcp --browserUrl=${baseUrl}`,
    });
    return health?.ok ? 0 : 1;
  }

  if (command === 'stop') {
    const bridgeDirWin = toWindowsPath(config.bridgeDir).replaceAll('\\', '\\\\');
    const ps = [
      `$needle='${bridgeDirWin.replaceAll("'", "''")}'`,
      "Get-CimInstance Win32_Process -Filter \"name = 'node.exe'\" | Where-Object { $_.CommandLine -like \"*$needle*\" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }",
    ].join('; ');
    spawnPowerShell(ps);
    printJson({ ok: true, stopping: config.bridgeDir });
    return 0;
  }

  throw new Error(`Unknown command: ${command}`);
}

export function main() {
  runCli().then((code) => {
    process.exitCode = code;
  }).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
