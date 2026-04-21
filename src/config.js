const DEFAULT_BRIDGE_DIR = '/mnt/e/lsy-wsl-data/tmp/wsl-chrome-cdp-bridge';

function parsePort(value, name, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid ${name}: ${value}`);
  }
  return port;
}

export function resolveConfig(env = process.env, runtime = {}) {
  return {
    bridgeHost: env.BRIDGE_HOST || '0.0.0.0',
    bridgePort: parsePort(env.BRIDGE_PORT, 'BRIDGE_PORT', 3457),
    chromeHost: env.CHROME_DEBUG_HOST || '127.0.0.1',
    chromePort: parsePort(env.CHROME_DEBUG_PORT, 'CHROME_DEBUG_PORT', 0),
    bridgeDir: env.BRIDGE_DIR || env.WSL_CHROME_CDP_BRIDGE_DIR || DEFAULT_BRIDGE_DIR,
    publicHost: env.BRIDGE_PUBLIC_HOST || '',
    windowsChromeUserDataDir: env.CHROME_USER_DATA_DIR || '',
    platform: runtime.platform || process.platform,
    cwd: runtime.cwd || process.cwd(),
  };
}
