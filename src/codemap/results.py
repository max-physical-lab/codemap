"""JUnit XML reports -> the newest verdict of each tracked test file, and the newest report's stamp.

A test run stamps its report on the first <testsuite>: <property name="commit"> (the 40-hex HEAD it ran) and <property name="finished">
(unix seconds, UTC), so a reader never guesses from the mtime. Reports are ordered by finish time; one without a valid stamp ranks after
every stamped one and is "no stamp" (neither fresh nor stale). Per file, the newest report that ran it decides the verdict: CI that runs
a changed-file selection on every push and the whole suite nightly leaves each file's latest verdict in whichever report ran it last.
Per file, not per test case: a renamed or deleted test would otherwise keep its old verdict forever. A report that does not parse is
skipped and named; a folder without reports is "no run yet" (Results.reports == 0).
"""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

COMMIT = re.compile(r"[0-9a-f]{40}")
FINISHED = re.compile(r"[0-9]{1,15}")  # unix seconds: digits only


@dataclass(frozen=True)
class Stamp:
    commit: str  # the 40-hex HEAD the run used
    finished: int  # unix seconds, UTC: when the run finished


def freshness(stamp: Stamp | None, head: str) -> str:
    """"fresh" when the report ran `head` (the build clone's HEAD), "stale" when it ran another commit, "no stamp" without a stamp."""
    if stamp is None:
        return "no stamp"
    return "fresh" if stamp.commit == head else "stale"


@dataclass
class FileResult:
    passed: int = 0
    failed: int = 0  # failures and errors
    skipped: int = 0
    stamp: Stamp | None = None  # the report that gave the verdict
    seconds: float = 0.0  # summed over its test cases (JUnit `time`)

    @property
    def state(self) -> str:
        return "fail" if self.failed else "pass" if self.passed else "skip"


@dataclass
class Results:
    files: dict[str, FileResult] = field(default_factory=dict)
    reports: int = 0  # the reports that parsed
    newest: Stamp | None = None  # the newest report's stamp: None when it has none, or there is no report
    skipped: list[str] = field(default_factory=list)  # the reports that did not parse, by file name

    def totals(self) -> tuple[int, int, int]:
        v = self.files.values()
        return sum(r.passed for r in v), sum(r.failed for r in v), sum(r.skipped for r in v)


def reports_in(folder: Path) -> list[Path]:
    """A folder's reports: its *.xml files, not those below it. A folder that does not exist holds none."""
    if not folder.is_dir():
        return []
    return sorted(p for p in folder.glob("*.xml") if p.is_file())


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


def _suite(root: ET.Element) -> ET.Element | None:
    """The first <testsuite>: the root itself, or the first child of <testsuites>."""
    return root if root.tag == "testsuite" else root.find("testsuite")


def stamp_of(root: ET.Element) -> Stamp | None:
    """The stamp on the first <testsuite>'s <properties>, as the test run writes it (stewart-platform-2-0, tools/estimate_history.py);
    None when either entry is missing or malformed."""
    suite = _suite(root)
    values: dict[str, str] = {}
    for p in suite.findall("properties/property") if suite is not None else ():
        values.setdefault(p.get("name") or "", p.get("value") or "")
    commit, finished = values.get("commit", ""), values.get("finished", "")
    if COMMIT.fullmatch(commit) and FINISHED.fullmatch(finished):
        return Stamp(commit, int(finished))
    return None


def _instant(stamp: str) -> datetime:
    """Reports from machines in different zones order by instant; a stamp without a zone is taken as UTC, a bad one sorts last."""
    try:
        t = datetime.fromisoformat(stamp)
    except ValueError:
        return datetime.min.replace(tzinfo=timezone.utc)
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


@dataclass
class _Report:
    name: str
    stamp: Stamp | None
    when: str  # the first <testsuite>'s start time: orders the reports that carry no stamp
    verdicts: dict[str, FileResult]


def _report(path: Path, tracked: frozenset[str], extensions: tuple[str, ...]) -> _Report | None:
    try:
        root = ET.parse(path).getroot()
    except (ET.ParseError, OSError):
        return None  # a truncated or unreadable report (a run that died mid-write) says nothing
    if root.tag not in ("testsuite", "testsuites"):
        return None  # well-formed, but not a JUnit report
    stamp, suite = stamp_of(root), _suite(root)
    verdicts: dict[str, FileResult] = {}
    for case in root.iter("testcase"):
        f = _file_of(case, tracked, extensions)
        if f is None:
            continue  # its file is not tracked here (renamed or deleted since)
        r = verdicts.setdefault(f, FileResult(stamp=stamp))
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
    return _Report(path.name, stamp, suite.get("timestamp", "") if suite is not None else "", verdicts)


def _newest_first(r: _Report) -> tuple:
    """Stamped reports by finish time, then the unstamped by their start time; ties by name."""
    s = r.stamp
    return (s is not None, s.finished if s else 0, _instant(r.when), r.name)


def load(paths: list[Path], tracked: frozenset[str], extensions: tuple[str, ...]) -> Results:
    parsed, skipped = [], []
    for p in paths:
        r = _report(p, tracked, extensions)
        if r is None:
            skipped.append(p.name)
        else:
            parsed.append(r)
    parsed.sort(key=_newest_first, reverse=True)
    out = Results(reports=len(parsed), newest=parsed[0].stamp if parsed else None, skipped=sorted(skipped))
    for r in parsed:
        for f, v in r.verdicts.items():
            out.files.setdefault(f, v)  # newest report first: the first one that ran a file decides it
    return out
