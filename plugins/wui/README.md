# wui

guri in a browser. The gateway serves it, on http://127.0.0.1:4821.

## From another computer

It is plain HTTP, so it only answers on this computer until you put HTTPS in front, like Caddy or `tailscale serve`, and write that address in `url`. With an address without HTTPS the gateway does not open the port, because anybody on the way could read the passwords.

In `server` of `config.json`:

- `listen`: the address and the port of the gateway, like `0.0.0.0:4821`. `GURI_LISTEN` says it for one run
- `url`: the address that people open, like `https://guri.example.com`. `GURI_URL` says it for one run
- `proxies`: the addresses of the servers in front, which guri believes about who asks. Behind one whose address nobody knows, `GURI_PROXIED=1` counts wrong passwords only by name
- `web: false`: the gateway goes on without the web

## On a server apart

`guri wui --url https://guri.example.com` serves only the web, and keeps nothing. It has its own `listen`, `url` and `proxies` in `plugins.wui` of its `config.json`. The gateway has to have the address of this server in its `server.proxies`.
