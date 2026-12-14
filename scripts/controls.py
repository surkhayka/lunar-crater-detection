"""Synthetic illumination controls on real before frames. No model fitting."""

import json
from pathlib import Path

import cv2 as cv
import numpy as np

from backend.processing import proposals

public = Path("frontend/public")
catalog = json.loads((public / "catalog.json").read_text())
outputs = []
for site in catalog["sites"]:
    image = cv.imread(str(public / ("sites/" + site["id"] + "-0.png")), 0)
    width = len(image)
    x = np.linspace(-1, 1, width)
    for name, gain in [
        ("Global", np.full(width, 0.8)),
        ("Gradient", 1 + 0.3 * x),
        ("Shadow edge", np.where(x < 0.15, 0.5, 1)),
    ]:
        after = np.uint8(np.clip(np.round(image * gain), 0, 255))
        points, _ = proposals(image, after)
        outputs.append({"site": site["id"], "control": name, "proposals": len(points)})
Path("data/controls.json").write_text(json.dumps(outputs, indent=2))
for name in ["Global", "Gradient", "Shadow edge"]:
    counts = [r["proposals"] for r in outputs if r["control"] == name]
    print(name, sum(v > 0 for v in counts), sum(counts))
