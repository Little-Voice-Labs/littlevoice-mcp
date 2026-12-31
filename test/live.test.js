// Real calls: LITTLEVOICE_LIVE_URL=http://127.0.0.1:8080 npm test  (skipped when unset)
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const url = process.env.LITTLEVOICE_LIVE_URL;
const server = fileURLToPath(new URL("../src/server.js", import.meta.url));

test("every tool works over stdio against a real API", { skip: !url && "set LITTLEVOICE_LIVE_URL" }, async () => {
  const env = { PATH: process.env.PATH, LITTLEVOICE_BASE_URL: url, LITTLEVOICE_API_KEY: process.env.LITTLEVOICE_API_KEY ?? "" };
  const client = new Client({ name: "live", version: "1" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [server], cwd: path.parse(server).root, env }));
  const run = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 180_000 });
    assert.ok(!r.isError, `${name}: ${r.content[0].text}`);
    return JSON.parse(r.content[0].text);
  };
  try {
    assert.equal((await client.listTools()).tools.length, 9);
    const clips = Object.fromEntries((await run("list_samples")).map((s) => [s.audio_path, s]));
    assert.match((await run("expected_sounds", { text: "ship" })).expected_ipa, /ʃɪp/);
    const wrong = await run("score_words", { audio_path: "sample:ship-error", text: "ship", scores: true });
    assert.equal(wrong.words[0].correct, false);
    assert.equal(wrong.words[0].sounded_like["ʃ"], "s");
    const right = await run("score_words", { audio_path: "sample:word", text: clips["sample:word"].text });
    assert.ok(right.words.every((w) => w.correct));
    assert.ok((await run("hear_sounds", { audio_path: "sample:word" })).heard_ipa);
    const read = await run("assess_reading", { audio_path: "sample:reading", passage: clips["sample:reading"].passage });
    assert.ok(read.words.some((w) => w.result === "substitution" && w.said === "hat"));
    assert.match((await run("transcribe", { audio_path: "sample:reading" })).text, /cat/i);
    if (env.LITTLEVOICE_API_KEY) assert.equal(typeof (await run("check_usage")).minutes_remaining, "number");
    const { prompt, key_terms } = clips["sample:explanation"];
    const ex = await run("analyze_explanation", { audio_path: "sample:explanation", prompt, key_terms });
    assert.ok(ex.key_terms.some((k) => k.said));
  } finally { await client.close(); }
});
