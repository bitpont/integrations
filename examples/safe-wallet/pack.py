"""Build a reproducible, self-contained Safe app from the local browser build."""
import argparse
import io
import json
from pathlib import Path
from zipfile import ZipFile, ZipInfo

HERE = Path(__file__).resolve().parent
DEST = HERE / "Bitpont-Safe-Wallet.zip"


def read(path):
    return path.read_text(encoding="utf-8").encode("utf-8")


def notices():
    parts = []
    for name in json.loads(read(HERE / "dist/packages.json")):
        folder = HERE / "node_modules" / name
        version = json.loads(read(folder / "package.json"))["version"]
        if name == "@safe-global/safe-apps-sdk":
            license_file = HERE / "SAFE-APPS-SDK-LICENSE.md"
        else:
            license_file = next(file for file in (folder / "LICENSE", folder / "LICENSE.md") if file.is_file())
        parts.append(f"{name} {version}\n\n".encode() + read(license_file).strip())
    return b"\n\n".join(parts) + b"\n"


def bundle(site=False):
    files = {path: read(HERE / path) for path in (
        "index.html", "style.css", "icon.svg",
        "manifest.json", "dist/app.js",
    )}
    if site:
        files["app.js"] = files.pop("dist/app.js")
    else:
        for path in ("README.md", "serve.mjs"):
            files[path] = read(HERE / path)
    files["LICENSE"] = read(HERE.parents[1] / "LICENSE")
    files["THIRD-PARTY-NOTICES.txt"] = notices()
    stream = io.BytesIO()
    with ZipFile(stream, "w") as archive:
        for path, content in sorted(files.items()):
            info = ZipInfo(path)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, content)
    return stream.getvalue()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--site", action="store_true", help="Package only the public static site and notices")
    args = parser.parse_args()
    data = bundle(args.site)
    if args.site:
        DEST = HERE / "dist" / "Bitpont-Safe-HTTPS.zip"
    if args.check:
        if data != DEST.read_bytes():
            raise SystemExit("Rebuild the Safe app and run pack.py to update the ZIP.")
        print("Safe Wallet ZIP matches the local build.")
    else:
        DEST.write_bytes(data)
        print(DEST.name)
