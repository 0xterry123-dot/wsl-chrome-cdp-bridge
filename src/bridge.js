import http from 'node:http';
import net from 'node:net';

import { rewriteDevToolsUrl, rewriteVersionPayload } from './discovery.js';

function httpJson(url, timeoutMs = 3000) {
  return fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
    .then(async (response) => {
      const text = await response.text();
      if (!response.ok) {
        const error = new Error(`HTTP ${response.status} from ${url}`);
        error.status = response.status;
        error.body = text;
        throw error;
      }
      return text ? JSON.parse(text) : null;
    });
}

function readJsonBody(message) {
  return new Promise((resolve, reject) => {
    let data = '';
    message.setEncoding('utf8');
    message.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1024 * 1024) {
        reject(new Error('Request body too large'));
        message.destroy();
      }
    });
    message.on('end', () => {
      if (!data) {
        resolve(null);
        return;
      }
      try {
        resolve(JSON.parse(data));
      } catch (error) {
        reject(error);
      }
    });
    message.on('error', reject);
  });
}

async function browserCommand(chromeBaseUrl, method, params = {}) {
  const wsUrl = this?.browserPath
    ? `ws://${this.chromeHost}:${this.chromePort}${this.browserPath}`
    : await httpJson(`${chromeBaseUrl}/json/version`, 3000)
      .then((version) => version?.webSocketDebuggerUrl)
      .catch(() => null);
  if (!wsUrl) {
    throw new Error('Chrome browser websocket endpoint is unavailable');
  }
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  try {
    const id = 1;
    const response = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`CDP command timed out: ${method}`)), 10000);
      ws.addEventListener('message', (event) => {
        const message = JSON.parse(String(event.data));
        if (message.id !== id) return;
        clearTimeout(timer);
        if (message.error) {
          reject(new Error(message.error.message || JSON.stringify(message.error)));
        } else {
          resolve(message.result || {});
        }
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
    return response;
  } finally {
    ws.close();
  }
}

export function rewriteTargetList(targets, { publicHost, publicPort }) {
  if (!Array.isArray(targets)) return targets;
  return targets.map((target) => {
    if (!target?.webSocketDebuggerUrl) return target;
    return {
      ...target,
      webSocketDebuggerUrl: rewriteDevToolsUrl(
        target.webSocketDebuggerUrl,
        publicHost,
        publicPort,
      ),
    };
  });
}

export function synthesizeVersionPayload({ chromeHost, chromePort, browserPath, browser = 'Chrome' }) {
  return {
    Browser: browser,
    'Protocol-Version': '1.3',
    webSocketDebuggerUrl: `ws://${chromeHost}:${chromePort}${browserPath}`,
  };
}

export function targetInfosToJsonList(targetInfos, { chromeHost, chromePort }) {
  if (!Array.isArray(targetInfos)) return [];
  return targetInfos.map((target) => ({
    id: target.targetId,
    type: target.type,
    title: target.title,
    url: target.url,
    attached: target.attached,
    webSocketDebuggerUrl: `ws://${chromeHost}:${chromePort}/devtools/page/${target.targetId}`,
  }));
}

export function selectPublicHost({ configuredPublicHost, requestHost, bridgeHost }) {
  if (configuredPublicHost) return configuredPublicHost;
  const hostWithoutPort = String(requestHost || '').split(':')[0];
  if (hostWithoutPort) return hostWithoutPort;
  if (bridgeHost && bridgeHost !== '0.0.0.0') return bridgeHost;
  return '127.0.0.1';
}

export function isWebSocketUpgrade(request) {
  const upgrade = String(request.headers.upgrade || '').toLowerCase();
  const connection = String(request.headers.connection || '').toLowerCase();
  return upgrade === 'websocket' && connection.includes('upgrade');
}

function pipeSocketPair(clientSocket, chromeSocket, head) {
  chromeSocket.on('connect', () => {
    if (head?.length) chromeSocket.write(head);
    clientSocket.pipe(chromeSocket);
    chromeSocket.pipe(clientSocket);
  });
  chromeSocket.on('error', () => clientSocket.destroy());
  clientSocket.on('error', () => chromeSocket.destroy());
  clientSocket.on('close', () => chromeSocket.destroy());
  chromeSocket.on('close', () => clientSocket.destroy());
}

