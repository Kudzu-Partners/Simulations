#!/usr/bin/env python3
"""
The checks on the catalog that don't run any simulation code. CI runs this before
anything that does (see .github/workflows/quality-gate.yml).

1. Format: every jsons/*.json parses, carries the required fields and ships en and es.
2. Banned code: nothing in a payload that CONTRIBUTING.md and SECURITY.md rule out.
3. Generated files: manifest.json and sitemap.xml are what the build scripts write today.
   (seed_test.js does the same for supabase/seed.sql.)

A clean run is a tripwire, not a security review: code can be written to slip past a
pattern, so a person still reads the payload.

Usage:   python player/test/check_catalog.py          # the whole catalog
         python player/test/check_catalog.py 015 210  # format and banned code, these sims only
"""
import concurrent.futures
import json
import os
import re
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
PLAYER = os.path.dirname(HERE)
ROOT = os.path.dirname(PLAYER)
JSONS = os.path.join(ROOT, "jsons")
sys.path.insert(0, PLAYER)
sys.dont_write_bytecode = True   # no __pycache__ next to the published player
from build_manifest import translation_tables  # noqa: E402

TEXT_FIELDS = ("externalid", "name", "description", "category", "level", "view", "css", "js")
LEVELS = ("basic", "intermediate", "advanced")
LANGS = ("en", "es")

I = re.IGNORECASE
BANNED = [(why, re.compile(rx, flags)) for why, rx, flags in [
    ("network call", r"\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bsendBeacon\b"
                     r"|RTCPeerConnection\b|\bWebTransport\b|\bimportScripts\b", 0),
    ("worker", r"\bnew\s+(?:Shared)?Worker\b|\bserviceWorker\b", 0),
    ("string turned into code", r"(?<![\w.$])eval\s*\(|\b(?:window|globalThis|self)\s*\.\s*eval\b|\bnew\s+Function\b"
                                r"|(?<![\w.$])Function\s*\(|\bimport\s*\(|\bset(?:Timeout|Interval)\s*\(\s*[\"'`]", 0),
    ("storage or cookies", r"\b(?:localStorage|sessionStorage|indexedDB)\b|\bdocument\s*\.\s*cookie\b", 0),
    ("access to the host page", r"\b(?:window|self|globalThis)\s*\.\s*(?:parent|top|opener)\b"
                                r"|(?<![\w.$-])(?:parent|top|opener)\s*\.\s*(?:postMessage|location|document|frames)\b"
                                r"|\bpostMessage\s*\(", 0),
    ("navigation", r"\b(?:window|document|self|globalThis)\s*\.\s*location\b"
                   r"|(?<![\w.$])location\s*(?:\.\s*(?:href|assign|replace)\b|=(?!=))|\bwindow\s*\.\s*open\s*\(", 0),
    ("remote resource or outside link", r"\b(?:src|srcset|action|data|poster)\s*=\s*\\?[\"']?\s*(?:https?:)?//"
                                        r"|\bhref\s*=\s*\\?[\"']?\s*(?:https?:)?//(?!(?:[\w-]+\.)*eurekasimulations\.com(?![\w.-]))"
                                        r"|url\(\s*[\"']?\s*(?:https?:)?//|@import\b|@font-face\b", I),
    ("embedded page or script tag", r"<(?:iframe|frame|object|embed|base|link|script|meta)\b|\bsrcdoc\b"
                                    r"|createElement\s*\(\s*[\"'`](?:iframe|frame|object|embed|base|link|script|meta)\b", I),
    ("credential field", r"type\s*=\s*\\?[\"']?password\b|autocomplete\s*=\s*\\?[\"']?(?:cc-|current-password|new-password)", I),
]]


def reject_constant(name):
    raise ValueError(f"{name} is not valid JSON")   # Python accepts NaN, browsers don't


