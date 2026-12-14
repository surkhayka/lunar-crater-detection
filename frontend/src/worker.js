import cvReady from "@techstark/opencv-js";
import * as ort from "onnxruntime-web/wasm";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { analyze } from "./analysis";
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = { wasm: new URL(wasm, self.location.href).href };
self.onmessage = async ({ data }) => {
  try {
    const cv = await cvReady;
    const result = analyze(cv, ...data.images, data.w, data.h, data.prepared);
    const { inputs, candidates } = result;
    delete result.inputs;
    if (inputs.length) {
      self.postMessage({ progress: "Ranking changes…" });
      try {
        const session = await ort.InferenceSession.create(data.model, {
          executionProviders: ["wasm"],
        });
        const scores = [];
        for (let i = 0; i < inputs.length; i += 8) {
          const patches = inputs.slice(i, i + 8);
          const values = new Float32Array(patches.length * 36864);
          patches.forEach((p, j) => values.set(p, j * 36864));
          const out = await session.run({
            patch: new ort.Tensor("float32", values, [
              patches.length,
              4,
              96,
              96,
            ]),
          });
          scores.push(...out.logit.data);
        }
        candidates.forEach(
          (p, i) => (p.score = 100 / (1 + Math.exp(-scores[i]))),
        );
        candidates.sort((a, b) => b.score - a.score);
      } catch (e) {
        console.error(e);
        result.warning = "Model unavailable. Ranked by change strength only.";
      }
    }
    self.postMessage(result);
  } catch (e) {
    self.postMessage({ error: e.message || "Unable to process this pair." });
  }
};
