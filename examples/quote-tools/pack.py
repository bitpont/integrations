"""Rebuild the DeerFlow archive from the reviewed sources."""

from pathlib import Path
from zipfile import ZipFile, ZipInfo

BASE = Path(__file__).resolve().parent
ROOT = BASE / "bitpont-solana-quote"
ARCHIVE = ROOT.with_suffix(".skill")
FILES = {
    "SKILL.md": ROOT / "SKILL.md",
    "scripts/quote.py": ROOT / "scripts/quote.py",
    "LICENSE": BASE.parents[1] / "LICENSE",
}


if __name__ == "__main__":
    with ZipFile(ARCHIVE, "w") as archive:
        for name, path in FILES.items():
            entry = ZipInfo(f"{ROOT.name}/{name}")
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, path.read_text(encoding="utf-8").encode("utf-8"))
