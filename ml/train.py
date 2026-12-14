"""Run on locally reviewed, registered LROC crops."""

import copy
import json
import random
import shutil
from pathlib import Path

import cv2 as cv
import numpy as np
import torch

from backend.processing import patch, proposals
from ml.model import network, scores

public = Path("frontend/public")
labels = json.loads(Path("data/labels.json").read_text())


def samples():
    sites = []
    batches = []
    seen = set()
    for key, (x, y, split) in labels.items():
        meta = json.loads(Path(f"work/r{key}.json").read_text())
        for obs in meta["images"]:
            assert obs["id"] not in seen
            seen.add(obs["id"])
        paths = [f"work/{p}{key}.png" for p in "ab"]
        a, b = [cv.imread(p, 0) for p in paths]
        points, stack = proposals(a, b)
        tolerance = max(3, meta["diameter"] / meta["scale"] / 2)
        hits = np.array([np.hypot(p["x"] - x, p["y"] - y) <= tolerance for p in points])
        batch = np.stack([patch(stack, p) for p in points])

        def mean(arr, p):
            return patch(arr[None], p)[0, 43:53, 43:53].mean()

        raw = cv.absdiff(a, b)
        ratio = np.abs(np.log((b.astype("f") + 8) / (a.astype("f") + 8)))
        methods = [[mean(arr, p) for p in points] for arr in [raw, ratio]] + [
            [p["strength"] for p in points]
        ]
        batches.append((split, torch.tensor(batch), torch.tensor(hits), methods))
        for i, path in enumerate(paths):
            shutil.copy(path, public / f"sites/{key}-{i}.png")
        meta.pop("points")
        meta.pop("origin")
        side = "Nearside" if abs(meta["lon"]) < 90 else "Farside"
        sites.append(
            dict(
                **meta,
                name=f"{side} · NAC {int(key):03d}",
                id=key,
                size=len(a),
                truth=[x, y],
                split=split,
            )
        )
    return sites, batches


def train(batches, seed):
    torch.manual_seed(seed)
    random.seed(seed)
    net = network()
    optimizer = torch.optim.AdamW(net.parameters(), lr=0.001)
    data = [(a, b) for split, a, b, _ in batches if split == "train"]
    X, Y = [torch.cat(v) for v in zip(*data)]
    criterion = torch.nn.BCEWithLogitsLoss(pos_weight=(~Y).sum() / Y.sum())
    best = -1
    for epoch in range(50):
        net.train()
        for idx in torch.randperm(len(X)).split(32):
            inputs = X[idx].rot90(random.randrange(4), [2, 3])
            if random.random() < 0.5:
                inputs = inputs.flip(3)
            inputs = inputs.roll((random.randint(-3, 3), random.randint(-3, 3)), (2, 3))
            optimizer.zero_grad()
            loss = criterion(net(inputs).flatten(), Y[idx].float())
            loss.backward()
            optimizer.step()
        net.eval()
        with torch.no_grad():
            val = [
                (net(a).flatten(), b)
                for split, a, b, _ in batches
                if split == "validation"
            ]
            predictions, truth = [torch.cat(col) for col in zip(*val)]
            ordered = truth[predictions.argsort(descending=True)].float()
            ap = float(
                (ordered.cumsum(0) / torch.arange(1, len(ordered) + 1) * ordered).sum()
                / ordered.sum()
            )
            objective = ap - 0.001 * float(criterion(predictions, truth.float()))
        if objective > best:
            best = objective
            state = copy.deepcopy(net.state_dict())
            last = epoch
        if epoch - last >= 7:
            break
    net.load_state_dict(state)
    print(seed, last, best, flush=True)
    return best, net


if __name__ == "__main__":
    torch.set_num_threads(4)
    sites, batches = samples()
    model = max(
        [train(batches, seed) for seed in [42, 43, 44]], key=lambda result: result[0]
    )[1]
    path = public / "impact.onnx"
    torch.onnx.export(
        model,
        torch.zeros(1, 4, 96, 96),
        str(path),
        input_names=["patch"],
        output_names=["logit"],
        dynamic_axes={"patch": {0: "batch"}, "logit": {0: "batch"}},
        opset_version=17,
        dynamo=False,
    )
    ranks = []
    for split, X, Y, methods in batches:
        predicted = scores(X.numpy(), path)
        np.testing.assert_allclose(
            predicted, model(X).flatten().sigmoid().detach().numpy() * 100, atol=0.01
        )
        if split == "test":
            ranks.append(
                [
                    int(np.where(Y.numpy()[np.argsort(-np.array(m))])[0][0]) + 1
                    if Y.any()
                    else np.inf
                    for m in methods + [predicted]
                ]
            )
    n = len(ranks)
    rows = [
        [name, f"{sum(r == 1)}/{n}", f"{sum(r <= 5)}/{n}", f"{np.mean(1 / r):.2f}"]
        for name, r in zip(
            ["Absolute difference", "Log ratio", "Local change", "CNN"],
            np.array(ranks).T,
        )
    ]
    print(rows)
    report = {
        "rows": rows,
        "summary": f"{len(sites)} visually selected LROC pairs, including {n} held-out sites. Each method ranks the same proposals. Top 1 and Top 5 count sites with a match at those ranks. Reciprocal rank rewards earlier hits.",
        "caveat": "Pilot experiment only. We reviewed candidate crops and marked visible changes near catalog locations. This favors conspicuous peaks. Unmarked patches are assumed negatives. The sample cannot establish discovery accuracy, false alarms per area or performance on arbitrary uploads.",
    }
    (public / "catalog.json").write_text(
        json.dumps({"sites": sites, "report": report}, indent=2)
    )
