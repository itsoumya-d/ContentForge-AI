#!/usr/bin/env python3
"""Daily official source watcher for ContentForge-AI.

Checks each source_url in sources.lock.json, strips HTML markup, hashes normalized
text, records dated change diffs under watch/<country_or_topic>/<YYYY-MM-DD>.json,
updates watch/latest.json, and always exits 0 so scheduled runs never fail red on
transient network or upstream outages.
"""

from __future__ import annotations

import argparse
import datetime as dt
import difflib
import hashlib
import html
import json
import re
import urllib.error
import urllib.request
from html.parser import HTMLParser
from pathlib import Path
from typing import Callable

DEFAULT_LOCK_DATA = {
    "version": "1.0.0",
    "sources": [
        {
            "id": "gemini-models",
            "country": "global",
            "topic": "gemini-models",
            "name": "Google Gemini API Models Reference",
            "source_url": "https://ai.google.dev/gemini-api/docs/models",
            "rule_target": "src/lib/ai/workflow-gateway.ts",
            "rules_updated_at": "2026-12-16T00:00:00Z",
            "sha256": "",
            "last_checked_at": None,
            "last_changed_at": None,
        },
        {
            "id": "x-counting-characters",
            "country": "global",
            "topic": "x-character-limits",
            "name": "X Developer Counting Characters Guide",
            "source_url": "https://docs.x.com/resources/fundamentals/counting-characters",
            "rule_target": "src/config/rubric.json",
            "rules_updated_at": "2026-12-16T00:00:00Z",
            "sha256": "",
            "last_checked_at": None,
            "last_changed_at": None,
        },
    ],
}

Fetcher = Callable[[str, int], str]


class _TextExtractor(HTMLParser):
    _SKIP_TAGS = {"script", "style", "noscript", "svg", "head"}
    _BLOCK_TAGS = {
        "p",
        "div",
        "section",
        "article",
        "li",
        "tr",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "br",
        "hr",
        "header",
        "footer",
        "nav",
        "pre",
        "blockquote",
    }

    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self._skip_depth = 0
        self._chunks: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        if t in self._SKIP_TAGS:
            self._skip_depth += 1
        elif self._skip_depth == 0 and t in self._BLOCK_TAGS:
            self._chunks.append("\n")

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in self._SKIP_TAGS and self._skip_depth > 0:
            self._skip_depth -= 1
        elif self._skip_depth == 0 and t in self._BLOCK_TAGS:
            self._chunks.append("\n")

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0 and data:
            self._chunks.append(data)

    def handle_entityref(self, name: str) -> None:
        if self._skip_depth == 0:
            self._chunks.append(html.unescape(f"&{name};"))

    def handle_charref(self, name: str) -> None:
        if self._skip_depth == 0:
            self._chunks.append(html.unescape(f"&#{name};"))

    def get_text(self) -> str:
        raw = "".join(self._chunks)
        lines = [re.sub(r"[ \t\r\f\v]+", " ", line).strip() for line in raw.splitlines()]
        return "\n".join(line for line in lines if line)


def strip_markup(raw_content: str) -> str:
    """Strip HTML tags/scripts/styles and return normalized plain text lines."""
    if not raw_content:
        return ""
    if "<" not in raw_content or ">" not in raw_content:
        lines = [re.sub(r"[ \t\r\f\v]+", " ", line).strip() for line in raw_content.splitlines()]
        return "\n".join(line for line in lines if line)
    parser = _TextExtractor()
    parser.feed(raw_content)
    parser.close()
    return parser.get_text()


def hash_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def fetch_url_text(url: str, timeout: int = 15) -> str:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "ContentForge-AI-SourceWatch/1.0 (+https://github.com/itsoumya-d/ContentForge-AI)",
            "Accept": "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read()
        charset = resp.headers.get_content_charset() or "utf-8"
        return raw.decode(charset, errors="replace")


def compute_changed_lines(old_text: str | None, new_text: str, max_lines: int = 40) -> list[str]:
    new_lines = new_text.splitlines()
    if old_text is None:
        return [f"+ {line}" for line in new_lines[:max_lines]]
    old_lines = old_text.splitlines()
    diff = [
        line
        for line in difflib.unified_diff(old_lines, new_lines, lineterm="", n=0)
        if (line.startswith("+") or line.startswith("-"))
        and not line.startswith("+++")
        and not line.startswith("---")
    ]
    return diff[:max_lines] if diff else ["(content digest changed)"]


def _sanitize_segment(raw: str) -> str:
    cleaned = re.sub(r"[^a-z0-9._-]+", "-", (raw or "global").strip().lower()).strip("-")
    return cleaned or "global"


