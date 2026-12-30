# Recording in the browser

The page needs HTTPS (or localhost). Browser recordings can be scored as they are. The page posts to your own server, which holds the key.

## Page

```js
export async function startRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  // Safari records MP4; Chrome and Firefox record WebM.
  const type = ["audio/webm", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(stream, type ? { mimeType: type } : {});
  const parts = [];
  recorder.ondataavailable = (e) => parts.push(e.data);
  recorder.start();
  return () => new Promise((resolve) => {
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop()); // turns the microphone light off
      resolve(new Blob(parts, { type: recorder.mimeType }));
    };
    recorder.stop();
  });
}

export async function scoreRecording(blob, text) {
  const form = new FormData();
  form.append("audio", blob, blob.type.includes("mp4") ? "recording.m4a" : "recording.webm");
  form.append("text", text);
  const res = await fetch("/api/score", { method: "POST", body: form });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error);
  return body;
}
```

## Server route

A standard Request/Response handler (Next.js app/api/score/route.ts, Hono, Bun and others). Add your sign-in check and rate limit first.

```js
import { APIError, LittleVoice } from "@littlevoice/sdk";

const lv = new LittleVoice(); // key from LITTLEVOICE_API_KEY

export async function POST(request) {
  const form = await request.formData();
  const audio = form.get("audio");
  const text = form.get("text");
  if (!(audio instanceof Blob) || typeof text !== "string" || !text.trim()) {
    return Response.json({ error: "Send audio and text" }, { status: 400 });
  }
  try {
    return Response.json(await lv.score(audio, text, { scores: true }));
  } catch (err) {
    if (err instanceof APIError && err.code === "no_speech") {
      return Response.json({ error: "We couldn't hear anything. Please try again." }, { status: 422 });
    }
    console.error(err);
    return Response.json({ error: "Scoring isn't available right now" }, { status: 502 });
  }
}
```

Stop recording automatically at 60 seconds (2 minutes for read and explain). Ask for the microphone only after a click, and show clearly when it is on.
