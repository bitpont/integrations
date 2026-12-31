"""Build the portable examples from tracked sources only. Run at repository root."""
from pathlib import Path
import subprocess
import sys
import zipfile

root = Path(__file__).resolve().parents[1]
folder = root / "examples/hosted"
archive = root / "examples/Bitpont-Hosted-Examples.zip"
tracked = subprocess.check_output(
    ["git", "ls-files", "-z", "--", "examples/hosted"], cwd=root
).decode().strip("\0").split("\0")
paths = [root / name for name in tracked]
assert folder / "README.md" in paths
paths.append(root / "LICENSE")
files = {}
for path in paths:
    if path.is_symlink() or path.resolve() != path or not path.is_file():
        raise ValueError(f"Expected a regular file at {path}")
    rel = path.relative_to(folder).as_posix() if path.parent != root else path.name
    if rel != "LICENSE" and path.suffix not in {
        ".md", ".rs", ".dart", ".ipynb", ".cs", ".py", ".js", ".mjs", ".ts",
        ".php", ".html", ".grel", ".nu", ".yaml", ".json"
    }:
        raise ValueError(f"Review this file before packaging: {rel}")
    files["Bitpont-Hosted-Examples/" + rel] = path.read_bytes()

if sys.argv[1:] == ["--check"]:
    with zipfile.ZipFile(archive) as z:
        if sorted(z.namelist()) != sorted(files):
            raise ValueError("File list mismatch")
        for name, body in files.items():
            if z.read(name) != body or z.getinfo(name).external_attr >> 16 != 0o100644:
                raise ValueError(name)
elif not sys.argv[1:]:
    with zipfile.ZipFile(archive, "w") as z:
        for name, body in sorted(files.items()):
            item = zipfile.ZipInfo(name, (2026, 12, 31, 0, 0, 0))
            item.create_system = 3
            item.external_attr = 0o100644 << 16
            z.writestr(item, body, compress_type=zipfile.ZIP_DEFLATED)
else:
    raise SystemExit("Use no arguments to build or --check to compare")
print(len(files), "files including license")
