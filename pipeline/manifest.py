#!/usr/bin/env python3
"""
Write manifest.json for a built pack: id, name, version, bbox, and per-file size + SHA-256.
The app verifies every checksum after download and before switching to a new pack.

Usage: python3 manifest.py <pack_dir> <region_id> <region_name> <minLon,minLat,maxLon,maxLat>
"""
import datetime
import gzip
import hashlib
import shutil
import json
import os
import sys

PACK_FILES = ("map.pmtiles", "search.sqlite", "route.graph")
# Served gzip-compressed when that saves at least 10% (tiles are already compressed inside).
MIN_SAVING = 0.10


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> None:
    pack_dir, region_id, region_name, bbox = sys.argv[1:5]
    files = []
    for name in PACK_FILES:
        path = os.path.join(pack_dir, name)
        entry = {"name": name, "size": os.path.getsize(path), "sha256": sha256(path)}
        gz = path + ".gz"
        with open(path, "rb") as src, open(gz, "wb") as raw:
            with gzip.GzipFile(fileobj=raw, mode="wb", compresslevel=6, mtime=0) as out:
                shutil.copyfileobj(src, out, 1 << 20)
        if os.path.getsize(gz) <= entry["size"] * (1 - MIN_SAVING):
            # The app downloads the .gz and unpacks it while saving; sha256 is of the unpacked file.
            entry["download"] = {"name": name + ".gz", "size": os.path.getsize(gz), "encoding": "gzip"}
        else:
            os.remove(gz)
        files.append(entry)
    manifest = {
        "formatVersion": 1,
        "id": region_id,
        "name": region_name,
        # Date + UTC time, so two builds on the same day still count as an update.
        "version": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "bbox": [float(v) for v in bbox.split(",")],
        "attribution": "© OpenStreetMap contributors",
        "files": files,
    }
    with open(os.path.join(pack_dir, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=2)
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
