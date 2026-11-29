#!/usr/bin/env python3
"""Fetch The Rest Is History RSS feed and write episodes.json for the app.

Standard library only, so it runs on a bare GitHub Actions runner.

Usage:
    python scripts/build_feed.py                      # fetch live feed -> episodes.json
    python scripts/build_feed.py --input feed.xml     # parse a local file instead
    python scripts/build_feed.py --output out.json

Series grouping
---------------
Titles look like "725. The Death of Captain Cook: At World's End (Part 1)".
We pull out:
  number  -> 725
  part    -> 1   (from "(Part 1)", "Part 1", "part 1", "Pt. 2", "(Part II)")
  series  -> "The Death of Captain Cook"   (text before the first colon)
  subtitle-> "At World's End"
Episodes sharing a series name and released close together are grouped.
If the heuristic gets something wrong, fix it in overrides.json.
"""
from __future__ import annotations

import argparse
import email.utils
import html
import json
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

FEED_URL = "https://feeds.megaphone.fm/GLT4787413333"
ROOT = Path(__file__).resolve().parent.parent
ITUNES = "{http://www.itunes.com/dtds/podcast-1.0.dtd}"
CONTENT = "{http://purl.org/rss/1.0/modules/content/}"

# A new series starts if the gap since the previous part exceeds this.
MAX_GAP_DAYS = 90
DESC_MAX_CHARS = 900

ROMAN = {"i": 1, "ii": 2, "iii": 3, "iv": 4, "v": 5, "vi": 6, "vii": 7, "viii": 8, "ix": 9, "x": 10}

NUM_RE = re.compile(r"^\s*(\d{1,4})\s*[.:)\-]\s*")
PART_RE = re.compile(
    r"[\s,\-–—]*\(?\s*\b(?:part|pt\.?)\s*(\d{1,2}|[ivx]{1,4})\b\s*\)?\s*$",
    re.IGNORECASE,
)


# ---------------------------------------------------------------- parsing

def parse_title(raw: str) -> dict:
    """Split a raw episode title into number / series / subtitle / part."""
    title = " ".join(raw.split())  # collapse whitespace, trim
    number = None
    m = NUM_RE.match(title)
    if m:
        number = int(m.group(1))
        rest = title[m.end():]
    else:
        rest = title

    part = None
    pm = PART_RE.search(rest)
    if pm:
        token = pm.group(1).lower()
        part = int(token) if token.isdigit() else ROMAN.get(token)
        rest = rest[: pm.start()].strip()

    if ":" in rest:
        series, subtitle = rest.split(":", 1)
        series, subtitle = series.strip(), subtitle.strip()
    else:
        series, subtitle = rest.strip(), ""

    return {"number": number, "series": series, "subtitle": subtitle, "part": part, "clean": rest}


def series_key(name: str) -> str:
    s = name.lower().replace("&", "and")
    s = re.sub(r"[^a-z0-9]+", " ", s)
    return " ".join(s.split())


def parse_duration(value: str | None) -> int | None:
    if not value:
        return None
    value = value.strip()
    if value.isdigit():
        return int(value)
    try:
        parts = [int(float(p)) for p in value.split(":")]
    except ValueError:
        return None
    total = 0
    for p in parts:
        total = total * 60 + p
    return total


def clean_description(text: str | None) -> str:
    if not text:
        return ""
    text = re.sub(r"<br\s*/?>|</p>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", "", text)
    text = html.unescape(text)
    # Everything after the "_______" separator is promo / ad copy.
    text = re.split(r"_{4,}|\*The Rest Is History|Learn more about your ad choices", text)[0]
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n\s*\n+", "\n\n", text).strip()
    if len(text) > DESC_MAX_CHARS:
        text = text[:DESC_MAX_CHARS].rsplit(" ", 1)[0] + "…"
    return text


def text_of(item: ET.Element, tag: str) -> str | None:
    el = item.find(tag)
    return el.text if el is not None and el.text else None


