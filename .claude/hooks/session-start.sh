#!/bin/bash
# Installs gstack (https://github.com/garrytan/gstack) in Claude Code cloud
# sessions, whose containers start fresh. On your own computer, install gstack
# once by hand instead (see CLAUDE.md); this script does nothing there.
set -euo pipefail

if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

GSTACK_DIR="$HOME/.claude/skills/gstack"

# Already installed in this container: nothing to do.
if [ -x "$GSTACK_DIR/bin/gstack-config" ] && [ -e "$HOME/.claude/skills/review" ]; then
  exit 0
fi

# Never block a session start on gstack: on any failure, warn and carry on.
{
  if [ ! -d "$GSTACK_DIR/.git" ]; then
    rm -rf "$GSTACK_DIR"
    git clone --quiet --single-branch --depth 1 https://github.com/garrytan/gstack.git "$GSTACK_DIR"
  fi
  # --no-browser: cloud sessions can't download gstack's Chromium build.
  (cd "$GSTACK_DIR" && GSTACK_SKIP_FONTS=1 ./setup --yes --quiet --no-browser --no-plan-tune-hooks </dev/null)
  "$GSTACK_DIR/bin/gstack-config" set telemetry off >/dev/null 2>&1 || true
} >&2 || echo "gstack install failed; continuing without it" >&2
