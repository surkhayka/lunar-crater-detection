"""Registration and candidate proposals. Coordinates use the later image grid."""

import cv2 as cv
import numpy as np


def register(before, after, minimum=0.6):
    detector = cv.SIFT_create(nfeatures=5000, contrastThreshold=0.012)
    (kp, a), (kq, b) = [detector.detectAndCompute(im, None) for im in (before, after)]
    if a is None or b is None or len(b) < 2:
        raise ValueError("Insufficient texture")
    matches = [
        u
        for u, v in cv.BFMatcher().knnMatch(a, b, k=2)
        if u.distance < 0.75 * v.distance
    ]
    if len(matches) < 40:
        raise ValueError("Too few common landmarks")
    src = np.float32([kp[m.queryIdx].pt for m in matches])
    dst = np.float32([kq[m.trainIdx].pt for m in matches])
    train = np.arange(len(src)) % 5 != 0
    matrix, inliers = cv.estimateAffine2D(
        src[train], dst[train], ransacReprojThreshold=2
    )
    if matrix is None or inliers.sum() < 30 or inliers.mean() < 0.4:
        raise ValueError("Unreliable landmark match")
    error = np.linalg.norm(
        cv.transform(src[~train, None], matrix)[:, 0] - dst[~train], axis=1
    )
    if np.median(error) > 1:
        raise ValueError("High registration error")
    result = cv.warpAffine(before, matrix, after.shape[::-1])
    overlap = ((result > 0) & (after > 0)).mean()
    if overlap < minimum:
        raise ValueError("Insufficient overlap")
    return result, {
        "error": float(np.median(error)),
        "overlap": float(overlap),
        "matches": int(inliers.sum()),
    }


def proposals(before, after):
    valid = cv.erode(
        ((before > 3) & (after > 3)).astype("uint8"), np.ones((9, 9), np.uint8)
    )
    if valid.mean() < 0.5:
        raise ValueError("Insufficient illuminated terrain")
    log = np.log((after.astype("f") + 8) / (before.astype("f") + 8))
    residual = log - cv.blur(log, (41, 41))
    change = cv.blur(np.abs(residual), (5, 5)) * valid
    median = np.median(change[valid > 0])
    if median > 0.16:
        raise ValueError("Lighting or alignment unreliable")
    peaks = (change == cv.dilate(change, np.ones((25, 25), "uint8"))) & (
        change > max(0.075, median * 4)
    )
    y, x = np.where(peaks)
    points = []
    for i in np.argsort(-change[y, x]):
        u, v = int(x[i]), int(y[i])
        if min(u, v, before.shape[0] - v, before.shape[1] - u) < 48:
            continue
        if any((u - p["x"]) ** 2 + (v - p["y"]) ** 2 < 48**2 for p in points):
            continue
        # Large, persistent steps across opposing halves indicate moving shadows.
        region = log[v - 48 : v + 48, u - 48 : u + 48]
        if any(
            abs(side[:48].mean() - side[48:].mean()) > 0.32
            for side in (region, region.T)
        ):
            continue
        points.append({"x": u, "y": v, "strength": float(change[v, u])})
        if len(points) == 32:
            break
    return points, np.stack(
        [before / 255, after / 255, np.minimum(abs(residual) * 2, 1), 1 - valid]
    ).astype("f")


def patch(stack, p):
    x, y = p["x"], p["y"]
    return stack[:, y - 48 : y + 48, x - 48 : x + 48]