def parse_feed(xml_bytes: bytes) -> tuple[dict, list[dict]]:
    root = ET.fromstring(xml_bytes)
    channel = root.find("channel")
    if channel is None:
        raise ValueError("No <channel> in feed")

    img_el = channel.find(f"{ITUNES}image")
    podcast = {
        "title": text_of(channel, "title") or "The Rest Is History",
        "image": img_el.get("href") if img_el is not None else None,
    }

    episodes = []
    for item in channel.findall("item"):
        enclosure = item.find("enclosure")
        url = enclosure.get("url") if enclosure is not None else None
        if not url:
            continue  # nothing to play
        raw_title = text_of(item, "title") or text_of(item, f"{ITUNES}title") or "Untitled"
        pub = text_of(item, "pubDate")
        try:
            date = email.utils.parsedate_to_datetime(pub).astimezone(timezone.utc) if pub else None
        except (TypeError, ValueError):
            date = None
        guid = text_of(item, "guid") or url
        ep_img = item.find(f"{ITUNES}image")
        info = parse_title(raw_title)
        if info["number"] is None:
            ep_tag = text_of(item, f"{ITUNES}episode")
            if ep_tag and ep_tag.strip().isdigit():
                info["number"] = int(ep_tag.strip())

        episodes.append({
            "id": guid.strip(),
            "title": " ".join(raw_title.split()),
            "n": info["number"],
            "seriesName": info["series"],
            "sub": info["subtitle"],
            "part": info["part"],
            "date": date.isoformat().replace("+00:00", "Z") if date else None,
            "dur": parse_duration(text_of(item, f"{ITUNES}duration")),
            "url": url,
            "img": ep_img.get("href") if ep_img is not None else None,
            "type": (text_of(item, f"{ITUNES}episodeType") or "full").strip(),
            "desc": clean_description(text_of(item, "description") or text_of(item, f"{CONTENT}encoded")),
        })
    return podcast, episodes


# ---------------------------------------------------------------- grouping

def _ts(ep: dict) -> float:
    if ep["date"]:
        return datetime.fromisoformat(ep["date"].replace("Z", "+00:00")).timestamp()
    return 0.0


def merge_renamed_parts(groups: list[list[dict]], never_group: set[str]) -> list[list[dict]]:
    """Join series whose parts were given different names.

    e.g. "248. Medieval Treason (Part 1)" + "249. Treason in Modern Britain (Part 2)",
    or   "295. The Rise of the Nazis (Part 1)" + "296. The Nazis: ... (Part 2)".
    Group B is appended to group A when B starts with part k+1 (k >= 1), A ends
    with part k, their episode numbers are consecutive and they're close in time.
    """
    groups = sorted(groups, key=lambda g: (_ts(g[0]), g[0]["n"] or 0))
    by_last_number: dict[int, list[dict]] = {}
    merged: list[list[dict]] = []
    for grp in groups:
        first = grp[0]
        prev = by_last_number.get(first["n"] - 1) if first["n"] is not None else None
        if (
            prev is not None
            and first["part"] is not None and first["part"] > 1
            and prev[-1]["part"] == first["part"] - 1
            and (_ts(first) - _ts(prev[-1])) / 86400 <= MAX_GAP_DAYS
            and first["_key"] not in never_group and prev[0]["_key"] not in never_group
        ):
            del by_last_number[prev[-1]["n"]]
            prev.extend(grp)
            target = prev
        else:
            merged.append(grp)
            target = grp
        if target[-1]["n"] is not None:
            by_last_number[target[-1]["n"]] = target
    return merged


def merge_same_name(groups: list[list[dict]], never_group: set[str]) -> list[list[dict]]:
    """Re-join same-named groups split by a gap in part numbers (e.g. Part 3 then Part 5)."""
    groups = sorted(groups, key=lambda g: (_ts(g[0]), g[0]["n"] or 0))
    last_by_key: dict[str, list[dict]] = {}
    merged: list[list[dict]] = []
    for grp in groups:
        first = grp[0]
        prev = last_by_key.get(first["_key"])
        if (
            prev is not None
            and first["_key"] not in never_group
            and first["part"] is not None and prev[-1]["part"] is not None
            and first["part"] > prev[-1]["part"] and first["part"] > 1
            and (_ts(first) - _ts(prev[-1])) / 86400 <= MAX_GAP_DAYS
        ):
            prev.extend(grp)
            target = prev
        else:
            merged.append(grp)
            target = grp
        last_by_key[target[-1]["_key"]] = target
    return merged