def check_format(stem, d):
    if not isinstance(d, dict):
        return ["not a JSON object"]
    out = [f"missing or empty: {k}" for k in TEXT_FIELDS if not (isinstance(d.get(k), str) and d[k].strip())]
    if out:
        return out
    if d["externalid"] != stem:
        out.append(f"externalid is {d['externalid']!r}, the file name says {stem!r}")
    if not re.fullmatch(r"[0-9]{3,5}", stem):
        out.append("externalid must be 3 to 5 digits (supabase/migrations checks the same)")
    if d["level"].strip().lower() not in LEVELS:
        out.append(f"level is {d['level']!r}, expected one of {', '.join(LEVELS)}")
    if type(d.get("max_periods")) is not int or d["max_periods"] < 1:
        out.append("max_periods must be a whole number, 1 or more")
    if "USF.SimulationAdapter" not in d["js"]:
        out.append("js has no class extending USF.SimulationAdapter")
    if not re.search(r"\bid\s*=\s*[\"']nextPeriodBtn[\"']", d["view"]):
        out.append("view has no #nextPeriodBtn")
    missing = [l for l in LANGS if l not in translation_tables(d["js"])]
    if missing:
        out.append(f"getTranslations() lacks {', '.join(missing)}")
    return out


def check_banned(d):
    out = []
    for part in ("js", "view", "css"):
        for why, rx in BANNED:
            m = rx.search(d[part])
            if m:
                line = d[part].count("\n", 0, m.start()) + 1
                near = " ".join(d[part][max(0, m.start() - 30):m.end() + 30].split())
                out.append(f"{why} in {part}, line {line}: …{near}…")
    return out


def check_sim(stem):
    try:
        with open(os.path.join(JSONS, stem + ".json"), encoding="utf-8") as f:
            d = json.load(f, parse_constant=reject_constant)
    except (OSError, ValueError) as e:
        return [f"jsons/{stem}.json: {e}"]
    found = check_format(stem, d)
    if isinstance(d, dict) and all(isinstance(d.get(k), str) for k in ("js", "view", "css")):
        found += check_banned(d)
    return [f"jsons/{stem}.json: {p}" for p in found]


def run(script, *args):
    p = subprocess.run([sys.executable, script, *args], cwd=PLAYER, capture_output=True, text=True, encoding="utf-8",
                       env={**os.environ, "PYTHONIOENCODING": "utf-8"})
    if p.returncode:
        sys.exit(f"{script} failed:\n{p.stderr or p.stdout}")


def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def check_generated():
    out = []
    # the manifest's paths are relative to its own folder, so the fresh copy has to sit next to it
    fd, tmp = tempfile.mkstemp(prefix=".check-", suffix=".json", dir=PLAYER)
    os.close(fd)
    try:
        run("build_manifest.py", "--out", tmp)
        fresh, committed = json.loads(read(tmp)), json.loads(read(os.path.join(PLAYER, "manifest.json")))
        fresh.pop("generated"), committed.pop("generated", None)   # the build time always differs
        if fresh != committed:
            a, b = ({s["id"]: s for s in m["sims"]} for m in (fresh, committed))
            ids = sorted(i for i in a.keys() | b.keys() if a.get(i) != b.get(i))
            out.append("player/manifest.json is out of date" + (f" for {len(ids)} sims ({', '.join(ids[:10])})" if ids else "")
                       + ": run python build_manifest.py in player/")
        run("build_sitemap.py", "--manifest", tmp, "--out", tmp + ".xml")
        # lastmod comes from commit dates, which a commit can't know about itself
        pages = lambda path: re.sub(r"\s*<lastmod>[^<]*</lastmod>", "", read(path))
        if pages(tmp + ".xml") != pages(os.path.join(ROOT, "sitemap.xml")):
            out.append("sitemap.xml does not list the catalog's pages: run python build_sitemap.py in player/")
    finally:
        for f in (tmp, tmp + ".xml"):
            if os.path.exists(f):
                os.remove(f)
    return out


def main():
    only = sys.argv[1:]
    stems = only or sorted(f[:-5] for f in os.listdir(JSONS) if f.endswith(".json"))
    with concurrent.futures.ProcessPoolExecutor() as pool:   # 90 MB of source to scan
        problems = [p for found in pool.map(check_sim, stems, chunksize=16) for p in found]
    print(f"format and banned code: {len(stems)} simulations checked")
    if not only and not problems:   # the build skips files it can't read, so fix those first
        problems += check_generated()
        print("generated files: manifest.json and sitemap.xml checked")
    for p in problems:
        print("✘ " + p)
    print(f"\n{len(problems)} problem(s)" if problems else "\nall good")
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")   # Windows consoles default to a legacy code page
    main()
