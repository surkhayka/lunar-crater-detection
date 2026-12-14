import { useEffect, useRef, useState } from "react";
import { Minus, Plus, RotateCcw, MousePointer2 } from "lucide-react";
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
    focus: (_s: Site, _reset = false) => {},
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
        let scheduled = 0;
        function schedule() {
          if (!scheduled)
            scheduled = requestAnimationFrame(() => {
              scheduled = 0;
              draw();
            });
        }
        function draw() {
          moon.rotation.set(lat * rad, -lon * rad, 0, "XYZ");
          if (document.hidden) return;
          renderer.render(scene, camera);
          positions.forEach((p, i) => {
            const btn = buttons.current[i];
            if (!btn) return;
            const v = p.clone().applyQuaternion(moon.quaternion);
            const behind = v.z < 1 / camera.position.z;
            v.project(camera);
            btn.hidden = behind || Math.abs(v.x) > 0.98 || Math.abs(v.y) > 0.98;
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
        const pointers = new Map<number, PointerEvent>();
        function separation() {
          const [a, b] = pointers.values();
          return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        }
        canvas.onpointerdown = (e) => {
          cancelAnimationFrame(frame);
          pointers.set(e.pointerId, e);
          canvas.setPointerCapture(e.pointerId);
        };
        canvas.onlostpointercapture = (e) => pointers.delete(e.pointerId);
        canvas.onpointermove = (e) => {
          const prev = pointers.get(e.pointerId);
          if (!prev) return;
          const distance = pointers.size === 2 ? separation() : 0;
          pointers.set(e.pointerId, e);
          if (distance) {
            zoom((distance - separation()) * 0.005);
            return;
          }
          const sensitivity =
            (110 * (camera.position.z - 1)) /
            2.55 /
            Math.min(canvas.clientHeight, canvas.clientWidth);
          lon -= (e.clientX - prev.clientX) * sensitivity;
          lat = Math.max(
            -89,
            Math.min(89, lat + (e.clientY - prev.clientY) * sensitivity),
          );
          schedule();
        };
        let highRes: import("three").Texture | undefined;
        function zoom(k: number) {
          camera.position.z = Math.max(
            1.65,
            Math.min(5, camera.position.z + k),
          );
          if (
            camera.position.z < 3 &&
            !highRes &&
            renderer.capabilities.maxTextureSize >= 4096
          ) {
            highRes = new T.TextureLoader().load("./moon-4k.jpg", (detail) => {
              if (stopped) {
                detail.dispose();
                return;
              }
              detail.colorSpace = T.SRGBColorSpace;
              material.map = material.bumpMap = detail;
              tex.dispose();
              schedule();
            });
          }
          schedule();
        }
        canvas.onwheel = (e) => {
          e.preventDefault();
          const pixels =
            e.deltaY *
            (e.deltaMode === 1
              ? 16
              : e.deltaMode === 2
                ? canvas.clientHeight
                : 1);
          zoom(
            Math.max(
              -0.35,
              Math.min(0.35, pixels * (e.ctrlKey ? 0.025 : 0.0025)),
            ),
          );
        };
        controls.current = {
          zoom,
          focus: (s, reset = false) => {
            cancelAnimationFrame(frame);
            if (reset) camera.position.z = 3.55;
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
          cancelAnimationFrame(scheduled);
          geometry.dispose();
          material.dispose();
          highRes?.dispose();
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
    <>
      <section className="planet" ref={ref} aria-label="Interactive lunar map">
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
            onClick={() => {
              controls.current.focus(s);
              select(s);
            }}
          />
        ))}
      </section>
      {!failed && (
        <div className="mapbar">
          <div className="hint">
            <MousePointer2 />
            <span>Drag to rotate · Scroll to zoom</span>
          </div>
          <div className="tools">
            {[Minus, Plus, RotateCcw].map((Icon, i) => {
              const label = ["Zoom out", "Zoom in", "Recenter"][i];
              return (
                <button
                  key={label}
                  aria-label={label}
                  title={label}
                  onClick={() =>
                    i === 2
                      ? controls.current.focus(current, true)
                      : controls.current.zoom(i ? -0.35 : 0.35)
                  }
                >
                  <Icon />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
