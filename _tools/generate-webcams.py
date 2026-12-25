#!/usr/bin/env python3
"""Generate bergwetter/webcams.json from OpenStreetMap (tag contact:webcam).

    python3 _tools/generate-webcams.py --check                  # query Overpass
    python3 _tools/generate-webcams.py --input raw.json --check # use a saved Overpass response

The data is (c) OpenStreetMap contributors and stays under the ODbL.
Only the URLs found in OpenStreetMap are used, nothing is read from the camera sites
(--check only looks at the status code of each link).
"""
import argparse
import concurrent.futures
import ipaddress
import json
import os
import re
import socket
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

OUTPUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "bergwetter", "webcams.json")
OVERPASS = "https://overpass-api.de/api/interpreter"
QUERY = '[out:json][timeout:120];nwr["contact:webcam"](43.5,4.5,48.8,17);out tags center;'
USER_AGENT = "webcam-list-generator/1.0"  # deliberately generic
MIN_CAMERAS = 500  # fewer means a broken or partial response; keep the old file

# Road, traffic and air quality cameras, wind stations, and links that are not webcams.
DROP_HOSTS = {
    "webcams2.asfinag.at", "asfinag.at", "dyn2.verkehrsauskunft.at", "webcams.tirol.gv.at",
    "luft.tirol.gv.at", "m.hak.hr", "cro3-tmp.hac.hr", "drsc.si", "kamere.dars.si", "promet.si",
    "voyage.aprr.fr", "webcam.dir-est.fr", "webcams-dir.centre-est.developpement-durable.gouv.fr",
    "wcp.bayerninfo.de", "bayerninfo.de", "inforoute.alsace.eu", "autobrennero.it",
    "assets.cavspa.it", "wdkamera.gevi.ch", "serwis.fr", "land-oberoesterreich.gv.at",
    "viaggiareintrentino.it", "inforoutes06.fr", "itinisere.fr",
    "blickinsnest.de",  # bird nest
    "pioupiou.com", "balisemeteo.com", "openwindmap.org",
    "google.com", "flickr.com",
}
DROP_PATHS = {"tirol.gv.at": "/verkehr/"}
# Platforms for scenic cameras. Their OSM zone tags ("street", "parking", "traffic") are
# about where the camera stands, not about what it is for, so those tags are ignored.
SCENIC_HOSTS = ("foto-webcam.eu", "foto-webcam.org", "panomax.com", "roundshot.com",
                "feratel.com", "webcam-hd.com", "skaping.com")
DROP_ZONES = {"traffic", "parking", "street", "construction", "swimming_pool", "entrance",
              "object"}  # not "atm": mappers use it for plain mountain cameras

COMPASS = {name: i * 22.5 for i, name in enumerate(
    "N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW".split())}


def bare_host(url):
    host = (urllib.parse.urlsplit(url).hostname or "").lower()
    return host[4:] if host.startswith("www.") else host


def split_urls(value):
    """";" separates several URLs, but also occurs inside one."""
    return [part.strip() for part in re.split(r";\s*(?=https?:)", value, flags=re.I) if part.strip()]


def normalise_url(url):
    """The URL to link to, or None if it is unusable."""
    url = url.strip()
    try:
        parts = urllib.parse.urlsplit(url)
        host = parts.hostname
        parts.port  # raises on a malformed port
    except ValueError:
        return None
    if parts.scheme.lower() not in ("http", "https") or not host or "." not in host or re.search(r"\s", url):
        return None
    # Bare IP addresses are unstable private cameras; never publish logins.
    try:
        ipaddress.ip_address(host)
        return None
    except ValueError:
        pass
    if parts.username or parts.password or re.search(r"[?&](pass|password|pwd)=", url, re.I):
        return None
    if bare_host(url) in ("foto-webcam.eu", "foto-webcam.org"):
        # Link the camera page rather than the bare image.
        match = re.match(r"/webcam/([^/]+)", parts.path)
        if match:
            return f"https://{host}/webcam/{match.group(1)}/"
    return url


