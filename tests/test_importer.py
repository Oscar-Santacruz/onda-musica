"""Local PC preflight against copies of Onda's generated sample MP3."""
import base64
import contextlib
import io
import hashlib
import sys
from unittest.mock import patch
import json
import runpy
import shutil
import struct
import subprocess
import tempfile
import unittest
from pathlib import Path

from mutagen.id3 import APIC, ID3, TIT2, TPE1, TALB, TCON, TDRC, TBPM

# 16x16 black JPEG generated with ffmpeg, no external data.
JPEG = base64.b64decode(
    "/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYyLjI4LjEwMQD/2wBDAAgEBAQEBAUFBQUFBQYGBgYGBgYGBgYGBgYHBwcI"
    "CAgHBwcGBgcHCAgICAkJCQgICAgJCQoKCgwMCwsODg4RERT/xABLAAEBAAAAAAAAAAAAAAAAAAAACAEBAAAAAAAAAAAAAAAAAA"
    "AAABABAAAAAAAAAAAAAAAAAAAAABEBAAAAAAAAAAAAAAAAAAAAAP/AABEIABAAEAMBIgACEQADEQD/2gAMAwEAAhEDEQA/AJ/AB//Z"
)

ROOT = Path(__file__).resolve().parents[1]
app = runpy.run_path(str(ROOT / "public/importar-musica.py"))


class ServerTests(unittest.TestCase):
    def test_only_https_origin_without_path_or_credentials(self):
        self.assertEqual(app["server_origin"]("https://musica.example:8443/"), "https://musica.example:8443")
        for bad in ("", "http://musica.example", "https://musica.example/api", "https://a@musica.example",
                    "https://musica.example?destino=otro", "https://musica.example#algo"):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                app["server_origin"](bad)