def group_series(episodes: list[dict], overrides: dict | None = None) -> list[dict]:
    """Assign ep['series'] ids and return the list of multi-episode series."""
    overrides = overrides or {}
    by_number = overrides.get("series_by_episode_number", {})
    for ep in episodes:
        forced = by_number.get(str(ep["n"])) if ep["n"] is not None else None
        if forced:
            ep["seriesName"] = forced
        ep["_key"] = series_key(ep["seriesName"])

    never_group = {series_key(s) for s in overrides.get("never_group", [])}
    ordered = sorted(episodes, key=lambda e: (_ts(e), e["n"] or 0))

    open_groups: dict[str, list[dict]] = {}
    groups: list[list[dict]] = []
    for ep in ordered:
        key = ep["_key"]
        grp = open_groups.get(key)
        start_new = grp is None or key in never_group or not key
        if grp and not start_new:
            last = grp[-1]
            gap_days = (_ts(ep) - _ts(last)) / 86400
            if gap_days > MAX_GAP_DAYS:
                start_new = True
            elif ep["part"] is not None and last["part"] is not None and ep["part"] != last["part"] + 1:
                start_new = True  # restarted or skipped; skips are re-joined in merge_same_name
            elif ep["part"] == 1:
                start_new = True
        if start_new:
            grp = [ep]
            groups.append(grp)
            open_groups[key] = grp
        else:
            grp.append(ep)

    groups = merge_renamed_parts(groups, never_group)
    groups = merge_same_name(groups, never_group)
    names_by_first = overrides.get("series_names", {})

    series = []
    used_ids: set[str] = set()
    for grp in groups:
        if len(grp) < 2:
            grp[0]["series"] = None
            continue
        first = grp[0]
        base = re.sub(r"\s+", "-", first["_key"]) or "series"
        sid = f"{base}-{first['n']}" if first["n"] is not None else base
        while sid in used_ids:
            sid += "x"
        used_ids.add(sid)
        # Fill in missing part numbers by release order.
        for i, ep in enumerate(grp, start=1):
            ep["series"] = sid
            if ep["part"] is None:
                ep["part"] = i
        series.append({
            "id": sid,
            "name": names_by_first.get(str(first["n"])) or first["seriesName"],
            "eps": [e["id"] for e in grp],
            "start": grp[0]["date"],
            "end": grp[-1]["date"],
            "img": first["img"],
            "dur": sum(e["dur"] or 0 for e in grp),
        })

    for ep in episodes:
        ep.pop("_key", None)
    series.sort(key=lambda s: s["end"] or "", reverse=True)
    return series


# ---------------------------------------------------------------- main

def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "trih-personal-app/1.0"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return resp.read()


def build(xml_bytes: bytes, overrides: dict | None = None) -> dict:
    podcast, episodes = parse_feed(xml_bytes)
    series = group_series(episodes, overrides)
    for ep in episodes:
        ep.pop("seriesName", None)
    episodes.sort(key=lambda e: e["date"] or "", reverse=True)
    return {
        "generated": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "podcast": podcast,
        "episodes": episodes,
        "series": series,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", help="Local RSS file (skip download)")
    ap.add_argument("--output", default=str(ROOT / "episodes.json"))
    ap.add_argument("--overrides", default=str(ROOT / "overrides.json"))
    args = ap.parse_args()

    xml_bytes = Path(args.input).read_bytes() if args.input else fetch(FEED_URL)
    ov_path = Path(args.overrides)
    overrides = json.loads(ov_path.read_text()) if ov_path.exists() else {}

    data = build(xml_bytes, overrides)
    if len(data["episodes"]) < 10 and not args.input:
        print("Refusing to write: feed returned suspiciously few episodes", file=sys.stderr)
        return 1

    out = Path(args.output)
    new_text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    # Avoid churning the file when only the timestamp would change.
    if out.exists():
        try:
            old = json.loads(out.read_text())
            if old.get("episodes") == data["episodes"] and old.get("series") == data["series"]:
                print(f"No changes ({len(data['episodes'])} episodes)")
                return 0
        except json.JSONDecodeError:
            pass
    out.write_text(new_text)
    print(f"Wrote {out.name}: {len(data['episodes'])} episodes, {len(data['series'])} series")
    return 0


if __name__ == "__main__":
    sys.exit(main())
