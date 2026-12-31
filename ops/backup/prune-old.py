"""Delete old nightly archives so the storage limit is never reached again.

31/12/2026: 552 archives (441 GB) had been kept since 30/09 and none was ever
removed. The daily storage limit was reached and two nightly backups failed.

Kept: every archive of the last KEEP_DAYS days and the newest one of each older
month. Only objects written by run-backup.sh are considered; anything else in
the bucket is left alone. Nothing is deleted when the newest archive is old or
too few would remain, because then backups themselves need attention.
"""
import datetime
import json
import os
import re
import subprocess
import sys

KEEP_DAYS = 14
MIN_KEPT = 7
MAX_NEWEST_AGE_DAYS = 3
BATCH = 100
PREFIX = "myworkstation/"
KEY = re.compile(r"myworkstation/(\d{4})/(\d{2})/(\d{2})/backup-(\d{8})T(\d{6})Z-\d+\.dump")
UTC = datetime.timezone.utc


def s3api(*args):
    result = subprocess.run(
        ["aws", "s3api", *args, "--bucket", os.environ["S3_BUCKET_NAME"], "--region", os.environ["AWS_REGION"],
         "--endpoint-url", os.environ["S3_ENDPOINT_URL"], "--output", "json"],
        capture_output=True, text=True, timeout=240)
    if result.returncode != 0:
        # The provider's text names the reason (limit, permission); it holds no secret.
        raise RuntimeError(result.stderr.strip()[-300:] or "storage call failed")
    return json.loads(result.stdout or "{}")


def taken_at(key):
    match = KEY.fullmatch(key)
    if not match or "".join(match.group(1, 2, 3)) != match.group(4):
        return None
    try:
        return datetime.datetime.strptime(match.group(4) + match.group(5), "%Y%m%d%H%M%S").replace(tzinfo=UTC)
    except ValueError:
        return None


def plan(versions, now):
    """Return (versions to delete, kept count, reason for not deleting)."""
    archives = {}
    for version in versions:
        at = taken_at(version.get("Key", ""))
        if at is not None and version.get("VersionId") and int(version.get("Size") or 0) > 0:
            archives.setdefault(version["Key"], (at, []))[1].append(version)
    if not archives:
        return [], 0, "NO_ARCHIVES"
    ordered = sorted(archives.items(), key=lambda item: item[1][0], reverse=True)
    if now - ordered[0][1][0] > datetime.timedelta(days=MAX_NEWEST_AGE_DAYS):
        return [], len(ordered), "NEWEST_ARCHIVE_TOO_OLD"
    since, months, kept, old = now - datetime.timedelta(days=KEEP_DAYS), set(), 0, []
    for _key, (at, items) in ordered:
        first_of_month = (at.year, at.month) not in months
        months.add((at.year, at.month))
        if at >= since or first_of_month:
            kept += 1
        else:
            old.extend(items)
    if kept < MIN_KEPT:
        return [], kept, "TOO_FEW_WOULD_REMAIN"
    return old, kept, None


def main():
    now = datetime.datetime.now(UTC)
    old, kept, reason = plan(s3api("list-object-versions", "--prefix", PREFIX).get("Versions") or [], now)
    report = {"event": "BACKUP_RETENTION", "kept": kept, "old": len(old),
              "oldGb": round(sum(int(item["Size"]) for item in old) / 1e9, 1)}
    if reason:
        print(json.dumps({**report, "state": "SKIPPED", "reason": reason}))
        return 0
    deleted = 0
    for start in range(0, len(old), BATCH):
        batch = [{"Key": item["Key"], "VersionId": item["VersionId"]} for item in old[start:start + BATCH]]
        answer = s3api("delete-objects", "--delete", json.dumps({"Objects": batch, "Quiet": False}))
        deleted += len(answer.get("Deleted") or [])
        errors = answer.get("Errors") or []
        if errors:
            print(json.dumps({**report, "state": "INCOMPLETE", "deleted": deleted, "code": str(errors[0].get("Code"))[:80]}))
            return 1
    print(json.dumps({**report, "state": "COMPLETED", "deleted": deleted}))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, RuntimeError, ValueError, KeyError, subprocess.SubprocessError) as error:
        print(json.dumps({"event": "BACKUP_RETENTION", "state": "FAILED", "reason": str(error)[:300]}))
        sys.exit(1)
