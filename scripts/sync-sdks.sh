#!/usr/bin/env bash
# Refreshes what this server takes from the SDK repos: the built TypeScript SDK (vendor/) and each
# SDK's README and the TypeScript result types (guides/). Needs access to the repos.
#   scripts/sync-sdks.sh <folder holding clones named typescript, python, java, dotnet>
set -euo pipefail
from="$(cd "${1:?usage: scripts/sync-sdks.sh <folder of SDK clones>}" && pwd)"
cd "$(dirname "$0")/.."
(cd "$from/typescript" && npm ci --silent && npm pack --silent --pack-destination "$OLDPWD/vendor" >/dev/null)
mv vendor/littlevoice-sdk-*.tgz vendor/littlevoice-sdk.tgz
for l in typescript python java dotnet; do cp "$from/$l/README.md" "guides/$l.md"; done
cp "$from/typescript/src/types.ts" guides/result_types.ts
for l in typescript python java dotnet; do echo "$l $(git -C "$from/$l" rev-parse --short HEAD)"; done > guides/VERSIONS
cat guides/VERSIONS
npm install --silent ./vendor/littlevoice-sdk.tgz
