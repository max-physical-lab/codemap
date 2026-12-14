"""The target repo's `.github/codemap.toml`: zones in flow order and the code extensions to count."""

from __future__ import annotations

import tomllib
from dataclasses import dataclass, field
from pathlib import Path

from .caps import Caps

DEFAULT_EXTENSIONS = (".py", ".js", ".mjs", ".c", ".h", ".sh", ".css", ".html")
# What the zone guard treats as code whatever `extensions` counts: a new folder in another language must not drop off the map unseen.
SOURCE_EXTENSIONS = frozenset((".py", ".pyi", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".c", ".h", ".cc", ".cpp", ".cxx", ".hpp",
                               ".hh", ".m", ".mm", ".swift", ".rs", ".go", ".java", ".kt", ".kts", ".scala", ".cs", ".rb", ".php",
                               ".lua", ".zig", ".jl", ".r", ".sh", ".bash", ".zsh", ".ps1", ".sql", ".css", ".scss", ".html", ".vue",
                               ".svelte", ".dart", ".ex", ".exs", ".erl", ".hs", ".ml", ".f90", ".v", ".sv", ".vhd", ".ino", ".s"))


@dataclass(frozen=True)
class Zone:
    id: str
    caption: str
    paths: tuple[str, ...]
    exclude: tuple[str, ...] = ()


@dataclass(frozen=True)
class Owner:
    """Who answers for which code (a person, a team, an agent): the Owners layer colours their paths. No paths: listed only (they
    work across the map). The longest matching path wins, so an owner of `host/cal` beats one of `host`."""
    id: str
    name: str
    summary: str = ""
    paths: tuple[str, ...] = ()


@dataclass(frozen=True)
class Config:
    zones: tuple[Zone, ...] = ()
    extensions: tuple[str, ...] = DEFAULT_EXTENSIONS
    units: tuple[str, ...] = ()  # glob patterns of folders the repo layer draws as one tile (a study, a dataset)
    caps: dict[str, str] = field(default_factory=dict)  # [caps]: per kind or extension, "500 lines" / "2 MB" (caps.py)
    ignore: tuple[str, ...] = ()  # paths (folder or file) left off the map entirely: generated or vendored files nobody reads
    owners: tuple[Owner, ...] = ()  # [[owner]] in display order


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
    units = tuple(str(u).strip("/") for u in data.get("units", []))
    caps = {str(k): str(v) for k, v in data.get("caps", {}).items()}
    Caps.of(caps)  # fail on a bad spec at load, not at render
    ignore = tuple(str(i).strip("/") for i in data.get("ignore", []))
    return Config(tuple(zones), extensions, units, caps, ignore, _owners(data.get("owner", [])))


def _owners(entries: list[dict]) -> tuple[Owner, ...]:
    owners, ids, claimed = [], set(), {}
    for o in entries:
        oid = str(o["id"])
        if oid in ids:
            raise ValueError(f"duplicate owner id: {oid}")
        ids.add(oid)
        paths = tuple(str(p).strip("/") for p in o.get("paths", []))
        for p in paths:
            if not p:
                raise ValueError(f"owner {oid}: an empty path would claim the whole repo; leave `paths` out instead")
            if p in claimed:  # two owners of one path: the map could colour it only one way, silently
                raise ValueError(f"path {p!r} has two owners: {claimed[p]} and {oid}")
            claimed[p] = oid
        owners.append(Owner(oid, str(o.get("name", oid)), str(o.get("summary", "")), paths))
    return tuple(owners)


def load(path: Path | None) -> Config:
    """No path (or no zones in the file) means a plain directory treemap of the whole repo. A path that does not exist is an
    error: a renamed config would otherwise quietly drop the zones and the zone guard."""
    if path is None:
        return Config()
    if not path.is_file():
        raise FileNotFoundError(f"codemap config not found: {path}")
    return parse(tomllib.loads(path.read_text(encoding="utf-8")))


def ignored(path: str, cfg: Config) -> bool:
    return any(path == i or path.startswith(i + "/") for i in cfg.ignore)


def is_source(path: str, cfg: Config) -> bool:
    name = path.rsplit("/", 1)[-1].lower()
    return "." in name and ("." + name.rsplit(".", 1)[-1] in SOURCE_EXTENSIONS or path.endswith(cfg.extensions))


def taken(cfg: Config, f: str) -> bool:
    for z in cfg.zones:
        inside = any(f == p or f.startswith(p + "/") for p in z.paths)
        if inside and not any(f == e or f.startswith(e + "/") for e in z.exclude):
            return True
    return False


def outside(cfg: Config, files: list[str]) -> list[str]:
    """Top-level entries of any file no zone takes (the repo layer's last band)."""
    return sorted({f.split("/", 1)[0] for f in files if not taken(cfg, f)}) if cfg.zones else []


def uncovered(cfg: Config, files: list[str]) -> list[str]:
    """Top-level entries holding code that no zone takes (a zone's path, less its excludes unless another zone takes them).
    Pass every tracked file: only source files count. Empty without zones: the plain treemap shows everything."""
    if not cfg.zones:
        return []
    return sorted({f.split("/", 1)[0] for f in files if is_source(f, cfg) and not taken(cfg, f)})
