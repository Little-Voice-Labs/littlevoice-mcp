#!/usr/bin/env node
import { pathToFileURL } from "node:url";
import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { APIError, LittleVoiceError } from "#littlevoice-sdk";
import { connect, loadAudio, SAMPLES, ToolError } from "./api.js";

const INSTRUCTIONS = `Little Voice is a speech API for children's voices. Use this server to build apps on it and to try it on real recordings.
Before writing code, call get_guide (topic overview, then the SDK for the app's language). Write apps with the Little Voice SDKs.
Test with the built-in sample clips (list_samples) before asking anyone to record a child.
Calls send the recording to the API and use the account's minutes. Scores support a teacher's judgment; never present them as a diagnosis.`;

// What to do about the hosted server's one limit. Shown up front and when someone names their own file.
const GO_LOCAL = `The hosted server can't read files on your computer, so it takes the built-in sample clips only. To use your own recordings, run the server on your computer instead (needs Node 20 or later). In Claude Code, with LITTLEVOICE_API_KEY set in your terminal:
claude mcp remove littlevoice --scope user
claude mcp add littlevoice --scope user -e 'LITTLEVOICE_API_KEY=\${LITTLEVOICE_API_KEY}' -- npx -y github:Little-Voice-Labs/littlevoice-mcp
Then start a new session.`;

// Topic -> file in guides/. The language guides are the SDKs' own READMEs (scripts/sync-sdks.sh).
export const TOPICS = {
  overview: "overview.md", typescript: "typescript.md", python: "python.md", java: "java.md", dotnet: "dotnet.md",
  browser_recording: "browser_recording.md", result_types: "result_types.ts",
};

const text = (value) => ({ content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }] });

function explain(e) {
  if (e instanceof APIError) return `HTTP ${e.status} ${e.code ?? "error"}: ${e.message}${e.retryAfter ? ` (retry after ${e.retryAfter} s)` : ""}`;
  if (e instanceof ToolError || e instanceof LittleVoiceError || e instanceof TypeError) return e.message;
  return "Unexpected error in the Little Voice MCP server";
}
const guard = (fn) => async (args) => {
  try {
    return text(await fn(args));
  } catch (e) {
    return { ...text(explain(e)), isError: true };
  }
};

