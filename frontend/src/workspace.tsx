import { useState, useRef, useEffect } from "react";
import {
  ArrowLeft,
  ScanLine,
  Upload,
  Minus,
  Plus,
  Maximize,
} from "lucide-react";
import { Site, coords, url } from "./main";
type Candidate = {
  x: number;
  y: number;
  strength: number;
  masked: number;
  score?: number;
};
type Pair = { images: Uint8Array[]; w: number; h: number; ratio: number };
type Result = {
  before: Uint8Array;
  after: Uint8Array;
  heat: Uint8ClampedArray;
  candidates: Candidate[];
  quality: Site["quality"];
  warning?: string;
};
async function decode(files: Blob[]): Promise<Pair> {
  const max = matchMedia("(max-width: 700px)").matches ? 1024 : 2048;
  const images = [];
  let w = 0,
    h = 0,
    ratio = 1;
  for (const file of files) {
    if (
      !["image/png", "image/jpeg"].includes(file.type) ||
      file.size > 20 * 1024 * 1024
    )
      throw Error("Choose PNG or JPEG files up to 20 MB each.");
    const img = await createImageBitmap(file);
    try {
      if (
        img.height * img.width > 16000000 ||
        Math.min(img.width, img.height) < 128
      )
        throw Error(
          "Use images at least 128 pixels per side and up to 16 megapixels.",
        );
      if (!w) {
        ratio = Math.min(1, max / Math.max(img.width, img.height));
        w = Math.round(img.width * ratio);
        h = Math.round(img.height * ratio);
        if (Math.min(w, h) < 128)
          throw Error("Crop very narrow images before analysis.");
      } else ratio = w / img.width;
      if (Math.abs(img.width / img.height / (w / h) - 1) > 0.03)
        throw Error("Crop both images to a similar aspect ratio first.");
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d")!;
      ctx.drawImage(img, 0, 0, w, h);
      const rgba = ctx.getImageData(0, 0, w, h).data;
      images.push(
        Uint8Array.from({ length: w * h }, (_, i) =>
          Math.round(
            0.299 * rgba[i * 4] +
              0.587 * rgba[i * 4 + 1] +
              0.114 * rgba[i * 4 + 2],
          ),
        ),
      );
    } finally {
      img.close();
    }
  }
  return { images, w, h, ratio };
}
function raster(pixels: ArrayLike<number>, pair: Pair, hot = false) {
  const c = document.createElement("canvas");
  c.width = pair.w;
  c.height = pair.h;
  const ctx = c.getContext("2d")!,
    data = ctx.createImageData(pair.w, pair.h);
  for (let i = 0; i < pixels.length; i++) {
    const v = pixels[i],
      j = i * 4;
    data.data[j] = hot ? v * 2 : v;
    data.data[j + 1] = hot ? v * 0.8 : v;
    data.data[j + 2] = hot ? 15 : v;
    data.data[j + 3] = hot ? Math.min(230, v * 1.6) : 255;
  }
  ctx.putImageData(data, 0, 0);
  return c.toDataURL();
}
export function Workspace({ site }: { site?: Site }) {
  const [pair, setPair] = useState<Pair>(),
    [result, setResult] = useState<Result>();
  const [status, setStatus] = useState(site ? "Loading observations…" : ""),
    [error, fail] = useState("");
  const [sources, setSources] = useState<string[]>([]),
    [selected, pick] = useState(-1),
    [truth, reveal] = useState(false);
  const [mode, show] = useState("Compare"),
    [split, divide] = useState(50),
    [blink, toggle] = useState(false);
  const [zoom, scale] = useState(1),
    [offset, move] = useState([0, 0]);
  const [dates, date] = useState(["Before", "After"]),
    [meters, setMeters] = useState(0);
  const view = useRef<HTMLDivElement>(null),
    worker = useRef<Worker | null>(null);
  function reset() {
    scale(1);
    move([0, 0]);
    pick(-1);
  }
  // Express translation in viewport units so resizing keeps both dates aligned.
  function position(next: number, x: number, y: number) {
    const limit = (next - 1) / 2;
    const bound = (v: number) => Math.min(limit, Math.max(-limit, v));
    scale(next);
    move([bound(x), bound(y)]);
  }
  function magnify(factor: number) {
    const next = Math.max(1, Math.min(8, zoom * factor));
    position(next, (offset[0] * next) / zoom, (offset[1] * next) / zoom);
  }
  function inspect(i: number) {
    if (!result || !pair) return;
    const p = result.candidates[i];
    pick(i);
    show("Detections");
    position(3, (0.5 - p.x / pair.w) * 3, (0.5 - p.y / pair.h) * 3);
    document
      .querySelector(".results .row:nth-child(" + (i + 1) + ")")
      ?.scrollIntoView({ block: "nearest" });
    if (matchMedia("(max-width:850px)").matches)
      view.current?.scrollIntoView({ block: "center" });
  }
  const transform = `translate(${offset[0] * 100}%,${offset[1] * 100}%) scale(${zoom})`;
  function load(p: Pair) {
    setPair(p);
    setSources(p.images.map((im) => raster(im, p)));
    setStatus("");
  }
  useEffect(() => {
    if (site) {
      date(site.images.map((m) => m.date));
      setMeters(site.scale);
      Promise.all([0, 1].map((i) => fetch(url(site, i)).then((r) => r.blob())))
        .then(decode)
        .then(load)
        .catch(() => {
          fail("Unable to load pair.");
          setStatus("");
        });
    }
    return () => worker.current?.terminate();
  }, []);
  useEffect(() => {
    if (mode === "Blink") {
      const timer = setInterval(() => toggle((v) => !v), 650);
      return () => clearInterval(timer);
    }
  }, [mode]);
  function cancel() {
    worker.current?.terminate();
    worker.current = null;
    setStatus("");
  }
  function run() {
    if (!pair) return;
    fail("");
    setStatus(site ? "Detecting changes…" : "Aligning images…");
    const w = new Worker(new URL("./worker.js", import.meta.url), {
      type: "module",
    });
    worker.current = w;
    w.onerror = () => {
      fail("Analysis could not start. Reload and retry.");
      cancel();
    };
    w.onmessage = ({ data }) => {
      if (data.progress) {
        setStatus(data.progress);
        return;
      }
      cancel();
      if (data.error) {
        fail(data.error);
        return;
      }
      setSources([
        raster(data.before, pair),
        raster(data.after, pair),
        raster(data.heat, pair),
        raster(data.heat, pair, true),
      ]);
      setResult(data);
      show("Detections");
      reset();
    };
    w.postMessage({
      ...pair,
      prepared: !!site,
      model: new URL("./impact.onnx", document.baseURI).href,
    });
  }
  const quality = result?.quality || site?.quality;
  const point = result?.candidates[selected];
  const mpp = pair ? meters / pair.ratio : 0;
  const exportFile = (csv: boolean) => {
    if (!result || !pair) return;
    const rows = result.candidates.map((p, i) => ({ rank: i + 1, ...p }));
    const blob = new Blob([
      csv
        ? [
            "rank,x,y,strength,masked,score",
            ...rows.map((p) =>
              [p.rank, p.x, p.y, p.strength, p.masked, p.score].join(","),
            ),
          ].join("\n")
        : JSON.stringify(
            {
              site: site?.id,
              dates,
              quality,
              width: pair.w,
              height: pair.h,
              mpp,
              candidates: rows,
              warning: result.warning,
            },
            null,
            2,
          ),
    ]);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "moontrace." + (csv ? "csv" : "json");
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  if (!site && !pair)
    return (
      <article>
        <small>LOCAL ANALYSIS</small>
        <h1>Compare your images</h1>
        <p>
          Choose overlapping observations with similar lighting and aspect
          ratios. Processing happens on this device. Each file can be a PNG or
          JPEG up to 20 MB and 16 megapixels.
        </p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            fail("");
            setStatus("Preparing images…");
            try {
              const a = String(form.get("d0")),
                b = String(form.get("d1"));
              if (a && b && b <= a)
                throw Error("The second observation must be later.");
              date([a || "Before", b || "After"]);
              setMeters(Number(form.get("meters")));
              load(
                await decode([form.get("0") as File, form.get("1") as File]),
              );
            } catch (err) {
              fail((err as Error).message);
              setStatus("");
            }
          }}
        >
          <div className="uploads">
            {["Before", "After"].map((v, i) => (
              <fieldset key={v}>
                <legend>{v}</legend>
                <label>
                  Observation image
                  <input
                    type="file"
                    required
                    name={String(i)}
                    accept="image/jpeg,image/png"
                  />
                </label>
                <label>
                  Acquisition date (optional)
                  <input aria-label={v + " date"} type="date" name={"d" + i} />
                </label>
              </fieldset>
            ))}
          </div>
          <label>
            After image scale (optional, m/px){" "}
            <input name="meters" type="number" min=".001" step="any" />
          </label>
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={!!status}>
            <Upload />
            {status || "Open comparison"}
          </button>
        </form>
      </article>
    );
  return (
    <main className="compare">
      <div className="viewer">
        <div className="row">
          <a href="#">
            <ArrowLeft /> Explore
          </a>
          <strong>{site?.name || "Uploaded images"}</strong>
          <div className="tools">
            {[Minus, Plus, Maximize].map((Icon, i) => (
              <button
                key={i}
                aria-label={["Zoom out", "Zoom in", "Fit"][i]}
                disabled={(i === 0 && zoom === 1) || (i === 1 && zoom === 8)}
                title={["Zoom out", "Zoom in", "Fit image"][i]}
                onClick={() => (i === 2 ? reset() : magnify(i ? 1.3 : 1 / 1.3))}
              >
                <Icon />
              </button>
            ))}
          </div>
        </div>
        {pair && (
          <div
            className={zoom > 1 ? "frame pan" : "frame"}
            ref={view}
            style={
              {
                aspectRatio: pair.w + "/" + pair.h,
                "--ratio": pair.w / pair.h,
              } as React.CSSProperties
            }
            onPointerDown={(e) =>
              e.currentTarget.setPointerCapture(e.pointerId)
            }
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId))
                position(
                  zoom,
                  offset[0] + e.movementX / e.currentTarget.clientWidth,
                  offset[1] + e.movementY / e.currentTarget.clientHeight,
                );
            }}
          >
            {sources.map((src, i) => {
              const visible =
                mode === "Compare"
                  ? i < 2
                  : mode === "Blink"
                    ? i === Number(blink)
                    : mode === "Difference"
                      ? i === 2
                      : mode === "Heatmap"
                        ? i === 1 || i === 3
                        : i === 1;
              return (
                visible && (
                  <div
                    key={i}
                    className="layer"
                    style={{
                      clipPath:
                        i === 1 && mode === "Compare"
                          ? "inset(0 0 0 " + split + "%)"
                          : "none",
                    }}
                  >
                    <img
                      draggable={false}
                      src={src}
                      alt={dates[i] || mode}
                      style={{
                        transform,
                      }}
                    />
                  </div>
                )
              );
            })}
            {mode === "Compare" && (
              <>
                <div className="divider" style={{ left: split + "%" }}>
                  <span>↔</span>
                </div>
                <input
                  aria-label="Before and after"
                  className="slide"
                  type="range"
                  value={split}
                  onPointerDown={(e) => e.stopPropagation()}
                  onChange={(e) => divide(+e.target.value)}
                />
              </>
            )}
            {dates.map(
              (v, i) =>
                (mode === "Compare" ||
                  (mode === "Blink" && i === Number(blink))) && (
                  <code key={i} className={"date d" + i}>
                    {v === dates[i] && v.includes("-")
                      ? i
                        ? "After · "
                        : "Before · "
                      : ""}
                    {v}
                  </code>
                ),
            )}
            <div
              className="overlay"
              style={{
                transform,
              }}
            >
              {mode === "Detections" &&
                result?.candidates.map((p, i) => (
                  <button
                    aria-label={"Inspect change " + (i + 1)}
                    aria-pressed={selected === i}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => inspect(i)}
                    className={"marker " + (i === selected ? "picked" : "")}
                    key={i}
                    style={{
                      left: (p.x / pair.w) * 100 + "%",
                      top: (p.y / pair.h) * 100 + "%",
                      transform: "translate(-50%,-50%) scale(" + 1 / zoom + ")",
                    }}
                  >
                    <span>{i + 1}</span>
                  </button>
                ))}
              {site && truth && (
                <span
                  className="truth"
                  style={{
                    left: (site.truth[0] / pair.w) * 100 + "%",
                    top: (site.truth[1] / pair.h) * 100 + "%",
                  }}
                />
              )}
            </div>
            {!!mpp && (
              <code className="scale">
                {Math.round((pair.w * mpp * 0.2) / zoom)} m
              </code>
            )}
          </div>
        )}
        <div className="modes">
          {["Compare", "Blink", "Difference", "Heatmap", "Detections"].map(
            (m) => (
              <button
                disabled={!result && !["Compare", "Blink"].includes(m)}
                key={m}
                aria-pressed={mode === m}
                className={m === mode ? "on" : ""}
                onClick={() => show(m)}
              >
                {m}
              </button>
            ),
          )}
        </div>
      </div>
      <aside>
        <h2>Impact analysis</h2>
        <details
          key={result ? "results" : "input"}
          open={!result}
          className="metadata"
        >
          <summary>{site ? "Observation details" : "Upload details"}</summary>
          <div>
            {" "}
            {site ? (
              <>
                <code>{coords(site)}</code>
                {site.images.map((m, i) => (
                  <a
                    className="source"
                    key={i}
                    href={
                      "https://data.lroc.im-ldi.com/lroc/view_lroc/LRO-L-LROC-3-CDR-V1.0/" +
                      m.id +
                      "C"
                    }
                  >
                    {m.date} · {m.id} ↗
                  </a>
                ))}
              </>
            ) : (
              <button
                onClick={() => {
                  cancel();
                  setStatus("");
                  setPair(undefined);
                  setResult(undefined);
                  fail("");
                  reset();
                  show("Compare");
                }}
              >
                Choose another pair
              </button>
            )}
            {quality && (
              <p>
                {site ? "Archive alignment" : "Alignment"} · {quality.matches}{" "}
                matches · {quality.error.toFixed(2)} px median error
              </p>
            )}
          </div>
        </details>
        {status ? (
          <button className="primary" disabled={!pair} onClick={cancel}>
            {status} {pair && "Cancel"}
          </button>
        ) : (
          <button
            className={result ? "rerun" : "primary"}
            disabled={!pair}
            onClick={run}
          >
            <ScanLine />
            {result ? "Run again" : "Run analysis"}
          </button>
        )}
        {error && <p role="alert">{error}</p>}
        {result && pair && (
          <>
            <p>
              {result.warning ||
                "Relative scores out of 100. Moving shadows can cause false alarms."}
            </p>
            {site && (
              <label>
                <input
                  type="checkbox"
                  checked={truth}
                  onChange={(e) => reveal(e.target.checked)}
                />{" "}
                Reveal reference impact {truth && "· " + site.diameter + " m"}
              </label>
            )}
            <h3>{result.candidates.length} candidates</h3>
            {!result.candidates.length && (
              <p>No changes passed the detection threshold.</p>
            )}
            {point && (
              <>
                <small>BEFORE / AFTER</small>
                <div className="crops">
                  {sources.slice(0, 2).map((src, i) => (
                    <div
                      key={i}
                      style={{
                        backgroundImage: "url(" + src + ")",
                        backgroundSize: pair.w + "px " + pair.h + "px",
                        backgroundPosition:
                          48 - point.x + "px " + (48 - point.y) + "px",
                      }}
                    />
                  ))}
                </div>
                <code>
                  ({point.x}, {point.y}) px · Δ {point.strength.toFixed(2)} ·{" "}
                  {Math.round(100 * point.masked)}% masked
                </code>
              </>
            )}
            <div className="results">
              {result.candidates.map((p, i) => (
                <button
                  key={i}
                  className={"row " + (i === selected ? "active" : "")}
                  aria-pressed={selected === i}
                  onClick={() => inspect(i)}
                >
                  Candidate {i + 1}
                  <code>
                    {p.score === undefined
                      ? "Δ " + p.strength.toFixed(2)
                      : p.score.toFixed(1)}
                  </code>
                </button>
              ))}
            </div>
            <div className="row exports">
              <button onClick={() => exportFile(false)}>Export JSON</button>
              <button onClick={() => exportFile(true)}>Export CSV</button>
            </div>
          </>
        )}
      </aside>
    </main>
  );
}