def url_key(url):
    parts = urllib.parse.urlsplit(url)
    return (bare_host(url), parts.port, parts.path.rstrip("/"), parts.query, parts.fragment)


def unwanted_tags(tags, url):
    host = bare_host(url)
    if tags.get("man_made") == "monitoring_station" or tags.get("disused:man_made"):
        return True
    if host in DROP_HOSTS or (host in DROP_PATHS and urllib.parse.urlsplit(url).path.startswith(DROP_PATHS[host])):
        return True
    if tags.get("surveillance") in ("private", "indoor") or tags.get("indoor") == "yes" \
            or tags.get("access") in ("private", "no"):
        return True
    if any(host == h or host.endswith("." + h) for h in SCENIC_HOSTS):
        return False
    return tags.get("surveillance") == "traffic" or tags.get("surveillance:zone") in DROP_ZONES


def parse_bearing(text):
    text = text.strip().upper()
    if text in COMPASS:
        return COMPASS[text]
    if re.fullmatch(r"-?\d+(\.\d+)?", text) and -360 <= float(text) <= 360:
        return float(text) % 360
    return None


def parse_direction(value):
    """Degrees (int), "all" for panoramas, or None if unknown or ambiguous."""
    if not value:
        return None
    value = value.strip()
    items = [v for v in re.split(r"[;,]", value) if v.strip()]
    if len(items) > 1:
        return "all" if len(items) >= 4 and all(parse_bearing(v) is not None for v in items) else None
    span = re.fullmatch(r"(\w+(?:\.\d+)?)\s*-\s*(\w+(?:\.\d+)?)", value)
    if span:
        start, end = parse_bearing(span.group(1)), parse_bearing(span.group(2))
        if start is None or end is None:
            return None
        # Clockwise from start to end; half the horizon or more counts as a panorama.
        sweep = (end - start) % 360
        if sweep == 0:
            sweep = 360 if span.group(1) != span.group(2) else 0
        return "all" if sweep >= 180 else round(start + sweep / 2) % 360
    bearing = parse_bearing(value)
    return None if bearing is None else round(bearing) % 360


def clean_name(value):
    if not value:
        return None
    name = " ".join(value.split(";")[0].split())
    shorter = re.sub(r"^(web|live)cam\b\s*[:\-–|]?\s*", "", name, flags=re.I)
    name = shorter if len(shorter) > 2 else name
    if len(name) > 70:
        name = name[:69].rstrip() + "…"
    return name or None


def cameras_from(elements):
    """Rows [lat, lon, url, name, direction], filtered, unique and sorted."""
    found = {}
    # Stable choice among duplicates: the best described element wins, then the lowest id.
    def rank(e):
        tags = e.get("tags", {})
        return (not tags.get("name"), not (tags.get("camera:direction") or tags.get("direction")),
                e.get("type", ""), e.get("id", 0))

    for element in sorted(elements, key=rank):
        tags = element.get("tags", {})
        position = element if "lat" in element else element.get("center", {})
        if "lat" not in position or "lon" not in position:
            continue
        direction = parse_direction(tags.get("camera:direction") or tags.get("direction"))
        if tags.get("camera:type") == "360":
            direction = "all"
        name = clean_name(tags.get("name") or tags.get("name:de"))
        urls = split_urls(tags.get("contact:webcam", ""))
        for raw in urls:
            url = normalise_url(raw)
            if url is None or unwanted_tags(tags, url):
                continue
            # One direction cannot describe several cameras.
            row = [round(position["lat"], 4), round(position["lon"], 4), url, name,
                   direction if len(urls) == 1 else None]
            found.setdefault(url_key(url), row)
    return sorted(found.values(), key=lambda row: (bare_host(row[2]), row[2]))


def render(cameras, date):
    head = {
        "source": "OpenStreetMap, tag contact:webcam",
        "attribution": "© OpenStreetMap-Mitwirkende, https://www.openstreetmap.org/copyright",
        "license": "ODbL 1.0, https://opendatacommons.org/licenses/odbl/1-0/",
        "date": date,
        "columns": ["lat", "lon", "url", "name", "direction"],
    }
    dump = lambda value: json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    rows = ",\n".join(dump(row) for row in cameras)
    return dump(head)[:-1] + ',"cameras":[\n' + rows + "\n]}\n"


