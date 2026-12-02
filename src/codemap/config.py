"""The target repo's `.github/codemap.toml`: zones in flow order and the code extensions to count."""

from __future__ import annotations

import tomllib
from dataclasses import dataclass, field
from pathlib import Path

DEFAULT_EXTENSIONS = (".py", ".js", ".mjs", ".c", ".h", ".sh", ".css", ".html")


@dataclass(frozen=True)
class Zone:
    id: str
    caption: str
    paths: tuple[str, ...]
    exclude: tuple[str, ...] = ()


@dataclass(frozen=True)
class Config:
    zones: tuple[Zone, ...] = ()
    extensions: tuple[str, ...] = DEFAULT_EXTENSIONS


def parse(data: dict) -> Config:
    extensions = tuple(data.get("extensions", DEFAULT_EXTENSIONS))
    if any(not e.startswith(".") for e in extensions):
        raise ValueError(f"extensions must start with '.': {extensions}")
    zones, seen = [], set()
    for z in data.get("zone", []):
        zid = z["id"]
        if zid in seen:
            raise ValueError(f"duplicate zone id: {zid}")
        seen.add(zid)
        paths = tuple(p.strip("/") for p in z.get("paths", []))
        if not paths:
            raise ValueError(f"zone {zid} has no paths")
        zones.append(Zone(zid, z.get("caption", zid), paths, tuple(p.strip("/") for p in z.get("exclude", []))))
    return Config(tuple(zones), extensions)


def load(path: Path | None) -> Config:
    """No file (or no zones in it) means a plain directory treemap of the whole repo."""
    if path is None or not path.exists():
        return Config()
    return parse(tomllib.loads(path.read_text(encoding="utf-8")))


def uncovered(cfg: Config, files: list[str]) -> list[str]:
    """Top-level entries holding code that no zone takes (a zone's path, less its excludes unless another zone takes them).
    Empty without zones: the plain treemap shows everything."""
    if not cfg.zones:
        return []

    def taken(f: str) -> bool:
        for z in cfg.zones:
            inside = any(f == p or f.startswith(p + "/") for p in z.paths)
            if inside and not any(f == e or f.startswith(e + "/") for e in z.exclude):
                return True
        return False

    return sorted({f.split("/", 1)[0] for f in files if not taken(f)})
