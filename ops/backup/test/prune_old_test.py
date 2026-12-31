"""Retention rules of prune-old.py. No bucket or network. Run: python3 ops/backup/test/prune_old_test.py"""
import contextlib
import datetime
import io
import json
import os
import pathlib
import runpy
import unittest

SOURCE = pathlib.Path(__file__).resolve().parents[1] / "prune-old.py"
UTC = datetime.timezone.utc
NOW = datetime.datetime(2026, 12, 31, 10, 30, tzinfo=UTC)


def archive(at, size=3, version="v1"):
    return {"Key": at.strftime("myworkstation/%Y/%m/%d/backup-%Y%m%dT%H%M%SZ-7.dump"), "VersionId": version, "Size": size}


class Retention(unittest.TestCase):
    def setUp(self):
        self.g = runpy.run_path(str(SOURCE))["main"].__globals__

    def nightly(self, days, newest=NOW):
        return [archive(newest - datetime.timedelta(days=day, hours=9)) for day in range(days)]

    def test_keeps_two_weeks_and_one_per_month(self):
        versions = self.nightly(93)
        old, kept, reason = self.g["plan"](versions, NOW)
        self.assertIsNone(reason)
        self.assertEqual(kept + len(old), len(versions))
        left = sorted({v["Key"] for v in versions} - {v["Key"] for v in old}, reverse=True)
        days = [key[14:24] for key in left]
        self.assertEqual(days[:14], [(NOW - datetime.timedelta(days=d)).strftime("%Y/%m/%d") for d in range(14)])
        self.assertEqual(days[14:], ["2026/11/30", "2026/10/31", "2026/09/30"])

    def test_never_touches_anything_else(self):
        other = [{"Key": key, "VersionId": "x", "Size": 5} for key in (
            "myworkstation/recovery/2026/10/01/backup-20261001T010000Z-1.dump", "myworkstation/2026/10/01/other.dump",
            "myworkstation/2026/10/01/backup-20261002T010000Z-1.dump", "x/myworkstation/2026/10/01/backup-20261001T010000Z-1.dump",
            "myworkstation/2026/10/01/backup-20261001T010000Z-1.dump.old")]
        old, _, _ = self.g["plan"](self.nightly(60) + other, NOW)
        self.assertFalse({v["Key"] for v in other} & {v["Key"] for v in old})

    def test_stops_when_backups_themselves_are_a_problem(self):
        stale = self.nightly(60, NOW - datetime.timedelta(days=5))
        self.assertEqual(self.g["plan"](stale, NOW)[::2], ([], "NEWEST_ARCHIVE_TOO_OLD"))
        few = self.nightly(3) + [archive(NOW - datetime.timedelta(days=20 + d)) for d in range(20)]
        self.assertEqual(self.g["plan"](few, NOW)[::2], ([], "TOO_FEW_WOULD_REMAIN"))
        self.assertEqual(self.g["plan"]([], NOW)[2], "NO_ARCHIVES")
        empty = [archive(NOW - datetime.timedelta(days=d), size=0) for d in range(60)]
        self.assertEqual(self.g["plan"](empty, NOW)[2], "NO_ARCHIVES")

    def run_main(self, versions, answer):
        calls = []

        def fake(*args):
            calls.append(args)
            return {"Versions": versions} if args[0] == "list-object-versions" else answer(json.loads(args[2]))
        self.g["s3api"] = fake
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = self.g["main"]()
        return code, json.loads(out.getvalue()), calls

    def test_the_job_is_packaged_and_never_blocks_backups(self):
        folder = SOURCE.parent
        self.assertIn("COPY ops/backup/prune-old.py /backup/prune-old.py", (folder / "Dockerfile").read_text())
        self.assertIn("!ops/backup/prune-old.py\n", (folder / "Dockerfile.dockerignore").read_text())
        self.assertIn('python3 "$here/prune-old.py" || true', (folder / "run-jobs.sh").read_text())

    def test_deletes_exact_versions_and_reports_a_refusal(self):
        today = datetime.datetime.now(UTC)
        versions = self.nightly(200, today)
        code, report, calls = self.run_main(versions, lambda d: {"Deleted": d["Objects"]})
        self.assertEqual((code, report["state"], report["deleted"]), (0, "COMPLETED", report["old"]))
        sent = [o for c in calls[1:] for o in json.loads(c[2])["Objects"]]
        self.assertEqual(len(sent), report["old"])
        self.assertTrue(all(o["VersionId"] == "v1" for o in sent) and len(calls) > 2)
        code, report, calls = self.run_main(versions, lambda d: {"Errors": [{"Code": "AccessDenied"}]})
        self.assertEqual((code, report["state"], report["code"], len(calls)), (1, "INCOMPLETE", "AccessDenied", 2))
        code, report, calls = self.run_main(self.nightly(10, today), lambda d: self.fail("nothing to delete"))
        self.assertEqual((code, report["deleted"], len(calls)), (0, 0, 1))


if __name__ == "__main__":
    unittest.main()
