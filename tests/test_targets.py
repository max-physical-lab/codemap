from codemap.targets import targets

FILES = {"space/runtime.py": "", "space/scene.py": "", "host/session/scripts.py": "", "host/session/run.py": "",
         "web/shared/a.js": "", "tests/jsfixture.py": ""}


def _repo(tmp_path, tests):
    for p, src in {**FILES, **tests}.items():
        f = tmp_path / p
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(src)
    return frozenset({**FILES, **tests})


def test_module_level_imports_decide_and_each_file_counts_once(tmp_path):
    src = ("from space.runtime import Space, SpaceError\n"
           "def test_x():\n    from host.session.scripts import A\n    from host.session.run import B\n    from host.session.run import C\n")
    files = _repo(tmp_path, {"tests/test_space.py": src})
    assert targets(tmp_path, ["tests/test_space.py"], files) == {"tests/test_space.py": "space"}


def test_nested_imports_count_when_the_module_level_names_no_repo_file(tmp_path):
    src = "import pytest\nfrom tests import jsfixture\ndef test_x():\n    from host.session.run import B\n"
    files = _repo(tmp_path, {"tests/test_run.py": src})
    assert targets(tmp_path, ["tests/test_run.py"], files) == {"tests/test_run.py": "host/session"}


def test_js_relative_imports_and_no_target_without_repo_imports(tmp_path):
    files = _repo(tmp_path, {"tests/a.test.mjs": 'import { f } from "../web/shared/a.js";\n', "tests/test_none.py": "import os\n"})
    assert targets(tmp_path, ["tests/a.test.mjs", "tests/test_none.py"], files) == {"tests/a.test.mjs": "web/shared"}
