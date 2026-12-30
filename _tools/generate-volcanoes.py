#!/usr/bin/env python3
"""Generate bergwetter/volcanoes.json from the GeoNames dumps.

The geocoder of Open-Meteo has no entries with the feature code VLC, so the page brings its own.

    python3 _tools/generate-volcanoes.py                  # downloads about 625 MB to a temporary folder
    python3 _tools/generate-volcanoes.py --input allCountries.zip alternateNamesV2.zip

GeoNames (https://www.geonames.org/) is licensed under CC BY 4.0.
"""
import argparse
import io
import json
import math
import os
import shutil
import tempfile
import unicodedata
import urllib.request
import zipfile

OUTPUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "bergwetter", "volcanoes.json")
DUMPS = "https://download.geonames.org/export/dump/"
USER_AGENT = "volcano-list-generator/1.0"  # deliberately generic
MIN_VOLCANOES = 600  # fewer means a broken or partial dump; keep the old file
MAX_BYTES = 150_000
MIN_ELEVATION, MAX_ELEVATION = -450, 8900  # as in logic.js

# Volcanoes which GeoNames files as mountains or cones and which the geocoder does not find
# by their usual name: {geonameid: names to add}.
EXTRA = {
    "551376": ["Kazbek", "Mount Kazbek", "Kasbek"],
    "157452": ["Kilimanjaro", "Mount Kilimanjaro"],
    "5809218": ["Mount St. Helens"],
    "1629610": ["Rinjani", "Gunung Rinjani"],
    "1627837": ["Semeru", "Mount Semeru"],
    "1648047": ["Bromo", "Mount Bromo"],
    "3868156": ["Villarrica"],
}
# GeoNames' explicit height is that of the crater floor or plainly outdated: {geonameid: metres}.
ELEVATIONS = {
    "5809218": 2549,  # Mount St. Helens: 2078 in GeoNames, 2549 m according to USGS and Wikidata
}
# A mountain in the geocoder only stands for the volcano if it is about as high (Cotopaxi: 5315 and 5896 m).
SAME_HEIGHT_M = 50
MOUNTAIN_CODES = {"MT", "PK", "PKS", "MTS"}
# Pseudo languages of alternateNamesV2 which are not names.
NOT_NAMES = {"link", "wkdt", "post", "iata", "icao", "faac", "tcid", "unlc", "abbr", "phon", "piny", "fr_1793"}
SAME_MOUNTAIN_KM = 5


def key(name):
    """For comparing names: no case, accents, spaces or punctuation (like nameKey in logic.js)."""
    decomposed = unicodedata.normalize("NFD", name.casefold())
    return "".join(c for c in decomposed if c.isalnum())


def latin(name):
    letters = [c for c in name if c.isalpha()]
    return bool(letters) and all(unicodedata.name(c, "").startswith("LATIN") for c in letters)


def elevation_of(elevation, dem):
    """GeoNames "elevation", else "dem"; None if unusable, which includes volcanoes under water."""
    for text, explicit in ((elevation, True), (dem, False)):
        try:
            value = int(text)
        except ValueError:
            continue
        # The terrain model says 0 or less for the sea; a surveyed height below sea level is real (Dallol).
        if MIN_ELEVATION <= value <= MAX_ELEVATION and (value > 0 or (explicit and value < 0)):
            return value
    return None


def parse_row(line):
    c = line.rstrip("\n").split("\t")
    return {"id": c[0], "name": c[1], "lat": float(c[4]), "lon": float(c[5]), "class": c[6], "code": c[7],
            "country": c[8], "elevation": ELEVATIONS.get(c[0], elevation_of(c[15], c[16])), "zone": c[17]}


def select(lines):
    """(volcanoes, mountains with the name of one of them) from the lines of allCountries.txt."""
    volcanoes, mountains = [], []
    for line in lines:
        # Cheap test first: 13 million lines.
        if "\tT\t" not in line:
            continue
        row = parse_row(line)
        if row["class"] != "T":
            continue
        if row["code"] == "VLC" or row["id"] in EXTRA:
            volcanoes.append(row)
        elif row["code"] in MOUNTAIN_CODES:
            mountains.append(row)
    wanted = {key(v["name"]) for v in volcanoes}
    return volcanoes, [m for m in mountains if key(m["name"]) in wanted]


def alternates(lines, ids):
    """{geonameid: [(language, name, preferred)]} for the wanted ids, preferred names first."""
    found = {}
    for line in lines:
        c = line.rstrip("\n").split("\t")
        if c[1] not in ids:
            continue
        c += [""] * (8 - len(c))
        _, ident, language, name, preferred, short, colloquial, historic = c[:8]
        if language in NOT_NAMES or historic == "1" or not latin(name):
            continue
        found.setdefault(ident, []).append((language, name, preferred == "1", short == "1" or colloquial == "1"))
    for names in found.values():
        names.sort(key=lambda n: (not n[2], n[3]))  # stable: otherwise the file's order
    return {ident: [n[:3] for n in names] for ident, names in found.items()}


def distance_km(a, b):
    x = math.radians(b["lon"] - a["lon"]) * math.cos(math.radians((a["lat"] + b["lat"]) / 2))
    return 6371 * math.hypot(x, math.radians(b["lat"] - a["lat"]))


