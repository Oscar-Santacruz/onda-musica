#!/usr/bin/env python3
"""Música | Importador de MP3 para PC. Python 3.9+ y mutagen.
Instalar con python -m pip install mutagen
Simular con python importar-musica.py --simular "D:\\Mi música"
Las portadas JPEG pequeñas no necesitan programas extra. Para convertir otras, usá ffmpeg.
Los archivos originales nunca se cambian. Los archivos nuevos y sus portadas se publican en el catálogo del servidor.
"""
import argparse
import base64
import shutil
import subprocess
import hashlib
import http.client
import json
import os
import random
import re
import unicodedata
import secrets
import struct
import sys
import time
import urllib.request
from urllib.parse import urlsplit
import urllib.error
import webbrowser
from pathlib import Path

MB = 1024 * 1024


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class Paused(Exception):
    pass


def fingerprint(f, size):
    # The browser uses exactly these three slices for large files.
    digest = hashlib.sha256()
    if size >= 32 * MB:
        step = 192 * 1024
        for offset in (0, size // 2, size - step):
            f.seek(offset)
            digest.update(f.read(step))
    else:
        for chunk in iter(lambda: f.read(MB), b""):
            digest.update(chunk)
    return "m%d-%s" % (size, digest.hexdigest())


AD = re.compile(r"\b(?:publicidad\s+musical|para pedidos|pedidos al|whatsapp|spotifydown|descarga gratis|www |https? )\b")
GENERIC = re.compile(r"((?:track|pista|faixa|audio|archivo|desconocid[ao]|unknown(?: artist| title| album)?"
                     r"|sin titulo|sin album|sin artista|artista desconocido|id|untitled|placeholder)(?: ?\d+)?"
                     r"|(?:cancion|musica|titulo|artista|album) ?\d+)(?: \1)*")


def normalized(value):
    plain = "".join(c for c in unicodedata.normalize("NFKD", value.casefold())
                    if not unicodedata.combining(c))
    return re.sub(r"[\W_]+", " ", plain).strip()


def label(value):
    value = str(value).replace("\0", " ").strip()
    key = normalized(value)
    if not key or AD.search(key) or GENERIC.fullmatch(key):
        return ""
    return value.encode("utf-16-le", "replace")[:480].decode("utf-16-le", "ignore").strip()


class Review(ValueError):
    pass


def comparable(value):
    plain = re.sub(r"[(\[][^()[\]]*\b(?:remix|mix)\s*[)\]]$", "", value, flags=re.I)
    key = re.sub(r"\s+(?:feat|ft|featuring)\b.*$", "", normalized(plain))
    key = re.sub(r"\s+(?:remix|mix|radio edit|en vivo|live|remaster(?:ed)?(?: \d+)?)$", "", key)
    return key.replace(" ", "")


def metadata(path, tags):
    title, artist, album = (label(tags.get(k, "")) for k in ("TIT2", "TPE1", "TALB"))
    stem = re.sub(r"^(?:\d{1,4}\s*[-.‒–—]\s+|\d{3}\s+)", "", path.stem).replace("_", " ")
    parts = re.split(r"\s+[-–—]\s+", stem, maxsplit=1)
    file_artist = label(parts[0]) if len(parts) == 2 else ""
    file_title = label(parts[-1])
    compilation = not artist and not file_artist and re.search(r"\(\s*\d+\s*\)$", stem)
    if not title and (not file_title or file_title.isdigit() or compilation):
        raise Review("No hay un título identificable.")
    if artist and file_artist and comparable(artist) == comparable(file_artist):
        if title and file_title and not file_title.isdigit() and comparable(title) != comparable(file_title):
            raise Review("El título del archivo no coincide con la etiqueta del mismo artista.")
    elif not title and artist and file_artist:
        raise Review("No se pudo asociar el título al artista de la etiqueta.")
    elif title and not artist and comparable(title) != comparable(file_title):
        file_artist = ""
    return {"title": title or file_title, "artist": artist or file_artist or "Artista desconocido",
            "album": album or "Sin álbum"}


def jpeg(data):
    return (len(data) <= 120000 and data.startswith(b"\xff\xd8\xff") and
            b"\xff\xda" in data and data.endswith(b"\xff\xd9"))


def read_cover(path):
    # Open only the current batch's covers. Never keep a library of JPEGs in RAM.
    from mutagen.id3 import ID3
    from mutagen import MutagenError
    try:
        pictures = ID3(path).getall("APIC")
    except (OSError, MutagenError, ValueError):
        return None
    for picture in sorted(pictures, key=lambda pic: pic.type != 3):
        data = picture.data
        if picture.type not in (0, 3) or len(data) > 12 * MB or AD.search(normalized(picture.desc)):
            continue
        if not jpeg(data):
            codec = ("mjpeg" if data.startswith(b"\xff\xd8\xff") else
                     "png" if data.startswith(b"\x89PNG\r\n\x1a\n") else
                     "webp" if data.startswith(b"RIFF") and data[8:12] == b"WEBP" else None)
            binary = shutil.which("ffmpeg") if codec else None
            if not binary:
                continue
            # A single embedded image via stdin only, never a URL or executable from tags.
            try:
                data = subprocess.run([
                    binary, "-nostdin", "-loglevel", "error", "-protocol_whitelist", "pipe",
                    "-f", "image2pipe", "-c:v", codec, "-max_pixels", "25000000", "-i", "pipe:0",
                    "-frames:v", "1", "-map_metadata", "-1", "-vf",
                    "scale=400:400:force_original_aspect_ratio=decrease", "-q:v", "5",
                    "-c:v", "mjpeg", "-f", "image2pipe", "pipe:1"
                ], input=data, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                    check=True, timeout=10).stdout
            except (OSError, subprocess.SubprocessError):
                continue
        if jpeg(data):
            return base64.b64encode(data).decode("ascii")
    return None


def read_info(path):
    from mutagen.mp3 import MP3
    before = path.stat()
    size = before.st_size
    if not 128 <= size <= 80 * MB:
        raise ValueError("Tamaño fuera del límite de 80 MB")
    mp = MP3(path)
    if not 0 < mp.info.length <= 86400:
        raise ValueError("Duración inválida")
    tags = mp.tags or {}
    track = metadata(path, tags)
    genre = str(tags.get("TCON", "")).replace("\0", " ").strip()
    track["genre"] = genre.encode("utf-16-le", "replace")[:120].decode("utf-16-le", "ignore").strip()
    labels = [str(tags.get(k, "")).strip() for k in ("TIT2", "TPE1", "TALB")]
    year = str(tags.get("TDRC", tags.get("TYER", ""))).strip()[:4]
    if year.isascii() and year.isdigit() and len(year) == 4:
        track["year"] = int(year)
    try:
        bpm = round(float(str(tags.get("TBPM", ""))))
        if 20 <= bpm <= 400:
            track["bpm"] = bpm
    except (ValueError, OverflowError):
        pass
    track["_fixed"] = labels != [track["title"], track["artist"], track["album"]]
    track["_image"] = bool(tags and tags.getall("APIC")) and not any(AD.search(normalized(v)) for v in labels)
    with path.open("rb") as f:
        track.update(id=fingerprint(f, size), size=size, duration=mp.info.length)
    return path, before.st_mtime_ns, track


def folders(roots):
    for root in roots:
        if root.is_file():
            if root.suffix.lower() == ".mp3":
                yield root
            continue
        def report(error):
            print("Carpeta inaccesible:", error.filename, file=sys.stderr)
        for current, dirs, names in os.walk(root, onerror=report, followlinks=False):
            dirs[:] = [d for d in sorted(dirs) if not (Path(current) / d).is_symlink()
                       and not getattr(Path(current) / d, "is_junction", lambda: False)()]
            for name in sorted(names):
                path = Path(current) / name
                if name.lower().endswith(".mp3") and not path.is_symlink():
                    yield path


def batches(records):
    pending, total = [], 0
    for record in records:
        size = record[2]["size"]
        if pending and (len(pending) >= 12 or total + size > 48 * MB):
            yield pending
            pending, total = [], 0
        pending.append(record)
        total += size
    if pending:
        yield pending


def encode_batch(records, totals=None):
    tracks = []
    for path, _, track in records:
        item = {k: v for k, v in track.items() if not k.startswith("_")}
        if track.get("_image"):
            cover = read_cover(path)
            if cover:
                item["cover"] = cover
                if totals is not None:
                    totals["con_portada"] += 1
        tracks.append(item)
    data = json.dumps({"tracks": tracks}, ensure_ascii=False,
                      separators=(",", ":")).encode("utf-8")
    if len(data) > 2 * MB:
        raise Paused("Las etiquetas del lote superan el límite de 2 MB.")
    result = bytearray(struct.pack(">I", len(data)))
    result.extend(data)
    for path, mtime, track in records:
        old_size = len(result)
        with path.open("rb") as f:
            for chunk in iter(lambda: f.read(MB), b""):
                result.extend(chunk)
                if len(result) - old_size > track["size"]:
                    raise Paused("Se modificó un MP3 durante la carga. Repetí la importación.")
        if len(result) - old_size != track["size"] or path.stat().st_mtime_ns != mtime:
            raise Paused("Se modificó un MP3 durante la carga. Repetí la importación.")
    return result


def server_origin(value):
    url = urlsplit(value)
    if (url.scheme != "https" or not url.hostname or url.username is not None
            or url.path not in ("", "/") or url.query or url.fragment
            or not re.fullmatch(r"https://[a-zA-Z0-9.-]+(?::[0-9]{1,5})?/?", value)
            or url.port == 0):
        raise ValueError("Indica solo el origen HTTPS de tu propia instancia.")
    return "https://" + url.netloc


class Importer:
    def __init__(self, base):
        self.base = server_origin(base)
        self.key = secrets.token_hex(32)
        self.opener = urllib.request.build_opener(NoRedirect)

    def request(self, action, data, pairing=False):
        payload = data if not action else json.dumps(data).encode("utf-8")
        kind = "application/json" if action else "application/vnd.musica.batch"
        for n in range(5):
            wait = 2 ** (n + 1) + random.random()
            try:
                req = urllib.request.Request(self.base + "/api/import" + action, method="POST",
                    data=payload, headers={"Content-Type": kind, "X-Music-Upload": self.key, "X-Onda": "1"})
                with self.opener.open(req, timeout=480) as response:
                    return json.loads(response.read(512 * 1024))
            except urllib.error.HTTPError as exc:
                if exc.code == 401 and pairing:
                    return None
                if exc.code not in (408, 429, 500, 502, 503, 504):
                    raise Paused("HTTP %s. Verificá la autorización y la carpeta." % exc.code) from None
                seconds = exc.headers.get("Retry-After", "")
                if seconds.isdigit():
                    wait = max(wait, min(60, int(seconds)))
            except (OSError, http.client.HTTPException, ValueError):
                pass
            if n < 4:
                print("Conexión interrumpida o servidor ocupado. Reintento en %d s." % wait, flush=True)
                time.sleep(wait)
        raise Paused("El servidor no respondió. Volvé a ejecutar el importador para continuar.")

    def authorize(self, manual):
        digest = hashlib.sha256(self.key.encode("ascii")).hexdigest()
        url = self.base + "/?importar=pc#" + digest
        print("Autorizá esta importación en Música. Verificá el código", digest[:8].upper(), flush=True)
        if manual or not webbrowser.open(url):
            print("Abrí este enlace en tu propia cuenta. No lo publiques.", url, flush=True)
        for delay in [2, 3, 5] + [8] * 74:
            time.sleep(delay)
            if self.request("/check", {"ids": []}, pairing=True) == {"existing": []}:
                return
        raise Paused("Venció la espera de autorización. Iniciá nuevamente.")


def transfer(records, client, totals):
    missing = []
    for start in range(0, len(records), 80):
        group = records[start:start+80]
        present = set(client.request("/check", {"ids": [t["id"] for _, _, t in group]})["existing"])
        missing.extend(r for r in group if r[2]["id"] not in present)
        totals["duplicados"] += len(present)
        if start+80 < len(records):
            time.sleep(.4)
    for i, batch in enumerate(batches(missing), 1):
        if i > 1:
            time.sleep(1)
        print("Lote %d · %d MP3" % (i, len(batch)), flush=True)
        result = client.request("", encode_batch(batch, totals))
        sent = set(result["inserted"])
        rejected = set(result["rejected"])
        existing = set(result["duplicates"])
        ids = {r[2]["id"] for r in batch}
        if sent | rejected | existing != ids:
            raise Paused("Respuesta incompleta. Volvé a iniciar para verificar el lote.")
        totals["subidos"] += len(sent)
        totals["duplicados"] += len(existing)
        totals["errores"] += len(rejected)
        for path, _, t in batch:
            if t["id"] in sent:
                totals["bytes"] += t["size"]
            if t["id"] in rejected:
                print("MP3 rechazado:", path, file=sys.stderr)
        print("Confirmados hasta ahora:", totals["subidos"], flush=True)
    for start in range(0, len(missing), 80):
        group = missing[start:start+80]
        ids = [r[2]["id"] for r in group]
        stored = set(client.request("/check", {"ids": ids})["existing"])
        totals["verificados"] += len(stored)
        if start + 80 < len(missing):
            time.sleep(.4)
    if totals["verificados"] < totals["subidos"]:
        raise Paused("No se pudo verificar toda la carga. Repetí la importación para comprobarla.")


def main():
    parser = argparse.ArgumentParser(description="Importar una carpeta de MP3 a Música")
    parser.add_argument("carpetas", nargs="+", type=Path)
    parser.add_argument("--simular", action="store_true", help="Analizar la carpeta sin iniciar la carga")
    parser.add_argument("--sin-navegador", action="store_true", help="Mostrar el enlace para autorizar desde tu celular")
    parser.add_argument("--origen", type=server_origin, help="Origen HTTPS de tu instancia de Música")
    args = parser.parse_args()
    if any(not p.exists() for p in args.carpetas):
        parser.error("Revisá las rutas de las carpetas.")
    try:
        import mutagen.mp3
    except ImportError:
        parser.error("Instalá la dependencia con python -m pip install mutagen")
    totals = dict(encontrados=0, subidos=0, verificados=0, duplicados=0, por_revisar=0,
                  corregidos=0, con_portada=0, errores=0, bytes=0)
    seen, records = set(), []
    for path in folders(args.carpetas):
        totals["encontrados"] += 1
        try:
            record = read_info(path)
            tid = record[2]["id"]
            if tid in seen:
                totals["duplicados"] += 1
                continue
            seen.add(tid)
            totals["corregidos"] += int(record[2]["_fixed"])
            if args.simular and record[2]["_image"] and read_cover(path):
                totals["con_portada"] += 1
            records.append(record)
        except Review as exc:
            totals["por_revisar"] += 1
            print("Para revisar:", path, "·", str(exc), file=sys.stderr)
        except (OSError, ValueError, mutagen.MutagenError) as exc:
            totals["errores"] += 1
            print("No se pudo leer", path, str(exc), file=sys.stderr)
    interrupted = False
    if records and not args.simular:
        if not args.origen:
            parser.error("Para subir MP3, indicá --origen con la URL HTTPS de tu propia instancia.")
        print("Los MP3 nuevos y sus portadas serán públicos. Cualquiera podrá escuchar y guardar los archivos.", flush=True)
        client = Importer(args.origen)
        print(len(records), "MP3 únicos en esta PC.", flush=True)
        try:
            client.authorize(args.sin_navegador)
            transfer(records, client, totals)
        except (Paused, OSError, KeyboardInterrupt) as exc:
            interrupted = True
            print("Importación interrumpida.", str(exc), file=sys.stderr)
        finally:
            try:
                client.request("/finish", {})
            except (Paused, OSError, KeyboardInterrupt):
                print("Revisá el permiso de la PC en Importar música.", file=sys.stderr)
    totals["pendientes"] = totals["encontrados"]-totals["subidos"]-totals["duplicados"]-totals["errores"]-totals["por_revisar"]
    print(json.dumps(totals, ensure_ascii=False))
    return int(bool(interrupted or totals["errores"] or (not args.simular and totals["pendientes"])))


if __name__ == "__main__":
    sys.exit(main())
