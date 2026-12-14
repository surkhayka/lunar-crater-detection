import glob
import json
from pathlib import Path

import cv2 as cv
import numpy as np

from backend.processing import proposals, register

cv.setNumThreads(2)


def run():
    rows = []
    for path in sorted(
        glob.glob("work/[0-9]*.json"),
        key=lambda p: -json.loads(Path(p).read_text())["diameter"],
    ):
        id = Path(path).stem
        m = json.loads(Path(path).read_text())
        a, b = [cv.imread(f"work/{id}-{im['id']}.png", 0) for im in m["images"]]
        try:
            a, q = register(a, b, 0.18)
        except ValueError as e:
            print(id, e)
            continue
        # Largest valid square near footprint center
        mask = ((a > 0) & (b > 0)).astype("uint8")
        dist = cv.distanceTransform(mask, cv.DIST_C, 3)
        y, x = np.indices(mask.shape)
        r = np.minimum(np.minimum(x, 1023 - x), np.minimum(y, 1023 - y))
        radius = np.minimum(np.minimum(dist, r), 400)
        v, u = np.unravel_index(
            (radius - 0.45 * np.hypot(x - 512, y - 512)).argmax(), r.shape
        )
        size = int(radius[v, u]) - 3
        if size < 100:
            continue
        a, b = [im[v - size : v + size, u - size : u + size] for im in (a, b)]
        try:
            points, _ = proposals(a, b)
        except ValueError:
            continue
        m.update(quality=q, points=points, origin=[int(u - size), int(v - size)])
        Path(f"work/r{id}.json").write_text(json.dumps(m))
        cv.imwrite(f"work/a{id}.png", a)
        cv.imwrite(f"work/b{id}.png", b)
        row = np.zeros((80, 80 * 10 + 60), np.uint8)
        cv.putText(row, id, (1, 47), 0, 0.7, 255)
        for j, p in enumerate(points[:5]):
            for k, im in enumerate((a, b)):
                x, y = p["x"], p["y"]
                start = 60 + 80 * (2 * j + k)
                row[:, start : start + 80] = im[y - 40 : y + 40, x - 40 : x + 40]
        rows.append(row)
    for i in range(0, len(rows), 14):
        cv.imwrite(f"work/review{i // 14}.png", np.vstack(rows[i : i + 14]))


if __name__ == "__main__":
    run()