def run_watch(
    root: Path,
    *,
    lock_file: Path | None = None,
    watch_dir: Path | None = None,
    cache_dir: Path | None = None,
    run_date: str | None = None,
    now_iso: str | None = None,
    timeout: int = 15,
    fetcher: Fetcher | None = None,
    fixture_map: dict[str, str] | None = None,
) -> dict:
    """Run source watch once. Never raises on fetch errors."""
    root = Path(root)
    lock_path = Path(lock_file) if lock_file else root / "sources.lock.json"
    watch_root = Path(watch_dir) if watch_dir else root / "watch"
    snapshot_cache = Path(cache_dir) if cache_dir else root / ".watch-cache"

    if not lock_path.exists():
        lock_path.parent.mkdir(parents=True, exist_ok=True)
        lock_path.write_text(json.dumps(DEFAULT_LOCK_DATA, indent=2) + "\n", encoding="utf-8")

    lock_data = json.loads(lock_path.read_text(encoding="utf-8"))
    sources = lock_data.get("sources") or []

    now_utc = dt.datetime.now(dt.timezone.utc)
    checked_at = now_iso or now_utc.replace(microsecond=0).isoformat().replace("+00:00", "Z")
    date_str = run_date or now_utc.strftime("%Y-%m-%d")

    latest_path = watch_root / "latest.json"
    latest_data: dict = {"generated_at": None, "sources": {}}
    if latest_path.exists():
        try:
            loaded = json.loads(latest_path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                latest_data = {
                    "generated_at": loaded.get("generated_at"),
                    "sources": dict(loaded.get("sources") or {}),
                }
        except Exception:
            latest_data = {"generated_at": None, "sources": {}}

    def _fetch(url: str) -> str:
        if fixture_map and url in fixture_map:
            return Path(fixture_map[url]).read_text(encoding="utf-8")
        if fetcher is not None:
            return fetcher(url, timeout)
        return fetch_url_text(url, timeout=timeout)

    changed_records: list[dict] = []
    initialized_count = 0
    unchanged_count = 0
    errors: list[dict] = []
    lock_dirty = False
    latest_dirty = False

    for src in sources:
        src_id = src.get("id") or _sanitize_segment(src.get("name") or src.get("source_url") or "source")
        url = (src.get("source_url") or "").strip()
        scope = _sanitize_segment(src.get("country") or src.get("topic") or src_id)
        if not url:
            errors.append({"id": src_id, "url": url, "error": "missing source_url"})
            continue

        try:
            raw_html = _fetch(url)
        except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, OSError, ValueError) as exc:
            errors.append({"id": src_id, "url": url, "error": str(exc)})
            continue
        except Exception as exc:
            errors.append({"id": src_id, "url": url, "error": str(exc)})
            continue

        normalized = strip_markup(raw_html)
        new_hash = hash_text(normalized)
        old_hash = (src.get("sha256") or "").strip()

        cache_file = snapshot_cache / f"{src_id}.txt"
        old_text = cache_file.read_text(encoding="utf-8") if cache_file.exists() else None

        if not old_hash:
            src["sha256"] = new_hash
            src["last_checked_at"] = checked_at
            lock_dirty = True
            initialized_count += 1
            snapshot_cache.mkdir(parents=True, exist_ok=True)
            cache_file.write_text(normalized, encoding="utf-8")
            continue

        if new_hash == old_hash:
            unchanged_count += 1
            continue

        changed_lines = compute_changed_lines(old_text, normalized)
        rel_report = Path(scope) / f"{date_str}.json"
        report_path = watch_root / rel_report
        report_path.parent.mkdir(parents=True, exist_ok=True)

        report_payload = {
            "source_id": src_id,
            "name": src.get("name") or src_id,
            "country": (src.get("country") or "global").lower(),
            "topic": src.get("topic") or src_id,
            "url": url,
            "old_hash": old_hash,
            "new_hash": new_hash,
            "detected_at": checked_at,
            "rule_target": src.get("rule_target"),
            "changed_lines": changed_lines,
        }
        report_path.write_text(json.dumps(report_payload, indent=2) + "\n", encoding="utf-8")

        latest_data["generated_at"] = checked_at
        latest_data["sources"][src_id] = {
            "source_id": src_id,
            "name": src.get("name") or src_id,
            "country": (src.get("country") or "global").lower(),
            "topic": src.get("topic") or src_id,
            "url": url,
            "sha256": new_hash,
            "changed_at": checked_at,
            "rules_updated_at": src.get("rules_updated_at"),
            "rule_target": src.get("rule_target"),
            "report_path": f"watch/{rel_report.as_posix()}",
        }
        latest_dirty = True

        src["sha256"] = new_hash
        src["last_checked_at"] = checked_at
        src["last_changed_at"] = checked_at
        lock_dirty = True

        snapshot_cache.mkdir(parents=True, exist_ok=True)
        cache_file.write_text(normalized, encoding="utf-8")

        changed_records.append(
            {
                **report_payload,
                "report_file": str(report_path),
            }
        )

    if latest_dirty:
        latest_path.parent.mkdir(parents=True, exist_ok=True)
        latest_path.write_text(json.dumps(latest_data, indent=2) + "\n", encoding="utf-8")

    if lock_dirty:
        lock_path.write_text(json.dumps(lock_data, indent=2) + "\n", encoding="utf-8")

    return {
        "checked_at": checked_at,
        "date": date_str,
        "checked": len(sources),
        "changed_count": len(changed_records),
        "changed": changed_records,
        "initialized_count": initialized_count,
        "unchanged_count": unchanged_count,
        "error_count": len(errors),
        "errors": errors,
    }


