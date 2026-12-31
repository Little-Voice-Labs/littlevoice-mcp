---
name: littlevoice
description: Build an app on the Little Voice speech API for children's voices, or try the API on a recording. Use when the user mentions Little Voice, or wants an app that listens to children read, say words or explain their thinking.
argument-hint: [what to build or try]
---

Request: $ARGUMENTS

If the request is empty, ask what the user wants to build or try.

Use the `littlevoice` MCP server's tools; load them first if they are deferred. If they aren't available, say so and point to the setup steps at https://github.com/Little-Voice-Labs/littlevoice-mcp.

- **Building an app:** call `get_guide` with `overview`, then with the SDK for the project's language, before writing code. Follow the overview's rules.
- **Trying the API:** pick the tool that fits the request.
- Test with the clips from `list_samples` before asking anyone to record a child.
- Scores support a teacher's judgment. Never present them as a diagnosis.
