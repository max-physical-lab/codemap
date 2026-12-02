"""Per-kind size caps for the repo layer: what is "too big" depends on what a file is.

A cap is lines for text people read and edit (code, tests, docs) and bytes for everything else (data, media). A repo sets
its own in codemap.toml `[caps]`, by kind or by extension (an extension wins over its kind):

    [caps]
    code = "500 lines"
    media = "2 MB"
    ".step" = "10 MB"

A file's weight is its size over its cap (1.0 = at the cap). The repo layer draws area by weight, so a big asset no longer
buries the code, and a file over its cap stands out by area as well as by its outline.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

# Defaults: a code or test file past ~1000 lines is hard to review in one sitting; docs past 1000 lines want splitting;
# data and media past 1 MB in plain git bloat every clone (Git LFS exists for them; GitHub itself warns at 50 MB).
DEFAULTS = {"code": "1000 lines", "test": "1000 lines", "docs": "1000 lines", "data": "1 MB", "media": "1 MB"}
UNITS = {"b": 1, "kb": 1024, "mb": 1024 ** 2, "gb": 1024 ** 3}
SPEC = re.compile(r"^\s*(\d+(?:\.\d+)?)\s*(lines?|b|kb|mb|gb)\s*$", re.I)


@dataclass(frozen=True)
class Cap:
    amount: float
    unit: str  # "lines" or "bytes"
    label: str

    def weigh(self, lines: int | None, size: int) -> float | None:
        """size / cap, or None when the cap is in lines and the file has none (a binary under a lines cap)."""
        if self.unit == "lines":
            return None if lines is None else lines / self.amount
        return size / self.amount


def parse(spec: str) -> Cap:
    m = SPEC.match(str(spec))
    if not m:
        raise ValueError(f"cap must look like '500 lines' or '2 MB': {spec!r}")
    n, u = float(m.group(1)), m.group(2).lower()
    if n <= 0:
        raise ValueError(f"cap must be positive: {spec!r}")
    if u.startswith("line"):
        return Cap(n, "lines", f"{n:g} lines")
    return Cap(n * UNITS[u], "bytes", f"{n:g} {u.upper() if u != 'b' else 'B'}")


@dataclass(frozen=True)
class Caps:
    by_kind: dict[str, Cap]
    by_ext: dict[str, Cap]

    @classmethod
    def of(cls, table: dict[str, str]) -> "Caps":
        kinds = {k: parse(v) for k, v in DEFAULTS.items()}
        exts: dict[str, Cap] = {}
        for key, spec in table.items():
            if key.startswith("."):
                exts[key.lower()] = parse(spec)
            elif key in DEFAULTS:
                kinds[key] = parse(spec)
            else:
                raise ValueError(f"[caps] key must be a kind ({', '.join(DEFAULTS)}) or an extension like '.step': {key!r}")
        return cls(kinds, exts)

    def cap(self, path: str, kind: str) -> Cap:
        name = path.rsplit("/", 1)[-1].lower()
        for ext, c in self.by_ext.items():
            if name.endswith(ext):
                return c
        return self.by_kind[kind]
