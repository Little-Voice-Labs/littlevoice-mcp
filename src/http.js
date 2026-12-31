#!/usr/bin/env node
// A hosted version, not running anywhere since 2026-12-31: MCP over HTTP. Each request carries the caller's own
// API key; nothing is stored, and neither keys nor requests are logged.
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import http from "node:http";
import { pathToFileURL } from "node:url";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { connect } from "./api.js";
import { createServer } from "./server.js";

const MAX_BODY = 256 * 1024; // text only: recordings can't be sent here
const KEY_TTL_MS = 5 * 60_000;

function refuse(res, status, message, headers = {}) {
  res.writeHead(status, { "content-type": "application/json", ...headers })
    .end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }));
}

export function createHttpServer({ LITTLEVOICE_BASE_URL } = process.env) {
  const { baseUrl } = connect({ LITTLEVOICE_BASE_URL }).lv; // also refuses an unencrypted address at startup
  const checked = new Map(); // hash of a key the API accepted -> when to ask again

  // A wrong key should fail when the client connects, not at the first tool call. If the API can't
  // say (down, rate-limited), let the request in: every tool call is checked by the API anyway.
  async function rejected(key) {
    const id = createHash("sha256").update(key).digest("hex");
    if (checked.get(id) > Date.now()) return false;
    let status;
    try {
      const r = await fetch(new URL("/v1/g2p?text=a", baseUrl), { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(5000) });
      status = r.status;
      await r.body?.cancel();
    } catch { return false; }
    if (status === 200) {
      if (checked.size >= 10_000) checked.clear();
      checked.set(id, Date.now() + KEY_TTL_MS);
    }
    return status === 401;
  }

  async function handle(req, res) {
    const path = req.url.split("?")[0];
    if (path === "/healthz" && req.method === "GET") return res.writeHead(200, { "content-type": "application/json" }).end('{"status":"ok"}');
    if (path !== "/mcp" && path !== "/") return refuse(res, 404, "Not found. The MCP endpoint is /mcp");
    // No sessions, so there is no stream to GET and nothing to DELETE.
    if (req.method !== "POST") return refuse(res, 405, "Method not allowed", { allow: "POST" });

    const key = /^Bearer +(lv_(?:live|test)_[\w-]{1,200})$/i.exec(req.headers.authorization ?? "")?.[1];
    if (!key || await rejected(key)) {
      const message = key ? "This API key is not valid. It may have been revoked."
        : "Send your API key as: Authorization: Bearer lv_live_... Get one at https://littlevoicelabs.com/signup";
      return refuse(res, 401, message, { "www-authenticate": "Bearer" });
    }

    const server = createServer(connect({ LITTLEVOICE_BASE_URL, LITTLEVOICE_API_KEY: key }), { hosted: true });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, maxRequestBodySize: MAX_BODY });
    res.on("close", () => { server.close().catch(() => {}); });
    await server.connect(transport);
    await transport.handleRequest(req, res);
  }

  return http.createServer((req, res) => {
    handle(req, res).catch(() => {
      if (res.headersSent) res.destroy();
      else refuse(res, 500, "Unexpected error in the Little Voice MCP server");
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const server = createHttpServer();
  server.listen(Number(process.env.PORT || 8090), process.env.HOST || "127.0.0.1", () => console.log(`Little Voice MCP server on port ${server.address().port}`));
  // Finish the calls in progress, then exit.
  for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => { server.close(() => process.exit(0)); server.closeIdleConnections(); });
}
