import cv2 as cv
from fastapi.testclient import TestClient

from backend.main import app, public
from backend.processing import proposals, register

client = TestClient(app)
files = {
    key: (key + ".png", (public / f"sites/67-{i}.png").read_bytes(), "image/png")
    for i, key in enumerate(["before", "after"])
}


def test_api():
    for endpoint in ["health", "observations", "model"]:
        assert client.get("/api/" + endpoint).status_code == 200
    assert client.post("/api/align", files=files).headers["content-type"] == "image/png"
    result = client.post("/api/analyze", files=files).json()
    assert abs(result["candidates"][0]["x"] - 259) < 5
    assert result["quality"]["error"] < 1
    assert (
        client.post(
            "/api/analyze", files={**files, "after": ("x.png", b"broken")}
        ).status_code
        == 422
    )


def test_controls():
    image = cv.imread(str(public / "sites/67-0.png"), 0)
    for factor in [0.9, 1.0, 1.1]:
        adjusted = cv.convertScaleAbs(image, alpha=factor)
        assert not proposals(image, adjusted)[0]
    M = cv.getRotationMatrix2D((216, 216), 3, 1.01)
    M[:, 2] += [6, -3]
    _, quality = register(image, cv.warpAffine(image, M, image.shape))
    assert quality["error"] < 1
