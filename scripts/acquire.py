"""Approximate local east/north grids from LROC browse footprint corners."""

import json
import math
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np
import requests
import shapefile
from requests.adapters import HTTPAdapter

cache = Path("work/cache")
cache.mkdir(parents=True, exist_ok=True)
session = requests.Session()
session.mount("https://", HTTPAdapter(max_retries=2))


def fetch(name, url):
    p = cache / name
    if not p.exists():
        response = session.get(url, timeout=30)
        response.raise_for_status()
        p.write_bytes(response.content)
    return p


def crop(id, lat, lon):
    page = fetch(
        id,
        "https://data.lroc.im-ldi.com/lroc/view_lroc/LRO-L-LROC-3-CDR-V1.0/" + id + "C",
    ).read_text()
    fields = dict(re.findall(r"<td>([^<]+)</th>\s*<td>([^<]+)</td>", page))
    w, h = map(int, re.findall(r'"img(?:Width|Height)": (\d+)', page))
    url = "https://" + re.search(r'"imgPath".*?"(data[^"]+)"', page)[1]

    def corner(k):
        x = float(fields[k + " longitude"])
        y = float(fields[k + " latitude"])
        return [
            ((x - lon + 180) % 360 - 180) * math.cos(math.radians(lat)) * 30323,
            (lat - y) * 30323,
        ]

    corners = np.float32(
        [corner(k) for k in ["Upper left", "Upper right", "Lower right", "Lower left"]]
    )
    transform = cv2.getPerspectiveTransform(
        corners, np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    )
    x, y = transform[:2, 2]
    level = math.ceil(math.log2(max(w, h) / 256))
    start = sum(
        math.ceil((w // 2**i) / 256) * math.ceil((h // 2**i) / 256)
        for i in range(1, level + 1)
    )
    scale = float(fields["Scaled pixel width"])
    size = 5
    left, top = [
        max(0, min(math.ceil(limit / 256) - size, round(v / 256 - size / 2)))
        for v, limit in [(x, w), (y, h)]
    ]
    image = np.zeros((256 * size, 256 * size), np.uint8)

    def tile(index):
        j, i = divmod(index, size)
        a, b = i + left, j + top
        group = (start + b * math.ceil(w / 256) + a) // 256
        path = fetch(f"{id}-{a}-{b}.jpg", f"{url}/TileGroup{group}/{level}-{a}-{b}.jpg")
        arr = cv2.imread(str(path), 0)
        image[j * 256 : j * 256 + arr.shape[0], i * 256 : i * 256 + arr.shape[1]] = arr

    list(pool.map(tile, range(size * size)))
    transform[:2] -= np.outer([left * 256, top * 256], transform[2])
    return (
        image,
        transform,
        {
            "id": id,
            "date": fields["Start time"].split()[-1][:10],
            "scale": scale,
            "incidence": float(fields["Incidence angle"]),
        },
    )


def pair(row):
    lat, lon, b, a, d = row
    items = [crop(k, lat, lon) for k in [b, a]]
    scale = max(m["scale"] for _, _, m in items)
    matrix = np.array([[scale, 0, -512 * scale], [0, scale, -512 * scale], [0, 0, 1]])
    for im, t, m in items:
        patch = cv2.warpPerspective(
            im, t @ matrix, (1024, 1024), flags=cv2.WARP_INVERSE_MAP | cv2.INTER_LINEAR
        )
        cv2.imwrite(f"work/{row.oid}-{m['id']}.png", patch)
    Path(f"work/{row.oid}.json").write_text(
        json.dumps(
            {
                "lat": lat,
                "lon": lon,
                "diameter": d,
                "scale": scale,
                "images": [m for _, _, m in items],
            }
        )
    )


if __name__ == "__main__":
    url = "https://pds.lroc.im-ldi.com/data/LRO-L-LROC-5-RDR-V1.0/LROLRC_2001/EXTRAS/SHAPEFILE/GLOBAL_NEW_CRATERS/GLOBAL_NEW_CRATERS_180.ZIP"
    records = sorted(
        shapefile.Reader(str(fetch("sites.zip", url))).records(), key=lambda r: -r[-1]
    )
    with ThreadPoolExecutor(6) as pool:
        for row in records[: int(sys.argv[1])]:
            if Path(f"work/{row.oid}.json").exists():
                continue
            try:
                pair(row)
                print(row.oid, flush=True)
            except (
                requests.RequestException,
                ValueError,
                KeyError,
                OSError,
                cv2.error,
            ) as e:
                print(row.oid, str(e)[:200], flush=True)
