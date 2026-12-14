import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import { Globe } from "./globe";
import { Workspace } from "./workspace";
import {
  ArrowUpRight,
  ArrowRight,
  Globe2,
  ScanLine,
  BookOpen,
  MapPin,
  Search,
  Orbit,
  X,
  Check,
} from "lucide-react";
import "./style.css";
export type Site = {
  id: string;
  name: string;
  lat: number;
  lon: number;
  diameter: number;
  scale: number;
  images: { date: string; id: string; incidence: number }[];
  quality: { matches: number; error: number; overlap: number };
  truth: number[];
  size: number;
};
export const coords = (s: Site) =>
  Math.abs(s.lat).toFixed(2) +
  "° " +
  (s.lat > 0 ? "N" : "S") +
  "  " +
  Math.abs(s.lon).toFixed(2) +
  "° " +
  (s.lon > 0 ? "E" : "W");
export const year = (s: Site) =>
  s.images.map((m) => m.date.slice(0, 4)).join(" – ");
export const url = (s: Site, i: number) => "./sites/" + s.id + "-" + i + ".png";
function Explorer({
  sites,
  current,
  select,
}: {
  sites: Site[];
  current: Site;
  select: (s: Site) => void;
}) {
  const [query, search] = useState("");
  function selectMarker(s: Site) {
    search("");
    select(s);
    requestAnimationFrame(() => {
      const active = document.querySelector<HTMLElement>(".site.active");
      if (active?.parentElement) {
        const list = active.parentElement;
        list.scrollTop =
          active.offsetTop - (list.clientHeight - active.offsetHeight) / 2;
      }
    });
  }
  const list = sites.filter((s) =>
    [s.name, coords(s), year(s), ...s.images.map((i) => i.id)]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <main className="explore">
      <div className="space">
        <div className="intro">
          <h1>Lunar explorer</h1>
          <div className="location" aria-live="polite">
            <MapPin />
            <span>
              {current.name}
              <code>{coords(current)}</code>
            </span>
          </div>
        </div>
        <Globe sites={sites} current={current} select={selectMarker} />
      </div>
      <aside>
        <div className="row">
          <h2>Observation sites</h2>
          <code aria-live="polite">
            {list.length} / {sites.length}
          </code>
        </div>
        <div className="search">
          <Search />
          <input
            aria-label="Search observation sites"
            placeholder="Search sites, years or image IDs"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {query && (
            <button aria-label="Clear search" onClick={() => search("")}>
              <X />
            </button>
          )}
        </div>
        <div className="sites">
          {list.map((s) => (
            <button
              key={s.id}
              aria-pressed={s === current}
              className={s === current ? "site active" : "site"}
              onClick={() => select(s)}
            >
              <img alt="" src={url(s, 1)} />
              <span>
                {s.name}
                <em>
                  {year(s)} · {s.scale} m/px
                </em>
              </span>
              {s === current && <Check />}
            </button>
          ))}
          {!list.length && <p>No matching observations.</p>}
        </div>
        <div className="launch">
          <a className="primary" href={"#compare/" + current.id}>
            Compare images <span>NAC {current.id.padStart(3, "0")}</span>
            <ArrowRight />
          </a>
        </div>
      </aside>
    </main>
  );
}
function App() {
  const [data, set] = useState<{
    sites: Site[];
    report: Record<string, any>;
  }>();
  const [error, fail] = useState(false);
  const [route, go] = useState(location.hash);
  const [id, select] = useState("");
  useEffect(() => {
    window.onhashchange = () => {
      go(location.hash);
      window.scrollTo(0, 0);
    };
    const linked = location.hash.match(/^#compare\/(\d+)$/);
    if (linked) select(linked[1]);
    fetch("./catalog.json")
      .then((r) => r.json())
      .then(set)
      .catch(() => fail(true));
  }, []);
  if (!data)
    return (
      <p>
        {error
          ? "Unable to load observation catalog. Reload to retry."
          : "Loading archive…"}
      </p>
    );
  const { sites, report } = data;
  const [page, siteId] = route.slice(1).split("/");
  const current = sites.find((s) => s.id === (siteId || id)) || sites[0];
  return (
    <>
      <header>
        <a className="brand" href="#">
          <Orbit />
          Moontrace
        </a>
        <nav>
          {["Explore", "Analyze", "Research"].map((label, i) => {
            const Icon = [Globe2, ScanLine, BookOpen][i];
            return (
              <a
                key={label}
                className={
                  (page === "research"
                    ? 2
                    : page === "analyze" || page === "compare"
                      ? 1
                      : 0) === i
                    ? "on"
                    : ""
                }
                href={["#", "#analyze", "#research"][i]}
              >
                <Icon />
                {label}
              </a>
            );
          })}
        </nav>
        <a
          className="git"
          href="https://github.com/surkhayka/lunar-crater-detection"
        >
          GitHub <ArrowUpRight />
        </a>
      </header>
      {page === "research" ? (
        <article>
          <small>METHODS & RESULTS</small>
          <h1>Finding new impacts</h1>
          <p>
            Two images of the same terrain can look different when shadows move.
            Moontrace looks for localized changes that persist after matching
            landmarks and correcting for brightness.
          </p>
          <h2>01 / Register the observations</h2>
          <p>
            For the archive, we estimate a local grid from LROC footprint
            corners and fit an affine transform using SIFT and RANSAC. Uploaded
            images use ORB in your browser. We measure error on separate
            landmarks. Coordinates locate the catalog site. Scale and
            measurements are approximate.
          </p>
          <h2>02 / Suppress lighting changes</h2>
          <p>
            We subtract the local mean of the log brightness ratio, mask deep
            shadows, and find peaks above the background. Moving shadows and
            small registration errors can still resemble impacts.
          </p>
          <h2>03 / Rank the candidates</h2>
          <p>
            A four-layer PyTorch CNN examines 96 × 96 patches of both
            observations, the difference and the mask. The browser runs the
            exported ONNX model. Scores order candidates for review and do not
            estimate the probability of an impact.
          </p>
          <h2>Held-out observations</h2>
          <p>{report.summary}</p>
          <table>
            <thead>
              <tr>
                <th>Ranking method</th>
                <th>Top 1</th>
                <th>Top 5</th>
                <th>Mean reciprocal rank</th>
              </tr>
            </thead>
            <tbody>
              {report.rows.map((r: string[]) => (
                <tr key={r[0]}>
                  {r.map((c, j) => (
                    <td key={j}>{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p>{report.caveat}</p>
          <h2>Lighting stress test</h2>
          <p>
            With the terrain held fixed in 12 before images, uniform dimming
            produced zero proposals. A smooth brightness gradient produced one.
            An artificial sharp shadow produced 24 across seven frames even
            after filtering. A new shadow can still look like an impact. Compare
            the underlying images before drawing conclusions.
          </p>
          <h2>Sources</h2>
          <p>
            LROC images courtesy of NASA/GSFC/Intuitive Machines. Site
            references from{" "}
            <a href="https://data.lroc.im-ldi.com/lroc/view_rdr/SHAPEFILE_GLOBAL_NEW_CRATERS">
              Speyerer et al. (2016)
            </a>
            . Globe texture from{" "}
            <a href="https://svs.gsfc.nasa.gov/4720">NASA SVS</a>. Read{" "}
            <a href="https://science.nasa.gov/solar-system/moon/nasas-moon-orbiter-spots-new-once-in-century-moon-crater/">
              NASA’s account of lunar change detection
            </a>
            .
          </p>
        </article>
      ) : page === "compare" || page === "analyze" ? (
        <Workspace
          key={route}
          site={page === "compare" ? current : undefined}
        />
      ) : (
        <Explorer
          sites={sites}
          current={current}
          select={(s) => select(s.id)}
        />
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