@unittest.skipUnless((ROOT / "public/audio/0.mp3").is_file(), "Primero generá el audio de prueba")
class Preflight(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)

    def mp3(self, stem, title="", artist="", album="", genre=""):
        path = self.folder / (stem + ".mp3")
        shutil.copyfile(ROOT / "public/audio/0.mp3", path)
        tags = ID3(path)
        tags.clear()
        for frame, value in ((TIT2, title), (TPE1, artist), (TALB, album), (TCON, genre)):
            if value:
                tags.add(frame(encoding=3, text=value))
        tags.save(path)
        return path

    def test_year_and_tempo_from_id3(self):
        source = self.mp3("Grupo - Tema", "Tema", "Grupo")
        tags = ID3(source)
        tags.add(TDRC(encoding=3, text="2004"))
        tags.add(TBPM(encoding=3, text="96"))
        tags.save(source, v2_version=4)
        track = app["read_info"](source)[2]
        self.assertEqual((track["year"], track["bpm"]), (2004, 96))

    def upload(self, path):
        raw = path.read_bytes()
        record = app["read_info"](path)
        body = app["encode_batch"]([record])
        start = struct.unpack(">I", body[:4])[0] + 4
        item = json.loads(body[4:start])["tracks"][0]
        self.assertEqual(body[start:], raw)
        self.assertEqual(path.read_bytes(), raw)
        self.assertEqual(item["id"], "m%d-%s" % (len(raw), hashlib.sha256(raw).hexdigest()))
        self.assertFalse(set(item) - {"id","size","duration","title","artist","album","genre","cover"})
        return item

    def test_keep_genre_when_correcting_ad_tags(self):
        for genre in ("", "Folk latino", "A" * 75):
            item = self.upload(self.mp3("001 - Grupo - Amanecer", "Track 01", genre=genre))
            self.assertEqual((item["title"], item["genre"]), ("Amanecer", genre[:60]))

    def test_spam_or_missing_tags_recover_artist_and_song(self):
        for labels in [(), ("Publicidad musical Vol 1", "Descarga gratis", "Publicidad musical"),
                       ("Track 01", "Unknown artist", "Sin álbum"), ("ID - ID", "ID", "ID")]:
            item = self.upload(self.mp3("001 - Aurora - Amanecer - En vivo", *labels))
            self.assertEqual((item["title"], item["artist"], item["album"]),
                             ("Amanecer - En vivo", "Aurora", "Sin álbum"))


    def test_missing_title_or_conflicting_title_stays_local_on_real_run_or_preview(self):
        for args in [("Track 01",), ("ID - ID",), ("003",), ("001 - Grupo - Track 01",),
                     ("02 Selección Publicidad musical", "Publicidad musical"),
                     ("03 - Grupo - Amanecer", "Otra canción", "Grupo")]:
            path = self.mp3(*args)
            for flags in [[], ["--simular"]]:
                output, errors = io.StringIO(), io.StringIO()
                with patch.object(sys, "argv", ["app", str(path)] + flags), \
                     patch.dict(app["main"].__globals__, Importer=unittest.mock.Mock(side_effect=AssertionError("Se intentó conectar"))), \
                     contextlib.redirect_stdout(output), contextlib.redirect_stderr(errors):
                    app["main"]()
                report = json.loads(output.getvalue().splitlines()[-1])
                self.assertEqual((report["por_revisar"], report["pendientes"], report["subidos"]), (1,0,0))
                self.assertIn(path.name, errors.getvalue())
                self.assertIn("título", errors.getvalue().lower())

    def test_preserve_valid_tags_despite_cosmetic_variants(self):
        path = self.mp3("003 - Grupo - Amanecer", "Amanecér! (feat. Ana)", "GRUPO", "Sol")
        item = self.upload(path)
        self.assertEqual((item["title"], item["artist"], item["album"]), ("Amanecér! (feat. Ana)", "GRUPO","Sol"))
        self.assertEqual(self.upload(self.mp3("003", "1999","Prince"))["title"], "1999")

    def test_only_good_front_cover_sent_and_no_images_kept_in_preflight(self):
        for title, picture, want_cover in [
            ("Track 01", JPEG, True),
            ("Publicidad musical Vol 1", JPEG, False),
            ("Tema", b"not a jpeg", False)
        ]:
            path = self.mp3("001 - Grupo - Tema", title, "Grupo")
            tags = ID3(path)
            tags.add(APIC(mime="image/jpeg", desc="portada", type=3, data=picture))
            tags.save(path)
            record = app["read_info"](path)
            self.assertNotIn("cover",record[2])
            item = self.upload(path)
            self.assertEqual("cover" in item, want_cover)
            if want_cover:
                self.assertEqual(base64.b64decode(item["cover"]), picture)
                output = io.StringIO()
                with patch.object(sys, "argv", ["app", str(path), "--simular"]), contextlib.redirect_stdout(output):
                    app["main"]()
                totals=json.loads(output.getvalue().splitlines()[-1])
                self.assertEqual((totals["con_portada"],totals["corregidos"]), (1,1))

    @unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg es opcional para otras imágenes")
    def test_ffmpeg_produces_small_jpeg_without_uploading_the_image_source(self):
        path = self.mp3("Artista - Canción", "Canción", "Artista")
        png = subprocess.check_output(["ffmpeg","-nostdin","-loglevel","error","-f","lavfi",
                                       "-i","color=black:s=640x480","-frames:v","1","-vcodec","png",
                                       "-f","image2pipe","pipe:1"], timeout=10)
        tags = ID3(path)
        tags.add(APIC(mime="image/png", type=3, data=png))
        tags.save(path)
        with patch("shutil.which", return_value=None):
            self.assertNotIn("cover",self.upload(path))
        cover = self.upload(path)["cover"]
        self.assertLessEqual(len(cover),160000)
        self.assertTrue(base64.b64decode(cover).startswith(b"\xff\xd8\xff"))

    def test_batch_limits(self):
        records=[(None,None,{"size":s*1024*1024}) for s in [1]*13 + [47,1,49,1]]
        self.assertEqual([len(x) for x in app["batches"](records)], [12,2,1,1,1])
        with self.assertRaises(app["Paused"]):
            app["encode_batch"]([(None,None,{"title":"X" * (2*1024*1024)})])

    def test_do_not_mix_inconsistent_artist_or_recover_placeholder(self):
        item = self.upload(self.mp3("Otro - Tema ajeno", "Mi título", ""))
        self.assertEqual(item["artist"], "Artista desconocido")
        item = self.upload(self.mp3("Grupo - Amanecer", "Amanecer (Club Remix)", "Grupo"))
        self.assertEqual(item["title"], "Amanecer (Club Remix)")
        with self.assertRaises(app["Review"]):
            app["read_info"](self.mp3("Track 01 - Track 01", "Archivo 03", "Grupo"))

    def test_compilation_needs_a_real_name(self):
        ad = "Publicidad musical Vol. 1"
        with self.assertRaises(app["Review"]):
            app["read_info"](self.mp3("Selección Top (10)", ad, ad))
        item = self.upload(self.mp3("001 -  Artista - Título", ad, ad))
        self.assertEqual((item["artist"], item["title"]), ("Artista", "Título"))


if __name__ == "__main__":
    unittest.main()
