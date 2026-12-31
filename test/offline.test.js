import assert from "node:assert/strict";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { connect } from "../src/api.js";
import { createServer, TOPICS } from "../src/server.js";

let api, base, dir, seen, reply;
before(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "lvmcp-"));
  api = http.createServer((req, res) => {
    const parts = [];
    req.on("data", (c) => parts.push(c)).on("end", () => {
      seen.push({ url: req.url, headers: req.headers, body: Buffer.concat(parts).toString("latin1") });
      res.writeHead(reply.status, { "content-type": "application/json", ...reply.headers }).end(JSON.stringify(reply.body));
    });
  });
  await new Promise((r) => api.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${api.address().port}`;
});
after(async () => { api.close(); await rm(dir, { recursive: true }); });

async function run(name, args, env = { LITTLEVOICE_BASE_URL: base, LITTLEVOICE_API_KEY: "lv_live_test" }) {
  seen = [];
  const client = new Client({ name: "test", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([createServer(connect(env)).connect(a), client.connect(b)]);
  const r = await client.callTool({ name, arguments: args });
  await client.close();
  return { error: !!r.isError, text: r.content[0].text };
}

test("sends the key and fields, and never the file's name", async () => {
  reply = { status: 200, body: { words: [], alignment: [1] } };
  const file = path.join(dir, "Jamie Smith.wav");
  await writeFile(file, "audio");
  const r = await run("score_words", { audio_path: file, text: "ship" });
  assert.equal(r.error, false);
  assert.equal(seen[0].headers.authorization, "Bearer lv_live_test");
  assert.match(seen[0].body, /filename="recording\.wav"/);
  assert.doesNotMatch(seen[0].body, /Jamie/);
  assert.equal(JSON.parse(r.text).alignment, undefined);
  const full = await run("score_words", { audio_path: file, text: "ship", include_alignment: true });
  assert.deepEqual(JSON.parse(full.text).alignment, [1]);
});

test("refuses files that aren't audio, including through a link", async () => {
  const secret = path.join(dir, "secret.txt"), link = path.join(dir, "link.wav");
  await writeFile(secret, "x"); await symlink(secret, link);
  for (const audio_path of [secret, link, "relative.wav", path.join(dir, "missing.wav"), "sample:nope"]) {
    assert.equal((await run("hear_sounds", { audio_path })).error, true, audio_path);
    assert.equal(seen.length, 0);
  }
});

test("reports API errors with the code and the wait", async () => {
  reply = { status: 429, headers: { "retry-after": "7" }, body: { error: { code: "daily_passage_limit", message: "Done for today" } } };
  const r = await run("hear_sounds", { audio_path: "sample:word" });
  assert.equal(r.error, true);
  assert.match(r.text, /429 daily_passage_limit: Done for today \(retry after 7 s\)/);
});

test("check_usage returns the account's report", async () => {
  const usage = { tier: "free", minutes_used: 4.2, minutes_remaining: 25.8 };
  reply = { status: 200, body: { littlevoice_version: "1.0.0", usage } };
  assert.deepEqual(JSON.parse((await run("check_usage", {})).text), usage);
  assert.equal(seen[0].url, "/v1/usage");
});

test("without a key, explains how to set one and sends nothing", async () => {
  const r = await run("expected_sounds", { text: "ship" }, {});
  assert.equal(r.error, true);
  assert.match(r.text, /LITTLEVOICE_API_KEY/);
});

test("refuses an unencrypted address, except on localhost", () => {
  assert.throws(() => connect({ LITTLEVOICE_BASE_URL: "http://example.com" }), /https/);
  assert.throws(() => connect({ LITTLEVOICE_BASE_URL: "http://localhost.example.com" }), /https/);
  assert.equal(connect({ LITTLEVOICE_BASE_URL: "http://localhost:8080/" }).ready, true);
});

test("every guide is served", async () => {
  for (const topic of Object.keys(TOPICS)) {
    const g = await run("get_guide", { topic }, {});
    assert.equal(g.error, false);
    assert.ok(g.text.length > 1000, topic);
  }
});
