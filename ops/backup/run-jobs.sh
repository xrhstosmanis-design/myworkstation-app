#!/bin/sh
# Scheduled every five minutes. Full backup runs once per day at 01:00 UTC
# (03:00 Athens in winter, 04:00 in summer), outside store traffic, after the
# 12/12/2026 POS-login lock incident. Recovery polling stays every five minutes.
set -eu
here="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
# Allow a scheduled run to start late within its own five-minute slot.
case "$(date -u +%H:%M)" in
  01:0[0-4]) "$here/run-backup.sh" ;;
esac
python3 "$here/lifecycle/worker.py"
if [ "${ASSISTANT_HISTORY_CLEANUP_ENABLED:-}" = "true" ]; then
  exec python3 "$here/history/cleanup.py"
fi
