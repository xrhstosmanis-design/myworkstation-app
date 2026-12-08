#!/bin/sh
# Scheduled every five minutes. Full backup retains the original eight UTC slots.
set -eu
here="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
# Allow a scheduled run to start late within its own five-minute slot.
case "$(date -u +%H:%M)" in
  00:0[0-4]|03:0[0-4]|06:0[0-4]|09:0[0-4]|12:0[0-4]|15:0[0-4]|18:0[0-4]|21:0[0-4]) "$here/run-backup.sh" ;;
esac
python3 "$here/lifecycle/worker.py"
if [ "${ASSISTANT_HISTORY_CLEANUP_ENABLED:-}" = "true" ]; then
  exec python3 "$here/history/cleanup.py"
fi
