"""Writes the license texts of what the Android package ships, for Settings > Open-source licenses.

Run it after `nsh package --target android` when dependencies changed (Python 3.11+, no packages):

    python tools/licenses.py

It takes the crates that were compiled for the release build, so nothing that only other platforms or
tests use is in the list. Of a choice of licenses it takes the first in PREFERRED. It stops when a crate
has none it knows, or when a text is missing that it cannot fill in.
"""

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "target/aarch64-linux-android/runner/build"
OUT = ROOT / "ext/clashmate-core/data/licenses.json"
OWN = {"clashmate-core", "nsh-alarms", "nsh-save", "nsh-widget"}
# Its Java part is in every NSH package, also where the crate itself is not.
JAVA = {"rustls-platform-verifier-android"}

# How a text of each license is recognized, the preferred first.
PREFERRED = {
    "MIT": r"Permission is hereby granted, free of\s+charge, to any",
    "ISC": r"Permission to use, copy, modify, and(/or)? distribute this software",
    "BSD-3-Clause": r"Redistribution and use in source and binary forms[\s\S]*(endorse|promote)",
    "BSD-2-Clause": r"Redistribution and use in source and binary forms",
    "Zlib": r"This software is provided ['‘`\"]*as-is",
    "Apache-2.0": r"Apache License\s+Version 2\.0",
    "Unicode-3.0": r"UNICODE LICENSE V3",
    "BSL-1.0": r"Boost Software License",
    "Unlicense": r"This is free and unencumbered software",
    "CC0-1.0": r"CC0 1\.0 Universal",
    "CDLA-Permissive-2.0": r"Community Data License Agreement",
    "0BSD": r"Permission to use, copy, modify",
}
TITLES = {
    "MIT": "MIT License",
    "ISC": "ISC License",
    "BSD-3-Clause": "BSD 3-Clause License",
    "BSD-2-Clause": "BSD 2-Clause License",
    "Zlib": "zlib License",
    "Apache-2.0": "Apache License 2.0",
    "Unicode-3.0": "Unicode License 3.0",
    "BSL-1.0": "Boost Software License 1.0",
    "Unlicense": "The Unlicense",
    "CC0-1.0": "CC0 1.0 Universal",
    "CDLA-Permissive-2.0": "CDLA Permissive 2.0",
    "0BSD": "BSD Zero Clause License",
}
FILES = re.compile(r"^(licen[sc]e|copying|unlicense|notice|copyright)", re.I)


def needed(expression: str) -> list[str]:
    """The licenses to follow: every part joined by AND, of an OR the preferred one."""
    text = expression.replace("/", " OR ").replace("Apache-2.0 WITH LLVM-exception", "LLVM")
    tokens = re.findall(r"\(|\)|[^\s()]+", text)

    def either():
        options = [both()]
        while tokens and tokens[0] == "OR":
            tokens.pop(0)
            options.append(both())
        order = list(PREFERRED)
        known = [o for o in options if all(k in PREFERRED for k in o)]
        if not known:
            sys.exit(f"unknown license: {expression}")
        return min(known, key=lambda o: max(order.index(k) for k in o))

    def both():
        parts = one()
        while tokens and tokens[0] == "AND":
            tokens.pop(0)
            parts = parts + one()
        return parts

    def one():
        token = tokens.pop(0)
        if token != "(":
            return [token]
        inner = either()
        tokens.pop(0)
        return inner

    return list(dict.fromkeys(either()))


def texts(folder: Path) -> list[str]:
    """License files, those of C code that is compiled in too; not of tests, benchmarks and examples."""
    found = []
    for path in sorted(folder.rglob("*")):
        parts = [p.lower() for p in path.relative_to(folder).parts]
        if any(p in {"tests", "test", "benches", "examples", "fuzz", "node_modules", "docs", "doc"} for p in parts[:-1]):
            continue
        in_license_folder = len(parts) > 1 and parts[-2] in {"licenses", "license"}
        if path.is_file() and (FILES.match(path.name) or in_license_folder) and path.suffix.lower() not in {".rs", ".c", ".h", ".html"}:
            found.append(path.read_text("utf-8", errors="replace").replace("\r", "").strip("\n\ufeff "))
    return found


