import json
import pathlib
import tempfile
import unittest
from contextlib import ExitStack
from unittest.mock import patch
import worker
import verify_restore

class ReportsOnlyWorker(unittest.TestCase):
    def test_scoped_recovery_refuses_before_database_or_archive_access(self):
        document = worker.selected_manifest_document({'MWS_STORE_LIFECYCLE_PROFILE': 'MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V1'})
        self.assertTrue(document['executionDisabled'])
        with self.assertRaisesRegex(ValueError, 'reports-only'):
            verify_restore.verify_archive(None, None, document, None)
        with tempfile.TemporaryDirectory() as directory:
            filename = pathlib.Path(directory) / 'manifest.json'
            filename.write_text(json.dumps(document))
            config = {name: 'SYNTHETIC' for name in ('DATABASE_URL', 'AWS_REGION', 'S3_BUCKET_NAME', 'S3_ENDPOINT_URL')}
            config['BACKUP_MONITOR_SECRET'] = 'SYNTHETIC' * 4
            with patch.dict(worker.os.environ, config), patch.object(worker, 'query', side_effect=AssertionError('unexpected database')):
                self.assertEqual(worker.process_one(filename, None), {'state': 'DISABLED', 'reason': 'REPORTS_ONLY_PROFILE'})


class ReportsOnlyScheduledProcess(unittest.TestCase):
    def test_worker_exit_success_allows_following_cleanup_action(self):
        import subprocess
        import sys
        with tempfile.TemporaryDirectory() as directory:
            script = pathlib.Path(directory) / 'worker_then_cleanup.sh'
            marker = pathlib.Path(directory) / 'cleanup'
            script.write_text('set -e\n"$1" "$2"\nprintf cleanup > "$3"\n')
            environment = dict(worker.os.environ, MWS_STORE_LIFECYCLE_PROFILE='MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V1')
            result = subprocess.run(['sh', str(script), sys.executable, worker.__file__, str(marker)], env=environment, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout)['state'], 'DISABLED')
            self.assertEqual(marker.read_text(), 'cleanup')


class ReportsOnlyV2ScheduledProcess(unittest.TestCase):
    def test_v2_worker_exit_success_preserves_cleanup_and_denies_scoped_restore(self):
        import subprocess
        import sys
        document = worker.selected_manifest_document({'MWS_STORE_LIFECYCLE_PROFILE': 'MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V2'})
        self.assertTrue(document['executionDisabled'])
        with self.assertRaisesRegex(ValueError, 'reports-only'):
            verify_restore.verify_archive(None, None, document, None)
        with tempfile.TemporaryDirectory() as directory:
            filename = pathlib.Path(directory) / 'manifest.json'
            filename.write_text(json.dumps(document))
            with patch.object(worker, 'query', side_effect=AssertionError('unexpected database')):
                self.assertEqual(worker.process_one(filename, None), {'state': 'DISABLED', 'reason': 'REPORTS_ONLY_PROFILE'})
            script = pathlib.Path(directory) / 'worker_then_cleanup.sh'
            marker = pathlib.Path(directory) / 'cleanup'
            script.write_text('set -e\n"$1" "$2"\nprintf cleanup > "$3"\n')
            environment = dict(worker.os.environ, MWS_STORE_LIFECYCLE_PROFILE='MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V2')
            result = subprocess.run(['sh', str(script), sys.executable, worker.__file__, str(marker)], env=environment, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout)['state'], 'DISABLED')
            self.assertEqual(marker.read_text(), 'cleanup')