def format_summary(result: dict) -> str:
    lines = [
        "### Source Watch Summary",
        f"- Checked at: `{result['checked_at']}`",
        f"- Sources configured: **{result['checked']}** | Changed: **{result['changed_count']}** | Unchanged: **{result['unchanged_count']}** | Initialized: **{result['initialized_count']}** | Unreachable/skipped: **{result['error_count']}**",
    ]
    if result["changed"]:
        lines.append("\n#### Changed Sources")
        for item in result["changed"]:
            lines.append(f"- **{item['name']}** (`{item['country']}`) — `{item['report_file']}`")
    if result["errors"]:
        lines.append("\n#### Unreachable / Deferred Sources (will retry tomorrow)")
        for err in result["errors"]:
            lines.append(f"- `{err['id']}` ({err['url']}): {err['error']}")
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Watch official sources for changes.")
    parser.add_argument("--root", default=".", help="Repository root directory")
    parser.add_argument("--lock-file", default=None, help="Path to sources.lock.json")
    parser.add_argument("--watch-dir", default=None, help="Path to watch/ directory")
    parser.add_argument("--cache-dir", default=None, help="Path to text snapshot cache directory")
    parser.add_argument("--date", dest="run_date", default=None, help="Override YYYY-MM-DD date stamp")
    parser.add_argument("--fixture-map", default=None, help="Optional JSON file mapping URL -> local file path")
    parser.add_argument("--summary-file", default=None, help="Optional markdown summary output path")
    parser.add_argument("--output-file", default=None, help="Optional GitHub Actions output file path")
    parser.add_argument("--issue-body-file", default=None, help="Optional markdown issue body output path")
    args = parser.parse_args(argv)

    fixture_map = None
    if args.fixture_map:
        fixture_map = json.loads(Path(args.fixture_map).read_text(encoding="utf-8"))

    result = run_watch(
        Path(args.root),
        lock_file=Path(args.lock_file) if args.lock_file else None,
        watch_dir=Path(args.watch_dir) if args.watch_dir else None,
        cache_dir=Path(args.cache_dir) if args.cache_dir else None,
        run_date=args.run_date,
        fixture_map=fixture_map,
    )

    summary = format_summary(result)
    print(summary)

    if args.summary_file:
        Path(args.summary_file).parent.mkdir(parents=True, exist_ok=True)
        with open(args.summary_file, "a", encoding="utf-8") as fh:
            fh.write(summary)

    changed_names = ", ".join(item["source_id"] for item in result["changed"]) or "none"
    if args.output_file:
        with open(args.output_file, "a", encoding="utf-8") as fh:
            fh.write(f"changed={'true' if result['changed_count'] > 0 else 'false'}\n")
            fh.write(f"changed_what={changed_names}\n")

    if args.issue_body_file and result["changed"]:
        body_lines = [
            "An automated daily source watch detected changes in one or more official upstream sources.",
            "",
            "> This workflow never modifies application rules automatically. Review the diffs below and update rules explicitly in a pull request.",
            "",
        ]
        for item in result["changed"]:
            body_lines.append(f"### {item['name']} (`{item['source_id']}`)")
            body_lines.append(f"- URL: {item['url']}")
            body_lines.append(f"- Old SHA-256: `{item['old_hash']}`")
            body_lines.append(f"- New SHA-256: `{item['new_hash']}`")
            body_lines.append(f"- Target module/config: `{item.get('rule_target') or 'unspecified'}`")
            body_lines.append("- Changed lines preview:")
            body_lines.append("```diff")
            body_lines.extend(item["changed_lines"][:20])
            body_lines.append("```")
            body_lines.append("")
        Path(args.issue_body_file).write_text("\n".join(body_lines), encoding="utf-8")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