def features() -> str:
    """The NSH features of the newest build. The folder also keeps crates of older builds with other features."""
    builds = BUILD.glob("nsh-app-*-android/*/fingerprint/lib-*.json")
    newest = max(builds, key=lambda p: p.stat().st_mtime)
    return ",".join(json.loads(json.loads(newest.read_text("utf-8"))["features"]))


def main():
    built = {p.name for p in BUILD.iterdir()} | JAVA
    metadata = json.loads(
        subprocess.run(
            ["cargo", "metadata", "--offline", "--format-version", "1", "--filter-platform", "aarch64-linux-android"],
            cwd=ROOT / ".nsh/rust/android", capture_output=True, check=True,
        ).stdout
    )
    tree = subprocess.run(
        ["cargo", "tree", "--offline", "--target", "aarch64-linux-android", "-e", "normal,no-proc-macro", "--prefix", "none",
         "--format", "{p}", "--no-default-features", "--features", features()],
        cwd=ROOT / ".nsh/rust/android", capture_output=True, check=True, text=True, encoding="utf-8",
    ).stdout
    linked = {tuple(line.split()[:2]) for line in tree.splitlines() if line.strip()}
    pages: dict[str, dict[str, list[str]]] = {}
    count, filled = 0, []
    apache = None
    packages = []
    for p in sorted(metadata["packages"], key=lambda p: p["name"]):
        name = p["name"]
        if name not in built or name in OWN or name.startswith("nsh-app-") or name not in JAVA and (name, "v" + p["version"]) not in linked:
            continue
        if not p["license"]:
            sys.exit(f"{name} names no license")
        files = texts(Path(p["manifest_path"]).parent)
        packages.append((p, files))
        apache = apache or next((t for t in files if t.lstrip().startswith("Apache License") and "END OF TERMS" in t), None)
    for p, files in packages:
        count += 1
        label = f"{p['name']} {p['version'].split('+')[0]}"
        for kind in needed(p["license"]):
            matching = [t for t in files if re.search(PREFERRED[kind], t)]
            if not matching:
                filled.append(f"{label} ({kind})")
                if kind == "Apache-2.0":
                    matching = [apache]
                elif kind == "MIT":
                    who = ", ".join(re.sub(r"\s*<.*?>", "", a) for a in p["authors"]) or f"the {p['name']} authors"
                    matching = [MIT.replace("WHO", who)]
                else:
                    sys.exit(f"{label} has no {kind} text")
            for text in matching:
                pages.setdefault(kind, {}).setdefault(text, []).append(label)
        # Texts the crate has besides, such as a NOTICE, go with it.
        for text in files:
            kinds = [k for k in PREFERRED if re.search(PREFERRED[k], text)]
            if not kinds and re.search(r"copyright|public domain", text, re.I) and len(text) > 40:
                pages.setdefault("NOTICES", {}).setdefault(text, []).append(label)
    rust = MIT.replace("WHO", "The Rust Project Developers (see https://thanks.rust-lang.org)")
    pages["MIT"].setdefault(rust, []).append("Rust standard library")
    order = [*PREFERRED, "NOTICES"]
    result = [
        {
            "id": kind,
            "title": TITLES.get(kind, "Other notices"),
            "packages": len({n for names in pages[kind].values() for n in names}),
            "texts": [{"packages": ", ".join(dict.fromkeys(names)), "text": text} for text, names in pages[kind].items()],
        }
        for kind in order
        if kind in pages
    ]
    OUT.write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n", "utf-8", newline="\n")
    print(f"{count} packages, {OUT.stat().st_size // 1024} KB")
    for page in result:
        print(f"  {page['title']}: {page['packages']} packages, {len(page['texts'])} texts")
    print("filled in:", ", ".join(filled) or "none")


MIT = """MIT License

Copyright (c) WHO

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE."""

main()