def in_geocoder(volcano, mountains, names):
    """True if a mountain of the same spot and height has every name of the volcano: the geocoder finds it then."""
    if volcano["id"] in EXTRA:
        return False
    keys = lambda row: {key(row["name"])} | {key(n[1]) for n in names.get(row["id"], [])}
    own = keys(volcano)
    return any(key(m["name"]) == key(volcano["name"]) and distance_km(volcano, m) <= SAME_MOUNTAIN_KM
               and m["elevation"] is not None and abs(m["elevation"] - volcano["elevation"]) <= SAME_HEIGHT_M
               and own <= keys(m) for m in mountains)


def row_of(volcano, names):
    """[name, german, english, other names, country, lat, lon, elevation, zone]"""
    name = volcano["name"]
    alternate = names.get(volcano["id"], [])
    german, english = (next((n for language, n, _ in alternate if language == code), None) for code in ("de", "en"))
    seen = {key(n) for n in (name, german, english) if n}
    others = []
    for other in EXTRA.get(volcano["id"], []) + [n[1] for n in alternate]:
        if key(other) not in seen:
            seen.add(key(other))
            others.append(other)
    return [name, german if german != name else None, english if english != name else None, others,
            volcano["country"], round(volcano["lat"], 4), round(volcano["lon"], 4), volcano["elevation"], volcano["zone"]]


def rows_from(volcanoes, mountains, names):
    """(rows sorted by name, counts of what was left out)"""
    dropped = {"no name": 0, "submarine": 0, "no elevation": 0, "no time zone": 0, "in the geocoder": 0}
    rows = []
    for v in volcanoes:
        lower = v["name"].casefold()
        if not latin(v["name"]) or "unnamed" in lower:
            dropped["no name"] += 1
        elif "submarine" in lower or "seamount" in lower:
            dropped["submarine"] += 1
        elif v["elevation"] is None:
            dropped["no elevation"] += 1
        elif not v["zone"]:
            dropped["no time zone"] += 1
        elif in_geocoder(v, mountains, names):
            dropped["in the geocoder"] += 1
        else:
            rows.append(row_of(v, names))
    return sorted(rows, key=lambda r: (key(r[0]), r[5], r[6])), dropped


def render(rows, date):
    head = {
        "source": "GeoNames, feature code VLC and a few further volcanoes",
        "attribution": "© GeoNames, https://www.geonames.org/ (filtered and shortened)",
        "license": "CC BY 4.0, https://creativecommons.org/licenses/by/4.0/",
        "date": date,
        "columns": ["name", "de", "en", "other", "country", "lat", "lon", "elevation", "zone"],
    }
    dump = lambda value: json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    return dump(head)[:-1] + ',"volcanoes":[\n' + ",\n".join(dump(row) for row in rows) + "\n]}\n"


def plausibility(volcanoes, rows, text):
    """Why the list must not be written, or None."""
    if len(rows) < MIN_VOLCANOES:
        return f"only {len(rows)} volcanoes"
    missing = sorted(set(EXTRA) - {v["id"] for v in volcanoes})
    if missing:
        return f"no entry for the ids {', '.join(missing)} of EXTRA"
    if len(text.encode()) > MAX_BYTES:
        return f"{len(text.encode())} bytes, more than {MAX_BYTES}: cut the other names"
    return None


def open_member(path, member):
    """(text stream, date) of a file in a dump; read from the zip, never unpacked."""
    archive = zipfile.ZipFile(path)
    info = archive.getinfo(member)
    return io.TextIOWrapper(archive.open(info), encoding="utf-8", newline="\n"), "%04d-%02d-%02d" % info.date_time[:3]


def download(name, folder):
    path = os.path.join(folder, name)
    request = urllib.request.Request(DUMPS + name, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=120) as response, open(path, "wb") as handle:
        shutil.copyfileobj(response, handle)
    return path


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--input", nargs=2, metavar=("ALLCOUNTRIES_ZIP", "ALTERNATENAMES_ZIP"),
                        help="already downloaded dumps")
    parser.add_argument("--output", default=OUTPUT)
    args = parser.parse_args(argv)

    with tempfile.TemporaryDirectory() as folder:
        countries, other = args.input or [download(n, folder) for n in ("allCountries.zip", "alternateNamesV2.zip")]
        stream, date = open_member(countries, "allCountries.txt")
        with stream:
            volcanoes, mountains = select(stream)
        stream, _ = open_member(other, "alternateNamesV2.txt")
        with stream:
            names = alternates(stream, {row["id"] for row in volcanoes + mountains})

    rows, dropped = rows_from(volcanoes, mountains, names)
    text = render(rows, date)
    print(f"{len(volcanoes)} volcanoes in the dump, left out: {dropped}")
    problem = plausibility(volcanoes, rows, text)
    if problem:
        raise SystemExit(f"{problem}; nothing written.")
    with open(args.output, "w", encoding="utf-8") as handle:
        handle.write(text)
    print(f"wrote {len(rows)} volcanoes, {len(text.encode())} bytes, data of {date}")


if __name__ == "__main__":
    main()
