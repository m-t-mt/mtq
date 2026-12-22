#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if command -v python3 >/dev/null 2>&1; then
  exec python3 "$SCRIPT_DIR/cmdq.py" "$@"
elif command -v node >/dev/null 2>&1; then
  exec node "$SCRIPT_DIR/cli.mjs" "$@"
else
  echo "错误：未检测到 python3 或 node，请至少安装其一。" >&2
  exit 1
fi
