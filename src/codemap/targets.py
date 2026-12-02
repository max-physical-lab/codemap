"""Which code folder each test file exercises: the folder holding most of the distinct repo files it imports.

A test's subject is what it imports at module level; imports inside its functions (helpers, fixtures) count only when the
module level names no repo file.

Python: `import a.b` / `from a.b import c` resolved against the tracked files. JS: relative `import ... from "../x/y.js"`
specifiers. A test that imports nothing of the repo has no target.
"""

from __future__ import annotations

import ast
import posixpath
import re
from collections import Counter
from pathlib import Path

JS_IMPORT = re.compile(r"""(?:from|import)\s*\(?\s*['"](\.{1,2}/[^'"]+)['"]""")


def _names(node: ast.AST) -> list[str]:
    if isinstance(node, ast.Import):
        return [a.name for a in node.names]
    if isinstance(node, ast.ImportFrom) and node.module and not node.level:
        return [node.module] + [f"{node.module}.{a.name}" for a in node.names]
    return []


def _py_modules(source: str) -> tuple[list[str], list[str]]:
    """(module-level imports, imports elsewhere)."""
    try:
        tree = ast.parse(source)
    except (SyntaxError, ValueError):
        return [], []
    top_nodes = {id(n) for n in tree.body}
    for n in tree.body:  # `try: import x` / `if TYPE_CHECKING: import y` at module level count as module level
        if isinstance(n, (ast.Try, ast.If)):
            top_nodes |= {id(m) for m in ast.walk(n)}
    top, nested = [], []
    for node in ast.walk(tree):
        (top if id(node) in top_nodes else nested).extend(_names(node))
    return top, nested


def _module_file(mod: str, files: frozenset[str]) -> str | None:
    parts = mod.split(".")
    for k in range(len(parts), 0, -1):
        stem = "/".join(parts[:k])
        for cand in (stem + ".py", stem + "/__init__.py"):
            if cand in files:
                return cand
    return None


def _folder(path: str, depth: int) -> str:
    parts = path.split("/")[:-1]
    return "/".join(parts[:depth]) if parts else path


def targets(repo: Path, tests: list[str], files: frozenset[str], depth: int = 2) -> dict[str, str]:
    out: dict[str, str] = {}
    for t in tests:
        try:
            src = (repo / t).read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        hits: list[str] = []
        if t.endswith(".py"):
            top, nested = _py_modules(src)
            for group in (top, nested):
                hits = [f for f in (_module_file(m, files) for m in group) if f and not f.startswith(("tests/", "test/"))]
                if hits:
                    break
        elif t.endswith((".js", ".mjs", ".cjs", ".ts")):
            base = posixpath.dirname(t)
            hits = [p for p in (posixpath.normpath(posixpath.join(base, s)) for s in JS_IMPORT.findall(src)) if p in files]
        hits = sorted({h for h in hits if not h.startswith(("tests/", "test/")) and h != t})  # each file once
        if hits:
            out[t] = Counter(_folder(h, depth) for h in hits).most_common(1)[0][0]
    return out
