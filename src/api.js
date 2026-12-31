// Connects to Little Voice through its TypeScript SDK, and decides which files may be uploaded.
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { LittleVoice, samples } from "@littlevoice/sdk";

const MAX_BYTES = 25 * 1024 * 1024; // the API's own upload limit
const EXTENSIONS = [".wav", ".flac", ".mp3", ".m4a", ".ogg", ".webm"];

export class ToolError extends Error {}

export const SAMPLES = {
  "sample:word": { about: "two words, both said correctly", text: samples.word.text, bytes: () => samples.word.audio, ext: ".ogg" },
  "sample:ship-error": { about: 'says "sip" for "ship": one wrong sound', text: "ship", bytes: () => readFile(new URL("../samples/ship.wav", import.meta.url)), ext: ".wav" },
  "sample:reading": { about: "a passage with one mistake", passage: samples.reading.passage, bytes: () => samples.reading.audio, ext: ".ogg" },
  "sample:explanation": { about: "a child-style maths explanation", prompt: samples.explanation.prompt, key_terms: samples.explanation.key_terms, bytes: () => samples.explanation.audio, ext: ".ogg" },
};

export function connect(env = process.env) {
  const baseUrl = env.LITTLEVOICE_BASE_URL || "https://api.littlevoicelabs.com";
  const { protocol, hostname } = new URL(baseUrl);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
  // The key and children's recordings must never travel unencrypted.
  if (protocol !== "https:" && !(protocol === "http:" && local)) {
    throw new Error("LITTLEVOICE_BASE_URL must use https (http is allowed for localhost only)");
  }
  const lv = new LittleVoice({ apiKey: env.LITTLEVOICE_API_KEY ?? "", baseUrl });
  return { lv, ready: local || !!lv.apiKey };
}

/** A local file or built-in clip, under a neutral name: file names can contain a child's name. */
export async function loadAudio(input, { samplesOnly = false } = {}) {
  const sample = SAMPLES[input];
  if (sample) return { audio: await sample.bytes(), filename: `recording${sample.ext}` };
  if (samplesOnly || input.startsWith("sample:")) throw new ToolError(`Unknown sample. Available: ${Object.keys(SAMPLES).join(", ")}`);
  if (!path.isAbsolute(input)) throw new ToolError("audio_path must be an absolute path, or a sample such as sample:word");
  let real, info;
  try {
    real = await realpath(input); // check the file a link points at, not the link's name
    info = await stat(real);
  } catch {
    throw new ToolError(`Can't read ${input}`);
  }
  const ext = path.extname(real).toLowerCase();
  if (!info.isFile() || !EXTENSIONS.includes(ext)) throw new ToolError(`Not a supported audio file. Use one of: ${EXTENSIONS.join(" ")}`);
  if (info.size > MAX_BYTES) throw new ToolError("The recording is over 25 MB");
  return { audio: await readFile(real), filename: `recording${ext}` };
}
