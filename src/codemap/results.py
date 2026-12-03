"""JUnit XML reports -> the latest pass/fail verdict of each tracked test file.

Reports from several runs merge per file, newest report first: CI that runs a changed-file selection on every push and the whole
suite nightly leaves each file's latest verdict in whichever report ran it last. Per file, not per test case: a renamed or deleted
test would otherwise keep its old verdict forever.
"""

from __future__ import annotations

import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path


@dataclass
class FileResult:
    passed: int = 0
    failed: int = 0  # failures and errors
    skipped: int = 0
    when: str = ""  # the report's timestamp (ISO 8601)
    seconds: float = 0.0  # summed over its test cases (JUnit `time`)

    @property
    def state(self) -> str:
        return "fail" if self.failed else "pass" if self.passed else "skip"


@dataclass
class Results:
    files: dict[str, FileResult] = field(default_factory=dict)
    newest: str = ""
    reports: int = 0

    def totals(self) -> tuple[int, int, int]:
        v = self.files.values()
        return sum(r.passed for r in v), sum(r.failed for r in v), sum(r.skipped for r in v)


def _file_of(case: ET.Element, tracked: frozenset[str], extensions: tuple[str, ...]) -> str | None:
    """The `file` attribute when present, else the longest dotted prefix of classname (or of name, for a collection error whose
    classname is empty) that names a tracked file: tests.test_x.TestY -> tests/test_x.py."""
    f = case.get("file")
    if f and f in tracked:
        return f
    dotted = case.get("classname") or case.get("name") or ""
    parts = dotted.split(".")
    for k in range(len(parts), 0, -1):
        stem = "/".join(parts[:k])
        for ext in extensions:
            if stem + ext in tracked:
                return stem + ext
    return None


def _suites(root: ET.Element) -> list[ET.Element]:
    return [root] if root.tag == "testsuite" else root.findall("testsuite")


def _instant(stamp: str) -> datetime:
    """Reports from machines in different zones order by instant; a stamp without a zone is taken as UTC, a bad one sorts last."""
    try:
        t = datetime.fromisoformat(stamp)
    except ValueError:
        return datetime.min.replace(tzinfo=timezone.utc)
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


def load(paths: list[Path], tracked: frozenset[str], extensions: tuple[str, ...]) -> Results:
    per_report: list[tuple[str, dict[str, FileResult]]] = []
    for p in paths:
        try:
            root = ET.parse(p).getroot()
        except (ET.ParseError, OSError):
            continue  # a truncated report (a run that died mid-write) says nothing
        for suite in _suites(root):
            when = suite.get("timestamp", "")
            seen: dict[str, FileResult] = {}
            for case in suite.iter("testcase"):
                f = _file_of(case, tracked, extensions)
                if f is None:
                    continue  # its file is not tracked here (renamed or deleted since)
                r = seen.setdefault(f, FileResult(when=when))
                try:
                    r.seconds += float(case.get("time") or 0)
                except ValueError:
                    pass  # a malformed time says nothing about the verdict
                if case.find("failure") is not None or case.find("error") is not None:
                    r.failed += 1
                elif case.find("skipped") is not None:
                    r.skipped += 1
                else:
                    r.passed += 1
            per_report.append((when, seen))
    out = Results(reports=len(per_report))
    for when, seen in sorted(per_report, key=lambda t: _instant(t[0]), reverse=True):
        out.newest = out.newest or when
        for f, r in seen.items():
            out.files.setdefault(f, r)
    return out

