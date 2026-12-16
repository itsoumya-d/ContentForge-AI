import json
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "scripts"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import watch  # noqa: E402


class WatchScriptTests(unittest.TestCase):
    def setUp(self) -> None:
        self.fixture_html = (ROOT / "tests" / "fixtures" / "watch-source-page.html").read_text(encoding="utf-8")
        self.baseline_text = watch.strip_markup(self.fixture_html)
        self.baseline_hash = watch.hash_text(self.baseline_text)

    def _write_lock(self, root: Path, sha: str, country: str = "nz") -> Path:
        lock_path = root / "sources.lock.json"
        lock_path.write_text(
            json.dumps(
                {
                    "version": "1.0.0",
                    "sources": [
                        {
                            "id": "fixture-spec",
                            "country": country,
                            "topic": "spec",
                            "name": "Fixture Reference Spec",
                            "source_url": "https://example.invalid/spec",
                            "rule_target": "src/config/rubric.json",
                            "rules_updated_at": "2026-12-16T00:00:00Z",
                            "sha256": sha,
                        }
                    ],
                },
                indent=2,
            ),
            encoding="utf-8",
        )
        return lock_path

    def test_unchanged_fixture_writes_nothing(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            self._write_lock(tmp_path, self.baseline_hash, country="nz")
            watch_dir = tmp_path / "watch"
            cache_dir = tmp_path / ".watch-cache"

            result = watch.run_watch(
                tmp_path,
                watch_dir=watch_dir,
                cache_dir=cache_dir,
                run_date="2026-12-17",
                fetcher=lambda _url, _timeout: self.fixture_html,
            )

            self.assertEqual(result["changed_count"], 0)
            self.assertEqual(result["unchanged_count"], 1)
            self.assertFalse(watch_dir.exists())

    def test_single_line_change_writes_exactly_one_dated_file_and_updates_latest(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            self._write_lock(tmp_path, self.baseline_hash, country="nz")
            watch_dir = tmp_path / "watch"
            cache_dir = tmp_path / ".watch-cache"
            cache_dir.mkdir(parents=True, exist_ok=True)
            (cache_dir / "fixture-spec.txt").write_text(self.baseline_text, encoding="utf-8")

            updated_html = self.fixture_html.replace(
                "Default model ID: gemini-2.5-flash.",
                "Default model ID: gemini-2.5-pro.",
            )

            result = watch.run_watch(
                tmp_path,
                watch_dir=watch_dir,
                cache_dir=cache_dir,
                run_date="2026-12-17",
                now_iso="2026-12-17T06:00:00Z",
                fetcher=lambda _url, _timeout: updated_html,
            )

            self.assertEqual(result["changed_count"], 1)
            dated_files = list((watch_dir / "nz").glob("*.json"))
            self.assertEqual(len(dated_files), 1)
            self.assertEqual(dated_files[0].name, "2026-12-17.json")

            report = json.loads(dated_files[0].read_text(encoding="utf-8"))
            self.assertEqual(report["url"], "https://example.invalid/spec")
            self.assertEqual(report["old_hash"], self.baseline_hash)
            self.assertNotEqual(report["new_hash"], self.baseline_hash)
            self.assertTrue(any("gemini-2.5-pro" in line for line in report["changed_lines"]))

            latest = json.loads((watch_dir / "latest.json").read_text(encoding="utf-8"))
            self.assertEqual(latest["sources"]["fixture-spec"]["changed_at"], "2026-12-17T06:00:00Z")
            self.assertEqual(latest["sources"]["fixture-spec"]["country"], "nz")

    def test_network_error_exits_zero_and_records_summary_error(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            self._write_lock(tmp_path, self.baseline_hash, country="global")
            summary_file = tmp_path / "summary.md"

            def _failing_fetch(_url: str, timeout: int = 15) -> str:
                raise urllib.error.URLError("timed out")

            original_fetch = watch.fetch_url_text
            watch.fetch_url_text = _failing_fetch  # type: ignore[assignment]
            try:
                exit_code = watch.main(
                    [
                        "--root",
                        str(tmp_path),
                        "--summary-file",
                        str(summary_file),
                    ]
                )
            finally:
                watch.fetch_url_text = original_fetch  # type: ignore[assignment]

            self.assertEqual(exit_code, 0)
            summary_text = summary_file.read_text(encoding="utf-8")
            self.assertIn("Unreachable / Deferred Sources", summary_text)
            self.assertIn("timed out", summary_text)


if __name__ == "__main__":
    unittest.main()
