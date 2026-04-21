# wsl-chrome-cdp-bridge

Bridge a Windows-local Chrome DevTools Protocol endpoint to WSL.

Chrome's `chrome://inspect/#remote-debugging` can expose a DevTools endpoint that
only listens on Windows `127.0.0.1`. WSL cannot reliably reach that loopback
address in NAT networking mode. This tool starts a small Windows-side bridge
process and exposes a stable HTTP/WebSocket CDP endpoint that WSL tools can use.

## Security

CDP can control your browser and read pages from logged-in sessions. Only run
this on machines you control, bind it to trusted networks, and do not expose the
bridge to the public internet.

Defaults are optimized for local WSL use:

- The bridge binds to `0.0.0.0:3457` on Windows so WSL can reach it.
- It reads Chrome's `DevToolsActivePort` file instead of requiring a fixed
  Chrome debugging port.
- It does not log page contents, cookies, request headers, or secret values.

## Requirements

- Windows with Chrome or Edge.
- WSL with Node.js 22+.
- Windows Node.js available in `PATH` for the bridge process.
- Chrome remote debugging enabled in `chrome://inspect/#remote-debugging`, or a
  Chrome instance started with a remote debugging port.

## Install

From the repo:

```bash
npm install
npm link
```

Or run directly:

```bash
node bin/wsl-chrome-cdp-bridge.js help
```

## Quick Start

1. Enable Chrome remote debugging on Windows:

   Open `chrome://inspect/#remote-debugging` and enable remote debugging.

2. Start the bridge from WSL:

   ```bash
   wsl-chrome-cdp-bridge start
   ```

3. Check status:

   ```bash
   wsl-chrome-cdp-bridge status
   ```

4. Use the printed URL with CDP clients:

   ```bash
   curl http://<windows-host>:3457/json/version
   chrome-devtools-mcp --browserUrl=http://<windows-host>:3457
   ```

## Commands

```bash
wsl-chrome-cdp-bridge doctor
wsl-chrome-cdp-bridge start
wsl-chrome-cdp-bridge status
wsl-chrome-cdp-bridge stop
```

Options:

```bash
--bridge-port <port>   Bridge port exposed to WSL, default 3457
--bridge-host <host>   Bridge bind host on Windows, default 0.0.0.0
--chrome-port <port>   Chrome DevTools port, auto-detected when omitted
--public-host <host>   Host written into rewritten WebSocket URLs
```

## How It Works

The WSL CLI discovers Chrome's `DevToolsActivePort` file under Windows user
profiles mounted at `/mnt/c/Users`. It copies a minimal Node.js bridge into a
Windows-accessible directory and starts it through PowerShell.

The Windows bridge proxies:

- `GET /health`
- `GET /json/version`
- `GET /json` and `GET /json/list`
- Raw WebSocket upgrades for `/devtools/browser/*` and `/devtools/page/*`
- Other HTTP CDP helper endpoints by passthrough

For `/json/version` and `/json/list`, the bridge rewrites
`webSocketDebuggerUrl` values so WSL clients connect back to the bridge instead
of Windows-only `127.0.0.1`.

## web-access Integration

Use the bridge URL as the Chrome endpoint for browser automation tools:

```bash
export CHROME_DEBUG_HOST=<windows-host>
export CHROME_DEBUG_PORT=3457
```

Then run your existing CDP client or `web-access` workflow against the bridge.

## Troubleshooting

If `doctor` reports that Chrome cannot be discovered:

- Confirm Chrome is open on Windows.
- Confirm `chrome://inspect/#remote-debugging` is enabled.
- Check whether `DevToolsActivePort` exists under
  `C:\Users\<you>\AppData\Local\Google\Chrome\User Data`.
- Pass `--chrome-port <port>` if you started Chrome manually.

If WSL cannot reach the bridge:

- Confirm Windows firewall allows the bridge port on trusted/private networks.
- Try `--public-host <windows-host-ip>` to force rewritten WebSocket URLs.
- Prefer WSL mirrored networking where available.

## Development

```bash
npm test
npm run lint
```