def fetch_overpass(opener=urllib.request.urlopen, sleep=time.sleep, attempts=6):
    request = urllib.request.Request(OVERPASS, data=urllib.parse.urlencode({"data": QUERY}).encode(),
                                     headers={"User-Agent": USER_AGENT})
    for attempt in range(attempts):
        try:
            with opener(request, timeout=180) as response:
                data = json.load(response)
            # Overpass reports a query that ran out of time or memory with status 200.
            if "remark" in data:
                raise ValueError(data["remark"])
            return data
        except urllib.error.HTTPError as error:
            if error.code != 429 and error.code < 500:
                raise
            problem = error
        except (OSError, ValueError) as error:
            problem = error
        if attempt < attempts - 1:
            wait = 15 * 2 ** attempt
            print(f"Overpass: {problem}; retrying in {wait} s", file=sys.stderr)
            sleep(wait)
    raise SystemExit(f"Overpass failed {attempts} times: {problem}")


def dead_reason(url, opener=urllib.request.urlopen):
    """Why the link is certainly broken, or None. Doubtful cases count as working."""
    # Percent-encode what urllib cannot send, without touching existing escapes.
    safe = urllib.parse.quote(url.split("#")[0], safe=":/?&=%+,;@!$'()*[]~-._")
    try:
        # The response is closed right after the headers; the body is not downloaded.
        with opener(urllib.request.Request(safe, headers={"User-Agent": USER_AGENT}), timeout=20):
            return None
    except urllib.error.HTTPError as error:
        return str(error.code) if error.code in (404, 410) else None
    except urllib.error.URLError as error:
        unknown = (socket.EAI_NONAME, getattr(socket, "EAI_NODATA", socket.EAI_NONAME))
        if isinstance(error.reason, socket.gaierror) and error.reason.errno in unknown:
            return "unknown host"
        return None
    except Exception:  # timeouts, resets, odd servers
        return None


def check(cameras, pause=1.0, probe=dead_reason):
    """Returns (working cameras, {url: reason}). One request at a time per host."""
    hosts = {}
    for row in cameras:
        hosts.setdefault(bare_host(row[2]), []).append(row[2])

    def check_host(urls):
        dead = {}
        for i, url in enumerate(urls):
            if i:
                time.sleep(pause)
            reason = probe(url)
            if reason:
                dead[url] = reason
        return dead

    dead = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
        for result in pool.map(check_host, hosts.values()):
            dead.update(result)
    return [row for row in cameras if row[2] not in dead], dead


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--input", metavar="FILE", help="saved Overpass response instead of a query")
    parser.add_argument("--check", action="store_true", help="drop links that are certainly dead")
    parser.add_argument("--output", default=OUTPUT)
    args = parser.parse_args(argv)

    if args.input:
        with open(args.input, encoding="utf-8") as handle:
            data = json.load(handle)
    else:
        data = fetch_overpass()
    date = data["osm3s"]["timestamp_osm_base"][:10]
    cameras = cameras_from(data["elements"])
    print(f"{len(data['elements'])} elements, {len(cameras)} cameras after filtering")

    if args.check:
        total = len(cameras)
        cameras, dead = check(cameras)
        for url, reason in sorted(dead.items()):
            print(f"dropped ({reason}): {url}")
        print(f"--check dropped {len(dead)} of {total}")
        if len(dead) > total * 0.2:
            raise SystemExit("Too many failures, probably a network problem; nothing written.")

    if len(cameras) < MIN_CAMERAS:
        raise SystemExit(f"Only {len(cameras)} cameras; nothing written.")
    text = render(cameras, date)
    with open(args.output, "w", encoding="utf-8") as handle:
        handle.write(text)
    print(f"wrote {len(cameras)} cameras, {len(text.encode())} bytes, data of {date}")


if __name__ == "__main__":
    main()
