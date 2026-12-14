"""Optional local API for Moontrace."""

import json
from io import BytesIO
from pathlib import Path

import cv2 as cv
import numpy as np
from fastapi import FastAPI, HTTPException, UploadFile
from fastapi.responses import Response
from PIL import Image, UnidentifiedImageError

from backend.processing import patch, proposals, register
from ml.model import scores

app = FastAPI(title="Moontrace")
public = Path(__file__).resolve().parents[1] / "frontend/public"


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/observations")
def observations():
    return json.loads((public / "catalog.json").read_text())["sites"]


@app.get("/api/model")
def metadata():
    return {
        "version": "pilot-1",
        "report": json.loads((public / "catalog.json").read_text())["report"],
    }


def decode(file):
    data = file.file.read(20 * 1024**2 + 1)
    if len(data) > 20 * 1024**2:
        raise ValueError("File exceeds 20 MB")
    with Image.open(BytesIO(data), formats=["JPEG", "PNG"]) as img:
        if min(img.size) < 128 or img.width * img.height > 16000000:
            raise ValueError("Invalid dimensions")
        img.thumbnail((2048, 2048))
        return np.asarray(img.convert("L"))


def aligned(before, after):
    try:
        a, b = decode(before), decode(after)
        if abs((a.shape[1] / a.shape[0]) / (b.shape[1] / b.shape[0]) - 1) > 0.03:
            raise ValueError("Different aspect ratios")
        result, quality = register(cv.resize(a, b.shape[::-1]), b)
        return result, b, quality
    except (
        ValueError,
        UnidentifiedImageError,
        Image.DecompressionBombError,
        OSError,
        cv.error,
    ) as err:
        raise HTTPException(422, "Images unreadable or comparison unreliable") from err


@app.post("/api/align")
def align(before: UploadFile, after: UploadFile):
    image, _, quality = aligned(before, after)
    return Response(
        cv.imencode(".png", image)[1].tobytes(),
        media_type="image/png",
        headers={"X-Registration-Error": str(quality["error"])},
    )


@app.post("/api/analyze")
def analyze(before: UploadFile, after: UploadFile):
    a, b, quality = aligned(before, after)
    try:
        points, stack = proposals(a, b)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    if points:
        batch = np.stack([patch(stack, p) for p in points])
        for p, score, image in zip(
            points, scores(batch, public / "impact.onnx"), batch
        ):
            p.update(score=float(score), masked=float(image[3].mean()))
        points.sort(key=lambda p: -p["score"])
    return {
        "quality": quality,
        "candidates": points,
        "width": b.shape[1],
        "height": b.shape[0],
    }
