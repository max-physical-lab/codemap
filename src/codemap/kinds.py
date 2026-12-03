"""What a tracked file is, from its path alone: code, test (code under a test folder or named as a test), data, docs or media."""

from __future__ import annotations

import re

from .config import SOURCE_EXTENSIONS

KINDS = ("code", "test", "data", "docs", "media")
DOCS = frozenset((".md", ".markdown", ".rst", ".txt", ".adoc", ".pdf", ".tex", ".bib", ".org"))
MEDIA = frozenset((".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".bmp", ".tif", ".tiff", ".ico", ".mp4", ".mov", ".webm",
                   ".avi", ".mkv", ".wav", ".mp3", ".ogg", ".flac", ".glb", ".gltf", ".stl", ".obj", ".3mf", ".step", ".stp",
                   ".ply", ".dxf", ".woff", ".woff2", ".ttf", ".otf"))
TEST_DIR = re.compile(r"(^|/)(tests?|__tests__|spec)/")
TEST_NAME = re.compile(r"(^test_|_test\.|\.test\.|\.spec\.)")


def is_test_file(path: str) -> bool:
    """A file of test cases by its name (test_x.py, x_test.go, x.test.mjs, x.spec.ts), not a helper or fixture beside them."""
    return bool(TEST_NAME.search(path.rsplit("/", 1)[-1].lower()))


def kind(path: str, code_ext: tuple[str, ...] = ()) -> str:
    name = path.rsplit("/", 1)[-1].lower()
    ext = "." + name.rsplit(".", 1)[-1] if "." in name else ""
    source = ext in SOURCE_EXTENSIONS or path.endswith(code_ext) if code_ext else ext in SOURCE_EXTENSIONS
    if source and (TEST_DIR.search(path) or TEST_NAME.search(name)):
        return "test"  # test code; goldens and fixtures under tests/ are data or media below
    if ext in MEDIA:
        return "media"
    if ext in DOCS or name in ("readme", "license", "changelog"):
        return "docs"
    if ext in SOURCE_EXTENSIONS or path.endswith(code_ext):
        return "code"
    return "data"
