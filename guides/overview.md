# Building on Little Voice

Use the SDK for the app's server language: get_guide with topic typescript, python, java or dotnet gives install steps, every method, errors and retries. The SDKs read the key from LITTLEVOICE_API_KEY.

Pick a method (TypeScript names; the others match):
- score: the child says known words; get right and wrong sounds (phonics, speech practice)
- read: the child reads a passage; get per-word results, accuracy and words correct per minute
- explain: the child explains their thinking; get words, pauses, fillers and key terms
- phonemes: the sounds heard, with no target
- transcribe: the words heard, with no target
- g2p: the sounds Little Voice will expect for some text
- usage: the account's minutes used and remaining, and its request limits

Rules for every app:
1. The API key and the SDK stay on the server. Never put the key in browser or mobile code, and never commit it. The browser sends audio to your server, and your server calls Little Voice. Sign users in and rate-limit that route: each call uses the account's minutes.
2. Show the response's `notes` text wherever scores appear. Scores support a teacher's judgment; they are not a diagnosis or a placement decision.
3. Never send names or student IDs in file names or fields. Get the consent your setting requires before recording a child, and don't store audio unless you need it.
4. Results can be wrong. Let an adult replay the recording and correct a result.
5. Call warmup when a user is about to record for read, explain or transcribe; the first call after a quiet spell can otherwise wait for a GPU to start.

The SDKs install from GitHub (github.com/Little-Voice-Labs), as each guide shows. They are not on npm, PyPI, Maven Central or NuGet, so don't install a similarly named package from there.

Other topics: browser_recording (microphone and server route), result_types (every response field, as TypeScript types).
