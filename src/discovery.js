import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function parseDevToolsActivePort(content) {
  const lines = String(content).trim().split(/\r?\n/).filter(Boolean);
  const port = Number(lines[0]);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`Invalid DevToolsActivePort port: ${lines[0] ?? ''}`);
  }
  const browserPath = lines[1] || '';
  if (!browserPath.startsWith('/devtools/browser/')) {
    throw new Error(`Invalid DevToolsActivePort browser path: ${browserPath}`);
  }
  return { port, browserPath };
}

export function unique(values) {
  return Array.from(new Set(values.filter(Boolean)));
}

export function toWindowsPath(wslPath) {
  if (wslPath.startsWith('/mnt/') && wslPath.length > 6) {
    const drive = wslPath.slice(5, 6).toUpperCase();
    const rest = wslPath.slice(7).replaceAll('/', '\\');
    return `${drive}:\\${rest}`;
  }
  return wslPath;
}

export function toWslPath(windowsPath) {
  const match = String(windowsPath).match(/^([A-Za-z]):\\(.*)$/);
  if (!match) return windowsPath;
  return `/mnt/${match[1].toLowerCase()}/${match[2].replaceAll('\\', '/')}`;
}

export function windowsProfileCandidates(env = process.env) {
  const candidates = [];
  if (env.CHROME_USER_DATA_DIR) candidates.push(env.CHROME_USER_DATA_DIR);
  if (env.LOCALAPPDATA) {
    candidates.push(path.join(env.LOCALAPPDATA, 'Google', 'Chrome', 'User Data'));
    candidates.push(path.join(env.LOCALAPPDATA, 'Microsoft', 'Edge', 'User Data'));
  }

  const usersRoot = '/mnt/c/Users';
  try {
    for (const user of fs.readdirSync(usersRoot)) {
      candidates.push(path.join(usersRoot, user, 'AppData', 'Local', 'Google', 'Chrome', 'User Data'));
      candidates.push(path.join(usersRoot, user, 'AppData', 'Local', 'Microsoft', 'Edge', 'User Data'));
    }
  } catch {}

  if (process.platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    candidates.push(path.join(localAppData, 'Google', 'Chrome', 'User Data'));
    candidates.push(path.join(localAppData, 'Microsoft', 'Edge', 'User Data'));
    const usersRoot = 'C:\\Users';
    try {
      for (const user of fs.readdirSync(usersRoot)) {
        candidates.push(path.join(usersRoot, user, 'AppData', 'Local', 'Google', 'Chrome', 'User Data'));
        candidates.push(path.join(usersRoot, user, 'AppData', 'Local', 'Microsoft', 'Edge', 'User Data'));
      }
    } catch {}
  }

  return unique(candidates);
}

export function discoverDevToolsActivePort(env = process.env) {
  const files = windowsProfileCandidates(env).map((candidate) => path.join(candidate, 'DevToolsActivePort'));
  for (const filePath of files) {
    try {
      const parsed = parseDevToolsActivePort(fs.readFileSync(filePath, 'utf8'));
      return { ...parsed, filePath, userDataDir: path.dirname(filePath) };
    } catch {}
  }
  return null;
}

export function rewriteDevToolsUrl(url, host, port) {
  const parsed = new URL(url);
  parsed.hostname = host;
  parsed.port = String(port);
  return parsed.toString();
}

export function rewriteVersionPayload(payload, { publicHost, publicPort }) {
  const rewritten = { ...payload };
  if (rewritten.webSocketDebuggerUrl) {
    rewritten.webSocketDebuggerUrl = rewriteDevToolsUrl(
      rewritten.webSocketDebuggerUrl,
      publicHost,
      publicPort,
    );
  }
  rewritten.browserUrl = `http://${publicHost}:${publicPort}`;
  return rewritten;
}
