from fastapi import FastAPI

app = FastAPI(title="Lunar Crater Detection")


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
