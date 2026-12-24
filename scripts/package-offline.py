#!/usr/bin/env python3
"""Build gambit-chess-offline.zip — the whole game in one download.

Usage:
    python3 scripts/package-offline.py [output.zip]

The archive contains a single top-level folder (gambit-chess/) with
everything needed to play without internet: index.html, css/, js/, assets/
and the README. Tests, tooling and GitHub workflow files are left out.
"""
from __future__ import annotations

import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOP_LEVEL = ("index.html", "README.md", "css", "js", "assets")
IGNORED_NAMES = {".DS_Store", "Thumbs.db"}


def collect_files() -> list[Path]:
    files: list[Path] = []
    for name in TOP_LEVEL:
        path = ROOT / name
        if path.is_file():
            files.append(path)
        elif path.is_dir():
            files.extend(
                p for p in sorted(path.rglob("*")) if p.is_file() and p.name not in IGNORED_NAMES
            )
        else:
            raise SystemExit(f"Missing required file or folder: {name}")
    return files


def main() -> None:
    if len(sys.argv) > 1:
        output = Path(sys.argv[1]).expanduser().resolve()
    else:
        output = ROOT / "dist" / "gambit-chess-offline.zip"

    files = collect_files()
    output.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for file in files:
            arcname = "gambit-chess/" + file.relative_to(ROOT).as_posix()
            archive.write(file, arcname)

    size_kb = output.stat().st_size / 1024
    print(f"Built {output} — {len(files)} files, {size_kb:.1f} KB")


if __name__ == "__main__":
    main()
