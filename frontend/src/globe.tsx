import { useEffect, useRef, useState } from "react";
import { Minus, Plus, RotateCcw } from "lucide-react";
import type { Site } from "./main";
export function Globe({
  sites,
  current,
  select,
}: {
  sites: Site[];
  current: Site;
  select: (s: Site) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const [failed, fail] = useState(false);
  const controls = useRef({
    focus: (_s: Site) => {},
    zoom: (_k: number) => {},
  });
  useEffect(() => {
    controls.current.focus(current);
  }, [current]);
  useEffect(() => {
    const el = ref.current!;
    let stopped = false,
      cleanup = () => {};
    import("three")
      .then((T) => {
        if (stopped) return;
        const renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
        el.prepend(renderer.domElement);
        const scene = new T.Scene(),
          camera = new T.PerspectiveCamera(36, 1, 0.01, 20);
        camera.position.z = 3.55;
        renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
        const tex = new T.TextureLoader().load(
          "./moon.jpg",
          () => {
            if (!stopped) draw();
          },
          undefined,
          () => fail(true),
        );
        tex.colorSpace = T.SRGBColorSpace;
        const geometry = new T.SphereGeometry(1, 128, 64);
        const material = new T.MeshPhongMaterial({
          map: tex,
          bumpMap: tex,
          bumpScale: 0.012,
          shininess: 0,
          specular: 0,
        });
        const moon = new T.Mesh(geometry, material);
        scene.add(moon, new T.AmbientLight(0xbac9ee, 0.14));
        const sun = new T.DirectionalLight(0xfffcf5, 3.8);
        sun.position.set(-2, 1.3, 1.45);
        scene.add(sun);
        const rad = Math.PI / 180;
        const positions = sites.map((s) =>
          new T.Vector3().setFromSphericalCoords(
            1,
            (90 - s.lat) * rad,
            s.lon * rad,
          ),
        );
        let lon = current.lon + 12,
          lat = current.lat - 6,
          frame = 0;
        function draw() {
          moon.rotation.set(lat * rad, -lon * rad, 0, "XYZ");
          if (document.hidden) return;
          renderer.render(scene, camera);
          positions.forEach((p, i) => {
            const btn = buttons.current[i];
            if (!btn) return;
            const v = p.clone().applyQuaternion(moon.quaternion);
            btn.hidden = v.z < 1 / camera.position.z;
            v.project(camera);
            btn.style.left = (v.x + 1) * 50 + "%";
            btn.style.top = (1 - v.y) * 50 + "%";
          });
        }
        function resize() {
          const { clientWidth: w, clientHeight: h } = el;
          renderer.setSize(w, h);
          camera.aspect = w / h;
          camera.zoom = Math.min(1, w / h);
          camera.updateProjectionMatrix();
          draw();
        }
        document.addEventListener("visibilitychange", draw);
        const observer = new ResizeObserver(resize);
        observer.observe(el);
        const canvas = renderer.domElement;
        canvas.onpointerdown = (e) => {
          cancelAnimationFrame(frame);
          canvas.setPointerCapture(e.pointerId);
        };
        canvas.onpointermove = (e) => {
          if (canvas.hasPointerCapture(e.pointerId)) {
            lon -= e.movementX * 0.22;
            lat = Math.max(-89, Math.min(89, lat + e.movementY * 0.22));
            draw();
          }
        };
        function zoom(k: number) {
          camera.position.z = Math.max(
            1.65,
            Math.min(5, camera.position.z + k),
          );
          draw();
        }
        canvas.onwheel = (e) => {
          e.preventDefault();
          zoom(Math.sign(e.deltaY) * 0.18);
        };
        controls.current = {
          zoom,
          focus: (s) => {
            cancelAnimationFrame(frame);
            const from = lon,
              base = lat,
              start = performance.now(),
              delta = ((((s.lon + 12 - from) % 360) + 540) % 360) - 180;
            const animate = () => {
              const t = matchMedia("(prefers-reduced-motion: reduce)").matches
                ? 1
                : Math.min(1, (performance.now() - start) / 650);
              const a = t * t * (3 - 2 * t);
              lon = from + delta * a;
              lat = base + (s.lat - 6 - base) * a;
              draw();
              if (t < 1) frame = requestAnimationFrame(animate);
            };
            animate();
          },
        };
        cleanup = () => {
          document.removeEventListener("visibilitychange", draw);
          observer.disconnect();
          cancelAnimationFrame(frame);
          geometry.dispose();
          material.dispose();
          tex.dispose();
          renderer.dispose();
          canvas.remove();
        };
      })
      .catch(() => fail(true));
    return () => {
      stopped = true;
      cleanup();
    };
  }, [sites]);
  return (
    <section className="planet" ref={ref}>
      {failed && (
        <img className="fallback" src="./moon.jpg" alt="Lunar surface map" />
      )}
      {sites.map((s, i) => (
        <button
          key={s.id}
          title={s.name}
          aria-label={s.name}
          hidden={!failed}
          ref={(b) => {
            buttons.current[i] = b;
          }}
          className={"pin " + (current === s ? "chosen" : "")}
          style={
            failed
              ? {
                  left: (s.lon + 180) / 3.6 + "%",
                  top: (90 - s.lat) / 1.8 + "%",
                }
              : {}
          }
          onClick={() => select(s)}
        />
      ))}
      {!failed && (
        <div className="tools">
          {[Plus, Minus, RotateCcw].map((Icon, i) => (
            <button
              key={i}
              aria-label={["Zoom in", "Zoom out", "Recenter"][i]}
              onClick={() => {
                if (i === 2) {
                  controls.current.zoom(10);
                  controls.current.zoom(-1.45);
                  controls.current.focus(current);
                } else controls.current.zoom(i ? 0.35 : -0.35);
              }}
            >
              <Icon />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