export function createBridgeServer(options) {
  const {
    bridgeHost = '0.0.0.0',
    bridgePort = 3457,
    chromeHost = '127.0.0.1',
    chromePort,
    publicHost = '',
    browserPath = '',
  } = options;

  if (!chromePort) {
    throw new Error('chromePort is required to start the bridge server');
  }

  const chromeBaseUrl = `http://${chromeHost}:${chromePort}`;
  const server = http.createServer(async (request, response) => {
    const requestUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    const resolvedPublicHost = selectPublicHost({
      configuredPublicHost: publicHost,
      requestHost: request.headers.host,
      bridgeHost,
    });
    const rewriteOptions = {
      publicHost: resolvedPublicHost,
      publicPort: bridgePort,
    };

    try {
      if (requestUrl.pathname === '/health') {
        const version = await httpJson(`${chromeBaseUrl}/json/version`, 2000).catch((error) => {
          if (browserPath && error.status === 404) {
            return synthesizeVersionPayload({ chromeHost, chromePort, browserPath });
          }
          return { error: error.message };
        });
        response.writeHead(version.error ? 503 : 200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({
          ok: !version.error,
          chromeHost,
          chromePort,
          bridgeHost,
          bridgePort,
          publicHost: resolvedPublicHost,
          chrome: version.error ? null : version.Browser,
          error: version.error || null,
        }, null, 2));
        return;
      }

      if (requestUrl.pathname === '/json/version') {
        const version = await httpJson(`${chromeBaseUrl}/json/version`, 3000).catch((error) => {
          if (browserPath && error.status === 404) {
            return synthesizeVersionPayload({
              chromeHost,
              chromePort,
              browserPath,
            });
          }
          throw error;
        });
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify(rewriteVersionPayload(version, rewriteOptions), null, 2));
        return;
      }

      if (requestUrl.pathname === '/json' || requestUrl.pathname === '/json/list') {
        const targets = await httpJson(`${chromeBaseUrl}${requestUrl.pathname}`, 3000).catch(async (error) => {
          if (options.browserPath && error.status === 404) {
            const result = await browserCommand.call(options, chromeBaseUrl, 'Target.getTargets');
            return targetInfosToJsonList(result.targetInfos || [], { chromeHost, chromePort });
          }
          throw error;
        });
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify(rewriteTargetList(targets, rewriteOptions), null, 2));
        return;
      }

      if (requestUrl.pathname === '/json/new' || requestUrl.pathname === '/json/new/') {
        const targetUrl = requestUrl.searchParams.get('url') || 'about:blank';
        const result = await browserCommand.call(options, chromeBaseUrl, 'Target.createTarget', { url: targetUrl });
        const target = {
          id: result.targetId,
          type: 'page',
          title: '',
          url: targetUrl,
          attached: false,
          webSocketDebuggerUrl: `ws://${chromeHost}:${chromePort}/devtools/page/${result.targetId}`,
        };
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify(rewriteTargetList([target], rewriteOptions)[0], null, 2));
        return;
      }

      if (requestUrl.pathname === '/cdp') {
        if (request.method !== 'POST') {
          response.writeHead(405, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ ok: false, error: 'POST required' }));
          return;
        }
        const body = await readJsonBody(request);
        const result = await browserCommand.call(options, chromeBaseUrl, body?.method, body?.params || {});
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ ok: true, result }, null, 2));
        return;
      }

      const proxyUrl = `${chromeBaseUrl}${requestUrl.pathname}${requestUrl.search}`;
      const init = {
        method: request.method,
        headers: request.headers,
        signal: AbortSignal.timeout(30000),
      };
      if (!['GET', 'HEAD'].includes(request.method || 'GET')) {
        init.body = request;
        init.duplex = 'half';
      }
      const proxyResponse = await fetch(proxyUrl, init);
      response.writeHead(proxyResponse.status, Object.fromEntries(proxyResponse.headers));
      if (proxyResponse.body) {
        await proxyResponse.body.pipeTo(new WritableStream({
          write(chunk) {
            response.write(chunk);
          },
          close() {
            response.end();
          },
          abort(error) {
            response.destroy(error);
          },
        }));
      } else {
        response.end();
      }
    } catch (error) {
      response.writeHead(error.status || 502, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ ok: false, error: error.message }, null, 2));
    }
  });

  server.on('upgrade', (request, clientSocket, head) => {
    if (!isWebSocketUpgrade(request)) {
      clientSocket.destroy();
      return;
    }
    const chromeSocket = net.createConnection(chromePort, chromeHost);
    const targetUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    const headers = [
      `GET ${targetUrl.pathname}${targetUrl.search} HTTP/${request.httpVersion}`,
      ...Object.entries(request.headers).map(([key, value]) => {
        if (key.toLowerCase() === 'host') return `host: ${chromeHost}:${chromePort}`;
        return `${key}: ${Array.isArray(value) ? value.join(', ') : value}`;
      }),
      '',
      '',
    ].join('\r\n');
    chromeSocket.write(headers);
    pipeSocketPair(clientSocket, chromeSocket, head);
  });

  return {
    server,
    listen() {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(bridgePort, bridgeHost, () => {
          server.off('error', reject);
          resolve(server.address());
        });
      });
    },
  };
}
