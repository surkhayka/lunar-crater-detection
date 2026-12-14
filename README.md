# Moontrace

Explore 12 repeat lunar observations, align your own images and inspect possible new impact craters. The [live application](https://surkhayka.github.io/lunar-crater-detection/) runs OpenCV.js and a PyTorch model exported to ONNX directly in the browser.

![Moontrace lunar explorer](docs/explorer.png)

[Watch the application walkthrough](docs/demo.webm) · [Read the methods](https://surkhayka.github.io/lunar-crater-detection/#research) · [Inspect the sample](data/screening.json)

## Try it

Select Farside · NAC 067, open the comparison and drag the divider across the terrain. Run analysis and select Candidate 1. Toggle the reference and blink the frames to inspect the bright halo. A relative score near 100 can still be a false alarm.

The Analyze tab accepts two overlapping PNG or JPEG observations in chronological order. Use similar framing and lighting. Images stay in browser memory. Measurements use the later frame and any supplied scale. Files are limited to 20 MB and 16 MP per image, then resized to 2048 pixels along the longest side (1024 on narrow screens).

## Run locally

Use Node 24 and npm. The static app includes the actual model and example images.

```sh
cd frontend
npm ci
npm run dev
```

For a production check, run `npm test`, `npm run build` and `npm run preview -- --host 127.0.0.1`. In another terminal in frontend, run `npx playwright install chromium` and `node smoke.mjs`. GitHub Actions tests pull requests and deploys main to Pages.

The optional FastAPI service uses Python 3.14. From the repository root on macOS Apple Silicon:

```sh
python3.14 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt
python -m pytest -q
python -m uvicorn backend.main:app --reload
```

See [interactive API docs](http://127.0.0.1:8000/docs). POST multipart fields `before` and `after` to `/api/align` for an aligned PNG or `/api/analyze` for ranked coordinates. GET `/api/observations` and `/api/model` for metadata. The local API uses SIFT, so candidate locations can differ from browser ORB registration.

## Pilot experiment

Can a small CNN prioritize new impact features more effectively than local image differencing?

We screened the 90 largest records in the February 2025 LROC catalog. 73 yielded usable registered crops. We selected 12 visually conspicuous examples, excluding ambiguous changes and repeat observations of the same event. The archive contains lossy, full-resolution browse tiles. Footprint corners provide approximate local east/north grids. SIFT and affine RANSAC refine alignment before cropping to common terrain. This approximation limits geographic precision, especially in steep terrain. Catalog coordinates describe sites. Reference pixels were marked from candidate previews.

The detector subtracts a 41-pixel local mean from the log intensity ratio, masks deep shadows, smooths absolute residuals and suppresses nearby maxima. Large opposing-half brightness steps are filtered. A four-layer CNN sees 96 × 96 patches of both frames, residual magnitude and mask. Training uses weighted binary cross entropy, AdamW, rotations and shifts. We select among three seeds by validation average precision with a small loss penalty.

Seven sites trained the model, two selected it and three were held out by site. Absolute difference, log ratio, local change and CNN each ranked the marked patch first on all three. All methods rank the same proposals. The sample was selected using change peaks, so this result is strongly biased toward the baseline. It establishes pipeline feasibility only. Larger independently annotated blind tests are needed to estimate recall, precision, probability calibration and false alarms per square kilometer.

[Lighting controls](data/controls.json) apply synthetic brightness changes to the same terrain. Uniform 20% dimming generated zero proposals, a smooth gradient generated one and a sharp shadow step generated 24 across seven frames. This last failure shows why each candidate needs inspection. No physical impact is established by a model score alone.

## Reproduction

From the root with the virtual environment active, run `python -m scripts.controls` to reproduce the illumination checks. Verify shipped artifact hashes with `shasum -a 256 -c data/checksums.txt`.

To rebuild from the archive, run the following commands. The first downloads thousands of small tiles into the ignored work directory and caches them. Inspect the generated contact sheets against [the label file](data/labels.json) before retraining if source imagery changes. Each label is the x and y pixel on the aligned crop followed by its partition.

```sh
python -m scripts.acquire 90
python -m scripts.review
python -m ml.train
python -m scripts.controls
```

Training regenerates public image crops, catalog and ONNX weights. The pilot used CPU training. OpenCV DNN checks exported predictions against PyTorch. Review numerical results and update checksums when publishing a new model.

## Attribution

LROC imagery courtesy NASA/GSFC/Intuitive Machines. [Data terms](https://www.lroc.im-ldi.com/about/terms). Site catalog from [Speyerer et al., Nature 538, 215–218 (2016)](https://doi.org/10.1038/nature19829) via the [LROC new craters product](https://data.lroc.im-ldi.com/lroc/view_rdr/SHAPEFILE_GLOBAL_NEW_CRATERS). Globe texture by NASA’s Scientific Visualization Studio, [CGI Moon Kit](https://svs.gsfc.nasa.gov/4720). Inspired by [NASA's lunar impact research](https://science.nasa.gov/solar-system/moon/nasas-moon-orbiter-spots-new-once-in-century-moon-crater/).