class ReportsOnlyV3ScheduledProcess(unittest.TestCase):
    def test_v3_worker_exit_success_preserves_cleanup_and_denies_scoped_restore(self):
        document = worker.selected_manifest_document({'MWS_STORE_LIFECYCLE_PROFILE': 'MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V3'})
        self.assertTrue(document['executionDisabled'])
        with self.assertRaisesRegex(ValueError, 'reports-only'):
            verify_restore.verify_archive(None, None, document, None)
        with tempfile.TemporaryDirectory() as directory:
            filename = pathlib.Path(directory) / 'manifest.json'
            filename.write_text(json.dumps(document))
            with patch.object(worker, 'query', side_effect=AssertionError('unexpected database')):
                self.assertEqual(worker.process_one(filename, None), {'state': 'DISABLED', 'reason': 'REPORTS_ONLY_PROFILE'})
            import subprocess, sys
            script = pathlib.Path(directory) / 'worker_then_cleanup.sh'
            marker = pathlib.Path(directory) / 'cleanup'
            script.write_text('set -e\n"$1" "$2"\nprintf cleanup > "$3"\n')
            environment = dict(worker.os.environ, MWS_STORE_LIFECYCLE_PROFILE='MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V3')
            result = subprocess.run(['sh', str(script), sys.executable, worker.__file__, str(marker)], env=environment, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout)['state'], 'DISABLED')
            self.assertEqual(marker.read_text(), 'cleanup')

class ReportsOnlyV4ScheduledProcess(unittest.TestCase):
    def test_v4_rejects_changed_security_definition_before_any_database_access(self):
        original = pathlib.Path.read_bytes
        for filename in ('report-security-profile.proposed.json', 'report-security-compatibility.proposed.json'):
            def altered(path):
                value = original(path)
                return value + b'\n' if path.name == filename else value
            with self.subTest(filename=filename), patch.object(pathlib.Path, 'read_bytes', altered), patch.object(worker, 'query', side_effect=AssertionError('unexpected database')):
                with self.assertRaisesRegex(ValueError, 'security'):
                    worker.selected_manifest_document({'MWS_STORE_LIFECYCLE_PROFILE': 'MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V4'})

    def test_v4_preserves_deny_metadata_and_refuses_every_destructive_entry(self):
        import hashlib
        import subprocess
        import sys
        predecessor = worker.selected_manifest_document({'MWS_STORE_LIFECYCLE_PROFILE': 'MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V3'})
        before = json.dumps(predecessor)
        self.assertEqual(hashlib.sha256(verify_restore.compact(predecessor).encode()).hexdigest(), '54ceb10a4383faf7367d07bd3b8ad1c066b85c025a23e937c610d1f473423828')
        document = worker.selected_manifest_document({'MWS_STORE_LIFECYCLE_PROFILE': 'MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V4'})
        self.assertEqual(json.dumps(predecessor), before)
        name = 'StoreChatAccessRevocation'
        self.assertTrue(document['executionDisabled'])
        self.assertNotIn(name, [table['name'] for table in document['tables']])
        self.assertEqual(document['preservedOperationalTables'], predecessor['preservedOperationalTables'])
        self.assertEqual(document['preservedReportSecurityTables'], [name])
        self.assertEqual(document['knownColumns'][name], [[column, 'text', True] for column in ('companyId', 'storeId', 'userId')])
        restored = json.loads(json.dumps(document))
        restored['id'] = predecessor['id']
        del restored['preservedReportSecurityTables']
        restored['knownTables'].remove(name)
        del restored['knownColumns'][name]
        restored['reviewedColumns'].remove(name + '.userId')
        del restored['reportSecurityCompatibility']
        self.assertEqual(restored, predecessor)
        with self.assertRaisesRegex(ValueError, 'reports-only'):
            verify_restore.verify_archive(None, None, document, None)
        with tempfile.TemporaryDirectory() as directory:
            filename = pathlib.Path(directory) / 'manifest.json'
            filename.write_text(json.dumps(document))
            with patch.object(worker, 'query', side_effect=AssertionError('unexpected database')):
                self.assertEqual(worker.process_one(filename, None), {'state': 'DISABLED', 'reason': 'REPORTS_ONLY_PROFILE'})
            script = pathlib.Path(directory) / 'worker_then_cleanup.sh'
            marker = pathlib.Path(directory) / 'cleanup'
            script.write_text('set -e\n"$1" "$2"\nprintf cleanup > "$3"\n')
            environment = dict(worker.os.environ, MWS_STORE_LIFECYCLE_PROFILE='MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V4')
            result = subprocess.run(['sh', str(script), sys.executable, worker.__file__, str(marker)], env=environment, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout)['state'], 'DISABLED')
            self.assertEqual(marker.read_text(), 'cleanup')


