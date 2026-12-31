# Little Voice MCP server

Lets Claude build apps on the Little Voice speech API, and try the API on real recordings.

- **get_guide**: how to build an app, with the TypeScript, Python, Java and .NET SDKs
- **list_samples**: built-in clips, so nobody has to record a child to test
- **score_words**, **assess_reading**, **analyze_explanation**, **hear_sounds**, **transcribe**, **expected_sounds**: call the API
- **check_usage**: minutes used and remaining

## Hosted server

Nothing to install:

```bash
export LITTLEVOICE_API_KEY=lv_live_...
claude mcp add littlevoice --scope user --transport http https://mcp.littlevoicelabs.com/mcp --header 'Authorization: Bearer ${LITTLEVOICE_API_KEY}'
```

It has every tool, but the audio tools accept only the built-in sample clips. To use your own recordings, run the server on your computer instead.

## Run it on your computer

Needs Node 20 or later.

```bash
git clone https://github.com/Little-Voice-Labs/littlevoice-mcp
cd littlevoice-mcp && npm ci
```

Then add it to Claude Code (single quotes: Claude reads the key from your environment, so it isn't saved in the config):

```bash
export LITTLEVOICE_API_KEY=lv_live_...
claude mcp add littlevoice --scope user -e 'LITTLEVOICE_API_KEY=${LITTLEVOICE_API_KEY}' -- node "$PWD/src/server.js"
```

For a local Little Voice server, no key is needed: use `-e LITTLEVOICE_BASE_URL=http://127.0.0.1:8080` instead.

If a tool answers "No API key", start Claude from a terminal where `LITTLEVOICE_API_KEY` is set.

Then ask, for example: "Build a web app where a child reads a word aloud and sees which sounds were right."

Claude finds the tools by itself. To start with `/littlevoice` in Claude Code, add the skill:

```bash
mkdir -p ~/.claude/skills/littlevoice
curl -fsSL https://raw.githubusercontent.com/Little-Voice-Labs/littlevoice-mcp/main/skills/littlevoice/SKILL.md -o ~/.claude/skills/littlevoice/SKILL.md
```

Without the skill, `/mcp__littlevoice__build` does the same for building an app.

## Privacy

The hosted server passes your API key to the Little Voice API and stores neither keys nor requests. It can't receive recordings.

On your computer, the API tools upload the recording you name to Little Voice and use your account's minutes. Only audio files are sent, always under a neutral file name.

## Development

```bash
npm test                                                # offline
LITTLEVOICE_LIVE_URL=http://127.0.0.1:8080 npm test     # also real calls
npm run start:http                                      # the hosted server, on http://127.0.0.1:8090/mcp
scripts/sync-sdks.sh <folder of SDK clones>             # update the bundled SDK and guides
```

The TypeScript SDK is bundled in `vendor/`, so installing this server doesn't build it from GitHub.

## License

MIT. See [LICENSE](LICENSE).
