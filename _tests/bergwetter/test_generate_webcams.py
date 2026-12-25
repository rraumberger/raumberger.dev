import contextlib
import importlib.util
import io
import json
import os
import socket
import sys
import unittest
import urllib.error

sys.dont_write_bytecode = True
PATH = os.path.join(os.path.dirname(__file__), "..", "..", "_tools", "generate-webcams.py")
spec = importlib.util.spec_from_file_location("generate_webcams", PATH)
gen = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gen)


def node(url, ident=1, **tags):
    return {"type": "node", "id": ident, "lat": 47.123456, "lon": 11.987654,
            "tags": {"contact:webcam": url, **{k.replace("__", ":"): v for k, v in tags.items()}}}


class Urls(unittest.TestCase):
    def test_splits_only_before_the_next_url(self):
        self.assertEqual(gen.split_urls("https://voyage.aprr.fr/x?poi=webcam;128"),
                         ["https://voyage.aprr.fr/x?poi=webcam;128"])
        self.assertEqual(gen.split_urls("https://a.example/1; http://a.example/2"),
                         ["https://a.example/1", "http://a.example/2"])

    def test_rejects_unusable_urls(self):
        for url in ["javascript:alert(1)", "www.selital.ch", "ftp://a.example/x", "http://193.77.49.122/",
                    "http://cam.example/v?userName=a&password=b", "https://user:pw@cam.example/"]:
            self.assertIsNone(gen.normalise_url(url), url)

    def test_links_the_foto_webcam_page(self):
        page = "https://www.foto-webcam.eu/webcam/name/"
        for url in [page + "current/1920.jpg", page[:-1], "http://www.foto-webcam.eu/webcam/name/"]:
            self.assertEqual(gen.normalise_url(url), page)


class Values(unittest.TestCase):
    def test_direction(self):
        cases = {"180": 180, "360": 0, "-90": 270, "NW": 315, "ENE": 68, "0 - 360": "all", "0-360": "all",
                 "90-180": 135, "350-30": 10, "240 - 120": "all", "N;NE;E;SE;S;SW;W;NW": "all",
                 "90;270": None, "both": None, "2010": None, "": None, None: None}
        for value, expected in cases.items():
            self.assertEqual(gen.parse_direction(value), expected, value)

    def test_name(self):
        self.assertEqual(gen.clean_name("  Webcam  Eng "), "Eng")
        self.assertEqual(gen.clean_name("Webcam"), "Webcam")
        self.assertEqual(gen.clean_name("Webcamstation"), "Webcamstation")
        self.assertIsNone(gen.clean_name(None))


class Filtering(unittest.TestCase):
    def urls(self, *elements):
        return [row[2] for row in gen.cameras_from(list(elements))]

    def test_drops_stations_and_road_and_private_cameras(self):
        self.assertEqual(self.urls(
            node("https://a.example/1", man_made="monitoring_station"),
            node("https://a.example/2", surveillance="traffic"),
            node("https://a.example/3", surveillance__zone="parking"),
            node("https://a.example/4", surveillance="private"),
            node("https://webcams.tirol.gv.at/b179/aktuell/cam1.jpg"),
            node("https://www.asfinag.at/x")), [])

    def test_keeps_scenic_platforms_and_atm_tags(self):
        kept = ["https://a.example/1", "https://x.panomax.com/parkplatz"]
        self.assertEqual(self.urls(node(kept[0], surveillance__zone="atm"),
                                   node(kept[1], surveillance__zone="parking")), kept)

    def test_merges_duplicates_and_keeps_the_described_one(self):
        rows = gen.cameras_from([
            node("https://www.foto-webcam.eu/webcam/n/current/1920.jpg", 1),
            node("https://www.foto-webcam.eu/webcam/n/", 2, name="Webcam Nock", camera__direction="90")])
        self.assertEqual(rows, [[47.1235, 11.9877, "https://www.foto-webcam.eu/webcam/n/", "Nock", 90]])

    def test_uses_the_center_of_ways(self):
        way = {"type": "way", "id": 1, "center": {"lat": 1, "lon": 2}, "tags": {"contact:webcam": "https://a.example/"}}
        self.assertEqual(gen.cameras_from([way])[0][:2], [1, 2])

    def test_output_is_json_with_one_camera_per_line(self):
        rows = [[1, 2, "https://a.example/1", "Ä", None], [1, 2, "https://a.example/2", None, "all"]]
        text = gen.render(rows, "2026-01-01")
        self.assertEqual(json.loads(text)["cameras"], rows)
        self.assertEqual(len(text.splitlines()), 4)


class Network(unittest.TestCase):
    def test_overpass_backs_off_exponentially(self):
        waits, calls = [], []

        def opener(request, timeout):
            calls.append(request)
            if len(calls) < 3:
                raise urllib.error.HTTPError(request.full_url, 504, "busy", {}, None)
            return io.BytesIO(b'{"elements":[]}')

        with contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(gen.fetch_overpass(opener, waits.append), {"elements": []})
        self.assertEqual(waits, [15, 30])

    def test_only_clear_failures_are_dead(self):
        def raising(error):
            def opener(request, timeout):
                raise error
            return opener

        def status(code):
            return raising(urllib.error.HTTPError("u", code, "x", {}, None))

        url = "https://a.example/ü"
        for code in (404, 410):
            self.assertEqual(gen.dead_reason(url, status(code)), str(code))
        for code in (403, 429, 500, 503):
            self.assertIsNone(gen.dead_reason(url, status(code)))
        self.assertEqual(gen.dead_reason(url, raising(urllib.error.URLError(
            socket.gaierror(socket.EAI_NONAME, "no")))), "unknown host")
        self.assertIsNone(gen.dead_reason(url, raising(urllib.error.URLError(
            socket.gaierror(socket.EAI_AGAIN, "later")))))
        self.assertIsNone(gen.dead_reason(url, raising(TimeoutError())))

    def test_check_removes_dead_cameras(self):
        rows = [[1, 2, "https://a.example/1", None, None], [1, 2, "https://a.example/2", None, None]]
        kept, dead = gen.check(rows, pause=0, probe=lambda url: "404" if url.endswith("2") else None)
        self.assertEqual((kept, dead), (rows[:1], {rows[1][2]: "404"}))


if __name__ == "__main__":
    unittest.main()