class ReportsOnlyPosCashPaperTarget(unittest.TestCase):
    PROFILE = 'MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V6__EXISTING_EFOOD_LAB_V1__WEEKLY_STOCK_ALARM_V1__POS_CASH_PAPERS_V1'
    TARGET_HASH = '439d93e4c83c79d332ea42b65bea8758182b553909812833035a798b9d50c43d'

    def document(self):
        return worker.selected_manifest_document({'MWS_STORE_LIFECYCLE_PROFILE': self.PROFILE})

    def test_exact_target_retains_original_manifest_hash_and_disabled_authority(self):
        import hashlib
        document = self.document()
        self.assertIs(document['executionDisabled'], True)
        self.assertEqual(hashlib.sha256(verify_restore.compact(document).encode()).hexdigest(), self.TARGET_HASH)
        predecessor = worker.selected_manifest_document({'MWS_STORE_LIFECYCLE_PROFILE': self.PROFILE.removesuffix('__POS_CASH_PAPERS_V1')})
        self.assertEqual(hashlib.sha256(verify_restore.compact(predecessor).encode()).hexdigest(), '371d006bfc2bcdc491ef3fdc8d0b4ac68fb6d861520b0f6924a8da1657edc912')

    def test_exact_target_refuses_before_configuration_database_archive_or_capability_access(self):
        forbidden_configuration = {'DATABASE_URL', 'AWS_REGION', 'S3_BUCKET_NAME', 'S3_ENDPOINT_URL', 'BACKUP_MONITOR_SECRET'}

        class NoRuntimeConfiguration(dict):
            def get(self, key, default=None):
                if key in forbidden_configuration:
                    raise AssertionError('unexpected runtime configuration access')
                return super().get(key, default)

            def __getitem__(self, key):
                if key in forbidden_configuration:
                    raise AssertionError('unexpected runtime configuration access')
                return super().__getitem__(key)

        document = self.document()
        before = verify_restore.compact(document)
        with tempfile.TemporaryDirectory() as directory:
            filename = pathlib.Path(directory) / 'manifest.json'
            filename.write_text(before)
            with ExitStack() as stack:
                stack.enter_context(patch.object(worker.os, 'environ', NoRuntimeConfiguration(MWS_STORE_LIFECYCLE_PROFILE=self.PROFILE)))
                blocked = [stack.enter_context(patch.object(worker, name, side_effect=AssertionError('unexpected ' + name)))
                           for name in ('query', 'run', 's3', 'publish_capability', 'publish_company_read_capability', 'process_company_read', 'verify_archive')]
                blocked.append(stack.enter_context(patch.object(worker.os, 'umask', side_effect=AssertionError('unexpected worker execution'))))
                self.assertEqual(worker.process_one(filename, None), {'state':'DISABLED', 'reason':'REPORTS_ONLY_PROFILE'})
                for operation in blocked:
                    operation.assert_not_called()
                with self.assertRaisesRegex(ValueError, 'reports-only'):
                    verify_restore.verify_archive(None, None, document, None)
        self.assertEqual(verify_restore.compact(document), before)

    def test_exact_target_cli_exits_success_without_worker_credentials_and_allows_cleanup(self):
        import subprocess
        import sys
        with tempfile.TemporaryDirectory() as directory:
            script = pathlib.Path(directory) / 'worker_then_cleanup.sh'
            marker = pathlib.Path(directory) / 'cleanup'
            script.write_text('set -e\n"$1" "$2"\nprintf cleanup > "$3"\n')
            result = subprocess.run(['/bin/sh', str(script), sys.executable, worker.__file__, str(marker)],
                                    env={'MWS_STORE_LIFECYCLE_PROFILE':self.PROFILE}, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout), {'state':'DISABLED', 'reason':'REPORTS_ONLY_PROFILE'})
            self.assertEqual(marker.read_text(), 'cleanup')


if __name__ == '__main__':
    unittest.main()