/** hosted: run for other people over HTTP, so audio_path must never reach this computer's own files. */
export function createServer({ lv, ready } = connect(), { hosted = false } = {}) {
  const server = new McpServer({ name: "littlevoice", version: "0.1.0" }, { instructions: hosted ? `${INSTRUCTIONS}\n${GO_LOCAL}` : INSTRUCTIONS });
  const audio_path = hosted ? z.enum(Object.keys(SAMPLES), { error: GO_LOCAL }).describe("A built-in clip (see list_samples)") : z.string().describe("Absolute path to a WAV, FLAC, MP3, M4A, OGG or WebM file on this computer, or a built-in clip such as sample:word");
  const load = (input) => loadAudio(input, { samplesOnly: hosted });
  const offline = { readOnlyHint: true, openWorldHint: false };
  // Not read-only: a call uploads a recording and uses the account's minutes.
  const upload = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true };

  const online = (fn) => guard((args) => {
    if (!ready) throw new ToolError("No API key. Get one at https://littlevoicelabs.com/signup, then set LITTLEVOICE_API_KEY in this MCP server's environment (not in the chat).");
    return fn(args);
  });
  const withAudio = (method) => online(async ({ audio_path, ...options }) => lv[method]({ ...options, ...(await load(audio_path)) }));

  server.registerTool("get_guide", {
    title: "Get a build guide",
    description: "How to build on Little Voice. Start with overview, then the SDK for the app's language (typescript, python, java, dotnet). Also browser_recording and result_types.",
    inputSchema: { topic: z.enum(Object.keys(TOPICS)) },
    annotations: offline,
  }, guard(({ topic }) => readFile(new URL(`../guides/${TOPICS[topic]}`, import.meta.url), "utf8")));

  server.registerTool("list_samples", {
    title: "List sample clips",
    description: "Built-in synthetic-voice clips for testing without recording a child.",
    inputSchema: {},
    annotations: offline,
  }, guard(() => Object.entries(SAMPLES).map(([audio_path, { bytes, ext, ...rest }]) => ({ audio_path, ...rest }))));

  server.registerTool("score_words", {
    title: "Score known words",
    description: "Score how a child said known words (up to 60 s): right and wrong sounds in each word. Send text, or expected_ipa for made-up words.",
    inputSchema: {
      audio_path,
      text: z.string().optional().describe("The words the child was meant to say"),
      expected_ipa: z.string().optional().describe("Expected sounds in IPA; overrides text"),
      scores: z.boolean().optional().describe("Add a 0-100 score for each word and sound"),
      pass_score: z.number().gt(0).max(100).optional().describe("Score a word needs to count as correct; turns scores on"),
      allowed_errors: z.number().int().min(0).optional().describe("Without scores: sound errors allowed in each word"),
      include_alignment: z.boolean().default(false).describe("Include the long sound-by-sound alignment"),
    },
    annotations: upload,
  }, online(async ({ audio_path, include_alignment, ...options }) => {
    const { alignment, ...rest } = await lv.score({ ...options, ...(await load(audio_path)) });
    return include_alignment ? { ...rest, alignment } : { ...rest, _mcp_note: "The API also returns alignment; set include_alignment to see it." };
  }));

  server.registerTool("assess_reading", {
    title: "Assess a passage reading",
    description: "Compare a child's reading (up to 2 min) with the passage: per-word results, accuracy and words correct per minute. The first call can take a minute or more.",
    inputSchema: { audio_path, passage: z.string().min(1), misread_threshold: z.number().min(0).max(100).optional() },
    annotations: upload,
  }, withAudio("read"));

  server.registerTool("analyze_explanation", {
    title: "Analyze a spoken explanation",
    description: "A child explaining their thinking (up to 2 min): exact words with timings, pauses, fillers, self-corrections and key terms.",
    inputSchema: {
      audio_path,
      prompt: z.string().max(2000).optional().describe("The question the child was asked"),
      key_terms: z.array(z.string()).max(50).optional(),
      pause_threshold_ms: z.number().int().min(200).max(5000).optional(),
      count_like_as_filler: z.boolean().optional(),
    },
    annotations: upload,
  }, withAudio("explain"));

  server.registerTool("hear_sounds", {
    title: "Hear sounds",
    description: "The sounds heard in a recording (up to 60 s), in IPA, with timings. No target words needed.",
    inputSchema: { audio_path },
    annotations: upload,
  }, withAudio("phonemes"));

  server.registerTool("transcribe", {
    title: "Transcribe",
    description: "The words heard in a recording (up to 60 s).",
    inputSchema: { audio_path },
    annotations: upload,
  }, withAudio("transcribe"));

  server.registerTool("expected_sounds", {
    title: "Expected sounds",
    description: "The sounds (IPA) Little Voice will expect for some text. Uses no recording.",
    inputSchema: { text: z.string().min(1) },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, online(({ text }) => lv.g2p(text)));

  server.registerTool("check_usage", {
    title: "Check minutes left",
    description: "The account's minutes used and remaining, plan and request limits. Uses no minutes.",
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, online(() => lv.usage()));

  // Claude Code lists this as a slash command: /mcp__littlevoice__build
  server.registerPrompt("build", {
    title: "Build with Little Voice",
    description: "Build an app on the Little Voice speech API",
    argsSchema: { idea: z.string().optional().describe("What to build") },
  }, ({ idea }) => ({ messages: [{ role: "user", content: { type: "text", text:
    `${idea ? `Build this with Little Voice: ${idea}` : "Help me build an app with Little Voice. Ask me what it should do."}\n\nUse the littlevoice MCP tools: read get_guide (overview, then the SDK for this project's language) before writing code, and test with the clips from list_samples.` } }] }));

  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  await createServer().connect(new StdioServerTransport());
}
