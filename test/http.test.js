import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createHttpServer } from "../src/http.js";

let api, mcp, url, dir, seen, checkStatus;
const listen = (s) => new Promise((r) => s.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${s.address().port}`)));
before(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "lvmcp-"));
  api = http.createServer((req, res) => {
    req.resume().on("end", () => {
      const key = req.headers.authorization;
      seen.push({ url: req.url, key });
      const status = /revoked/.test(key) ? 401 : req.url === "/v1/g2p?text=a" ? checkStatus : 200;
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ key }));
    });
  });
  mcp = createHttpServer({ LITTLEVOICE_BASE_URL: await listen(api) });
  url = await listen(mcp);
});
after(async () => { for (const s of [mcp, api]) { s.close(); s.closeAllConnections(); } await rm(dir, { recursive: true }); });
beforeEach(() => { seen = []; checkStatus = 200; });

async function open(key) {
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", url), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
  return client;
}
const post = (headers = {}, body = "{}") => fetch(`${url}/mcp`, { method: "POST", body, headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers } });

test("serves the tools, guides and samples to a client with a key", async () => {
  const c = await open("lv_live_a");
  assert.match(c.getInstructions(), /hosted server/);
  assert.equal((await c.listTools()).tools.length, 9);
  assert.match((await c.callTool({ name: "get_guide", arguments: { topic: "overview" } })).content[0].text, /Building on Little Voice/);
  const r = await c.callTool({ name: "score_words", arguments: { audio_path: "sample:ship-error", text: "ship" } });
  assert.ok(!r.isError);
  assert.equal(seen.at(-1).url, "/v1/score");
  assert.equal(seen.filter((s) => s.url === "/v1/g2p?text=a").length, 1); // the key is checked once, not per request
  const p = await c.getPrompt({ name: "build", arguments: { idea: "a rhyming game" } });
  assert.match(p.messages[0].content.text, /a rhyming game[^]*get_guide/);
  await c.close();
});

test("each caller's own key is used, also at the same time", async () => {
  const keys = Array.from({ length: 8 }, (_, i) => `lv_test_${i}`);
  await Promise.all(keys.map(async (key) => {
    const c = await open(key);
    const r = await c.callTool({ name: "expected_sounds", arguments: { text: "ship" } });
    assert.equal(JSON.parse(r.content[0].text).key, `Bearer ${key}`);
    await c.close();
  }));
});

test("never reads a file on the server", async () => {
  const file = path.join(dir, "real.wav");
  await writeFile(file, "audio");
  const c = await open("lv_live_a");
  seen = [];
  for (const name of ["score_words", "assess_reading", "analyze_explanation", "hear_sounds", "transcribe"]) {
    const r = await c.callTool({ name, arguments: { audio_path: file, text: "ship", passage: "ship" } });
    assert.equal(r.isError, true, name);
    assert.match(r.content[0].text, /-e 'LITTLEVOICE_API_KEY=\$\{LITTLEVOICE_API_KEY\}' -- npx -y github:/, name); // says how to use real recordings
  }
  assert.equal(seen.length, 0);
  await c.close();
});

test("refuses a missing, malformed or revoked key", async () => {
  for (const headers of [{}, { authorization: "Bearer nope" }, { authorization: "Bearer lv_live_revoked" }]) {
    const r = await post(headers);
    assert.equal(r.status, 401);
    assert.equal(r.headers.get("www-authenticate"), "Bearer");
  }
});

test("still connects when the API can't check the key", async () => {
  checkStatus = 503;
  await (await open("lv_live_unchecked")).close();
});

test("limits the body, methods and paths", async () => {
  assert.equal((await post({ authorization: "Bearer lv_live_a" }, "x".repeat(300_000))).status, 413);
  assert.equal((await fetch(`${url}/mcp`)).status, 405);
  assert.equal((await fetch(`${url}/other`)).status, 404);
  assert.equal((await fetch(`${url}/healthz`)).status, 200);
});
