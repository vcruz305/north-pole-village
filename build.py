#!/usr/bin/env python3
"""Assemble src/* into the single self-contained index.html and syntax-check the module."""
import pathlib, subprocess, sys

here = pathlib.Path(__file__).resolve().parent
src = here / "src"
order = ["10_core.js", "20_village.js", "30_life.js", "40_app.js"]
head = (src / "00_head.html").read_text()
tail = (src / "99_tail.html").read_text()
js = "\n".join((src / f).read_text().rstrip() + "\n" for f in order)
out = head + js + tail
(here / "index.html").write_text(out)

check = here / "build" / "check.mjs"
check.parent.mkdir(exist_ok=True)
check.write_text(js)
res = subprocess.run(["node", "--check", str(check)], capture_output=True, text=True)
if res.returncode != 0:
    print(res.stdout + res.stderr)
    sys.exit(res.returncode)
print(f"index.html: {len(out.encode())} bytes, {out.count(chr(10))} lines; node --check OK")
