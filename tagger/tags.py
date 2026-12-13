"""Reads and writes genre tags for the tagger. Needs mutagen (pip3 install --user mutagen).

    python3 tags.py scan ROOT              JSON list of albums (folders with audio) under ROOT
    python3 tags.py album ROOT DIR...      the same, for just these album folders
    python3 tags.py set ROOT GENRE DIR...  sets GENRE on every track in these album folders
    python3 tags.py cover ROOT DIR         the album's cover image, as raw bytes

DIR is relative to ROOT. Only the genre tag is ever written.
"""
import json, os, re, sys
import mutagen
from mutagen.id3 import ID3, TCON
from mutagen.mp4 import MP4

AUDIO = (".flac", ".m4a", ".mp3", ".aif", ".aiff", ".ogg")
SKIP = {"Radio"}  # top-level folders the tagger leaves alone
COVER_NAMES = ("cover", "folder", "front", "album")


def tracks(path):
    return sorted(
        os.path.join(path, f) for f in os.listdir(path)
        if f.lower().endswith(AUDIO) and not f.startswith(".")
    )


def get_genres(path):
    f = mutagen.File(path)
    if f is None or f.tags is None:
        return []
    if isinstance(f.tags, ID3):
        return [g for frame in f.tags.getall("TCON") for g in frame.genres]
    if isinstance(f, MP4):
        names = list(f.tags.get("\xa9gen", []))
        if not names and "gnre" in f.tags:  # old numeric genre
            from mutagen._constants import GENRES
            names = [GENRES[n - 1] for n in f.tags["gnre"] if 0 < n <= len(GENRES)]
        return names
    return list(f.tags.get("genre", []))


def set_genre(path, genre):
    f = mutagen.File(path)
    if f is None:
        raise ValueError("not an audio file: " + path)
    if f.tags is None:
        f.add_tags()
    if isinstance(f.tags, ID3):
        f.tags.delall("TCON")
        f.tags.add(TCON(encoding=3, text=[genre]))
        # Keep the file's ID3 version (mutagen would otherwise upgrade 2.3 to 2.4).
        f.save(v2_version=3 if f.tags.version[1] == 3 else 4)
        return
    elif isinstance(f, MP4):
        f.tags["\xa9gen"] = [genre]
        f.tags.pop("gnre", None)
    else:
        f.tags["genre"] = [genre]
    f.save()


def album(root, rel):
    path = os.path.join(root, rel)
    files = tracks(path)
    genres = set()
    for t in files:
        names = [g.strip() for g in get_genres(t)]
        names = [g for g in names if g and g.lower() != "no genre"]
        genres.add(names[0] if names else "")
    folder = os.path.basename(rel)
    m = re.match(r"^(\d{4}) - (.+)$", folder)
    return {
        "dir": rel,
        "artist": rel.split(os.sep)[0],
        "album": (m.group(2) if m else folder).replace("：", ":"),
        "year": m.group(1) if m else "",
        "tracks": len(files),
        "genres": sorted(genres),  # "" means a track with no genre
    }


def scan(root):
    out = []
    for dirpath, dirnames, filenames in os.walk(root):
        rel = os.path.relpath(dirpath, root)
        if rel == ".":
            dirnames[:] = [d for d in dirnames if d not in SKIP and not d.startswith(".")]
            continue
        dirnames[:] = [d for d in dirnames if not d.startswith(".")]
        if any(f.lower().endswith(AUDIO) and not f.startswith(".") for f in filenames):
            out.append(album(root, rel))
    return out


def cover(root, rel):
    path = os.path.join(root, rel)
    images = [f for f in os.listdir(path) if f.lower().endswith((".jpg", ".jpeg", ".png", ".webp")) and not f.startswith(".")]
    images.sort(key=lambda f: (not f.lower().startswith(COVER_NAMES), f))
    if images:
        with open(os.path.join(path, images[0]), "rb") as fh:
            return fh.read()
    for t in tracks(path):
        f = mutagen.File(t)
        if f is None or f.tags is None:
            continue
        if getattr(f, "pictures", None):  # FLAC
            return f.pictures[0].data
        if isinstance(f.tags, ID3):
            pics = f.tags.getall("APIC")
            if pics:
                return pics[0].data
        if isinstance(f, MP4) and f.tags.get("covr"):
            return bytes(f.tags["covr"][0])
    return b""


def inside(root, rel):
    # Refuse anything that isn't a folder under ROOT.
    full = os.path.realpath(os.path.join(root, rel))
    if not full.startswith(os.path.realpath(root) + os.sep) or not os.path.isdir(full):
        raise ValueError("not an album folder: " + rel)
    return rel


def main(argv):
    cmd, root = argv[1], argv[2]
    if cmd == "scan":
        print(json.dumps(scan(root)))
    elif cmd == "album":
        print(json.dumps([album(root, inside(root, d)) for d in argv[3:]]))
    elif cmd == "set":
        genre, dirs = argv[3], [inside(root, d) for d in argv[4:]]
        count = 0
        for d in dirs:
            for t in tracks(os.path.join(root, d)):
                set_genre(t, genre)
                count += 1
        print(json.dumps({"tracks": count}))
    elif cmd == "cover":
        sys.stdout.buffer.write(cover(root, inside(root, argv[3])))
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    main(sys.argv)
