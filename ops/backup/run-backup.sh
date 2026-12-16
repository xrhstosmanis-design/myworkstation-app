#!/bin/sh
set -eu

required="DATABASE_URL AWS_REGION S3_BUCKET_NAME S3_ENDPOINT_URL BACKUP_MONITOR_URL BACKUP_MONITOR_SECRET"
for name in $required; do
  eval "value=\${$name:-}"
  if [ -z "$value" ]; then
    echo "Missing required backup configuration: $name" >&2
    exit 2
  fi
done

umask 077
# The POSIX shell may not implement RANDOM (or may inherit a constant).
# Generate a distinct nonce even for separate starts in the same UTC second.
# One validated instant determines the monitor start, ID and object partition.
started_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
identity="$(python3 - "$started_at" <<'PY_IDENTITY'
from datetime import datetime
import secrets
import sys
try:
    stamp = datetime.strptime(sys.argv[1], "%Y-%m-%dT%H:%M:%SZ")
    if stamp.strftime("%Y-%m-%dT%H:%M:%SZ") != sys.argv[1]:
        raise ValueError()
except ValueError:
    raise SystemExit("Invalid backup start timestamp") from None
print(stamp.strftime("%Y%m%dT%H%M%SZ") + "-" + secrets.token_hex(16),
      stamp.strftime("%Y/%m/%d"))
PY_IDENTITY
)"
run_id="${identity%% *}"
object_partition="${identity#* }"
object_key="myworkstation/$object_partition/backup-${run_id}.dump"
notified_success=0
failure_stage="BACKUP_JOB_FAILED"

aws_s3api() {
  aws s3api "$@" --region "$AWS_REGION" --endpoint-url "$S3_ENDPOINT_URL"
}

notify() {
  status="$1"; checksum="${2:-}"; size="${3:-0}"; error_code="${4:-}"
  completed_at=""
  if [ "$status" != "STARTED" ]; then completed_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"; fi
  body="{\"runId\":\"$run_id\",\"status\":\"$status\",\"startedAt\":\"$started_at\",\"completedAt\":\"$completed_at\",\"checksum\":\"$checksum\",\"sizeBytes\":$size,\"objectKey\":\"$object_key\",\"appRevision\":\"${RENDER_GIT_COMMIT:-UNKNOWN}\",\"dryRunStatus\":\"$([ "$status" = "SUCCEEDED" ] && printf PASSED || printf NOT_RUN)\",\"errorCode\":\"$error_code\"}"
  # Keep one event/runId/completion time, but sign each delivery attempt afresh.
  # The receiver upserts by runId, so a lost response can be retried safely.
  notify_attempt=1
  while [ "$notify_attempt" -le 5 ]; do
    timestamp="$(date +%s)"
    signature="$(printf '%s.%s' "$timestamp" "$body" | openssl dgst -sha256 -hmac "$BACKUP_MONITOR_SECRET" -hex | awk '{print $2}')"
    curl_code=0
    http_code="$(curl --fail --silent --show-error --connect-timeout 5 --max-time 20 --output /dev/null --write-out '%{http_code}' -H "Content-Type: application/json" -H "X-Backup-Timestamp: $timestamp" -H "X-Backup-Signature: $signature" --data "$body" "$BACKUP_MONITOR_URL" 2>/dev/null)" || curl_code=$?
    if [ "$curl_code" -eq 0 ]; then
      case "$http_code" in 2??) return 0 ;; esac
    fi
    retryable=0
    case "$http_code" in 408|429|5??) retryable=1 ;; esac
    # Retry connection/transport failures, not TLS or configuration errors.
    case "$curl_code" in 5|6|7|18|28|52|55|56) retryable=1 ;; esac
    if [ "$retryable" -eq 0 ] || [ "$notify_attempt" -eq 5 ]; then
      echo "Backup monitor delivery failed: status=$status http=$http_code curl=$curl_code attempts=$notify_attempt" >&2
      return 1
    fi
    echo "Backup monitor delivery retry: status=$status http=$http_code curl=$curl_code attempt=$notify_attempt" >&2
    sleep $((notify_attempt*2))
    notify_attempt=$((notify_attempt+1))
  done
}

on_exit() {
  code=$?
  trap - EXIT
  # The exit callback may itself be delivering a signed failure. Do not
  # reenter it on a second interrupt while that bounded delivery is running.
  trap '' INT TERM
  if [ "$code" -ne 0 ] && [ "$notified_success" -eq 0 ]; then notify FAILED "" 0 "$failure_stage" || true; fi
  exit "$code"
}
trap on_exit EXIT
# A signal trap can execute after a foreground command returned zero.
# Preserve cancellation as failure independently of that command's status.
trap 'exit 130' INT
trap 'exit 143' TERM

failure_stage="MONITOR_START_NOTIFY_FAILED"
notify STARTED

# The bucket must already exist, remain private, use versioning and have default
# encryption. The job never creates or weakens storage security.
failure_stage="BUCKET_ACCESS_FAILED"
aws_s3api head-bucket --bucket "$S3_BUCKET_NAME" >/dev/null
versioning="$(aws_s3api get-bucket-versioning --bucket "$S3_BUCKET_NAME" --query Status --output text)"
[ "$versioning" = "Enabled" ] || { echo "S3 bucket versioning is not enabled" >&2; exit 3; }
aws_s3api get-bucket-encryption --bucket "$S3_BUCKET_NAME" >/dev/null

failure_stage="UPLOAD_FAILED"
here="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
transfer_exit=0
evidence="$(python3 "$here/backup-transfer.py" "$object_key" "$run_id")" || transfer_exit=$?
case "$transfer_exit" in
  0) ;;
  9) failure_stage="PG_DUMP_FAILED"; exit "$transfer_exit" ;;
  11) failure_stage="ARCHIVE_DRY_RUN_FAILED"; exit "$transfer_exit" ;;
  13) failure_stage="DUMP_YIELDED_TO_LOCK"; exit "$transfer_exit" ;;
  14) failure_stage="LOCK_GUARD_UNAVAILABLE"; exit "$transfer_exit" ;;
  15) failure_stage="BUCKET_ACCESS_FAILED"; exit "$transfer_exit" ;;
  12) failure_stage="HEAD_VERIFY_FAILED"; exit "$transfer_exit" ;;
  *) exit "$transfer_exit" ;;
esac
checksum="${evidence%% *}"
size_bytes="${evidence#* }"

failure_stage="MONITOR_SUCCESS_NOTIFY_FAILED"
notify SUCCEEDED "$checksum" "$size_bytes"
notified_success=1
echo "Backup completed: run=$run_id bytes=$size_bytes sha256=$checksum"
