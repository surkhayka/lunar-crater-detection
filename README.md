# Lunar Crater Detection

A project for finding new impact craters in repeat lunar satellite images, inspired by [NASA's Lunar Reconnaissance Orbiter research](https://science.nasa.gov/solar-system/moon/nasas-moon-orbiter-spots-new-once-in-century-moon-crater/).

## Local development

Use Python 3.14 and Node.js 22.12+ with npm.

Start the FastAPI backend from the repository root.

```sh
python3.14 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
.venv/bin/python -m uvicorn backend.main:app --reload
```

In another terminal, start the React frontend.

```sh
cd frontend
npm ci
npm run dev
```

Open [the frontend](http://localhost:5173) or check [the API health endpoint](http://127.0.0.1:8000/api/health). The Vite development server also proxies [the health endpoint](http://localhost:5173/api/health).
