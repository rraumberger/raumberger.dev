import contextlib
import importlib.util
import io
import json
import os
import sys
import tempfile
import unittest
import zipfile

sys.dont_write_bytecode = True
PATH = os.path.join(os.path.dirname(__file__), "..", "..", "_tools", "generate-volcanoes.py")
spec = importlib.util.spec_from_file_location("generate_volcanoes", PATH)
gen = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gen)


def line(ident, name, code="VLC", elevation="3000", dem="2900", cls="T", lat="1.0", lon="2.0", zone="Europe/Rome"):
    return "\t".join([str(ident), name, name, "", lat, lon, cls, code, "IT", "", "", "", "", "", "0",
                      elevation, dem, zone, "2026-01-01"]) + "\n"


def alternate(ident, language, name, preferred="", historic=""):
    return "\t".join(["9", str(ident), language, name, preferred, "", "", historic, "", ""]) + "\n"


class Values(unittest.TestCase):
    def test_elevation_else_terrain_model(self):
        self.assertEqual(gen.elevation_of("3344", "3291"), 3344)
        self.assertEqual(gen.elevation_of("", "3291"), 3291)
        self.assertEqual(gen.elevation_of("-48", "-50"), -48)
        for elevation, dem in [("", "-9999"), ("", "0"), ("", "-20"), ("0", ""), ("9999", ""), ("", "")]:
            self.assertIsNone(gen.elevation_of(elevation, dem), (elevation, dem))

    def test_latin_names_and_keys(self):
        self.assertTrue(gen.latin("Vésuve 2"))
        for name in ["富士山", "Этна", "123", ""]:
            self.assertFalse(gen.latin(name), name)
        self.assertEqual(gen.key("Fuji-san"), gen.key("fujisan"))
        self.assertEqual(gen.key("Ätna"), "atna")


class Selection(unittest.TestCase):
    def test_takes_volcanoes_extras_and_possible_twins(self):
        volcanoes, mountains = gen.select([
            line(1, "Etna"), line(2, "Etna", code="MT"), line(3, "Other", code="MT"),
            line(5809218, "Mount Saint Helens", code="MT", elevation="2078"), line(4, "Sea", code="VLSU"),
            line(6, "Etna", cls="P", code="PPL")])
        self.assertEqual([v["id"] for v in volcanoes], ["1", "5809218"])
        self.assertEqual([m["id"] for m in mountains], ["2"])
        self.assertEqual(volcanoes[1]["elevation"], 2549)  # corrected

    def test_alternate_names_preferred_first_without_junk(self):
        names = gen.alternates([
            alternate(1, "de", "Aetna"), alternate(1, "de", "Ätna", preferred="1"), alternate(1, "link", "https://a.example"),
            alternate(1, "ja", "エトナ"), alternate(1, "", "Old", historic="1"), alternate(2, "de", "Nein")], {"1"})
        self.assertEqual(names, {"1": [("de", "Ätna", True), ("de", "Aetna", False)]})

    def rows(self, volcano_lines, names=None):
        volcanoes, mountains = gen.select(volcano_lines)
        return gen.rows_from(volcanoes, mountains, names or {})

    def test_row_has_both_languages_and_deduplicated_other_names(self):
        rows, _ = self.rows([line(1, "Monte Etna", lat="37.75034", lon="14.99471")], {"1": [
            ("de", "Ätna", False), ("en", "Mount Etna", True), ("it", "Etna", False), ("", "etna", False),
            ("", "Monte Etna", False)]})
        self.assertEqual(rows, [["Monte Etna", "Ätna", "Mount Etna", ["Etna"], "IT", 37.7503, 14.9947, 3000, "Europe/Rome"]])

    def test_leaves_out_unusable_entries(self):
        rows, dropped = self.rows([
            line(1, "Submarine Volcano"), line(2, "Unnamed Volcano"), line(3, "Низ"), line(4, "A", elevation="", dem="-9999"),
            line(5, "B", zone="")])
        self.assertEqual(rows, [])
        self.assertEqual(dropped, {"no name": 2, "submarine": 1, "no elevation": 1, "no time zone": 1, "in the geocoder": 0})

    def test_leaves_out_what_the_geocoder_finds_as_a_mountain(self):
        both = [line(1, "Etna"), line(2, "Etna", code="MT", elevation="3010")]
        self.assertEqual(self.rows(both)[0], [])
        # Another height, another place, or a name only the volcano has: keep it.
        self.assertEqual(len(self.rows([both[0], line(2, "Etna", code="MT", elevation="2400")])[0]), 1)
        self.assertEqual(len(self.rows([both[0], line(2, "Etna", code="MT", lat="1.2")])[0]), 1)
        self.assertEqual(len(self.rows(both, {"1": [("de", "Ätnaberg", False)]})[0]), 1)


class Output(unittest.TestCase):
    ROW = ["Ä", None, None, [], "IT", 1.0, 2.0, 3000, "Europe/Rome"]

    def test_output_is_json_with_one_volcano_per_line(self):
        text = gen.render([self.ROW, self.ROW], "2026-01-01")
        self.assertEqual(json.loads(text)["volcanoes"], [self.ROW, self.ROW])
        self.assertIn("CC BY 4.0", json.loads(text)["license"])
        self.assertEqual(len(text.splitlines()), 4)

    def test_refuses_broken_lists(self):
        everything = [{"id": i} for i in gen.EXTRA]
        rows = [self.ROW] * gen.MIN_VOLCANOES
        self.assertIsNone(gen.plausibility(everything, rows, "x"))
        self.assertIn("only", gen.plausibility(everything, rows[1:], "x"))
        self.assertIn("EXTRA", gen.plausibility(everything[1:], rows, "x"))
        self.assertIn("bytes", gen.plausibility(everything, rows, "x" * (gen.MAX_BYTES + 1)))

    def test_reads_the_zips_and_keeps_the_old_file_if_implausible(self):
        with tempfile.TemporaryDirectory() as folder:
            paths = [os.path.join(folder, n) for n in ("all.zip", "alt.zip")]
            for path, member, content in zip(paths, ("allCountries.txt", "alternateNamesV2.txt"),
                                             (line(1, "Etna"), alternate(1, "de", "Ätna"))):
                with zipfile.ZipFile(path, "w") as archive:
                    archive.writestr(member, content)
            output = os.path.join(folder, "out.json")
            with open(output, "w") as handle:
                handle.write("old")
            with self.assertRaises(SystemExit), contextlib.redirect_stdout(io.StringIO()):
                gen.main(["--input", *paths, "--output", output])
            with open(output) as handle:
                self.assertEqual(handle.read(), "old")


if __name__ == "__main__":
    unittest.main()
