// Input arrays are grayscale, row-major on the later observation's grid.
export function analyze(cv, before, after, w, h, prepared = false) {
  const owned = [];
  function keep(value) {
    owned.push(value);
    return value;
  }
  const mat = () => keep(new cv.Mat());
  try {
    const a = keep(cv.matFromArray(h, w, cv.CV_8UC1, before));
    const b = keep(cv.matFromArray(h, w, cv.CV_8UC1, after));
    const aligned = mat();
    let quality = null;
    if (prepared) {
      a.copyTo(aligned);
    } else {
      const orb = keep(new cv.ORB(4000));
      function features(im) {
        const keys = keep(new cv.KeyPointVector()),
          desc = mat();
        orb.detectAndCompute(im, mat(), keys, desc);
        if (keys.size() < 40)
          throw Error("Too few landmarks. Use overlapping, detailed images.");
        return { keys, desc };
      }
      const first = features(a),
        last = features(b);
      const matches = keep(new cv.DMatchVectorVector());
      keep(new cv.BFMatcher(cv.NORM_HAMMING, false)).knnMatch(
        first.desc,
        last.desc,
        matches,
        2,
      );
      const src = [],
        dst = [],
        test = [];
      for (let i = 0; i < matches.size(); i++) {
        const pair = matches.get(i);
        if (
          pair.size() === 2 &&
          pair.get(0).distance < 0.78 * pair.get(1).distance
        ) {
          const m = pair.get(0),
            p = first.keys.get(m.queryIdx).pt,
            q = last.keys.get(m.trainIdx).pt;
          if (i % 5 === 0) test.push([p, q]);
          else {
            src.push(p.x, p.y);
            dst.push(q.x, q.y);
          }
        }
        pair.delete();
      }
      const fail = () => {
        throw Error(
          "Unreliable alignment. Try images with similar illumination and more shared terrain.",
        );
      };
      if (src.length < 60 || test.length < 5) fail();
      const inliers = mat();
      const coords = (v) =>
        keep(cv.matFromArray(v.length / 2, 1, cv.CV_32FC2, v));
      const M = keep(
        cv.estimateAffine2D(coords(src), coords(dst), inliers, cv.RANSAC, 2),
      );
      if (M.empty()) fail();
      const count = cv.countNonZero(inliers);
      const [xx, xy, tx, yx, yy, ty] = M.data64F;
      const errors = test
        .map(([p, q]) =>
          Math.hypot(
            xx * p.x + xy * p.y + tx - q.x,
            yx * p.x + yy * p.y + ty - q.y,
          ),
        )
        .sort((a, b) => a - b);
      const error = errors[Math.floor(errors.length / 2)];
      if (error > 1 || count < 30 || count < src.length * 0.2) fail();
      cv.warpAffine(a, aligned, M, new cv.Size(w, h));
      quality = { error, matches: count };
    }
    const n = w * h,
      log = mat(),
      valid = mat();
    log.create(h, w, cv.CV_32F);
    valid.create(h, w, cv.CV_8U);
    const av = aligned.data,
      lv = log.data32F,
      mask = valid.data;
    let overlap = 0;
    for (let i = 0; i < n; i++) {
      lv[i] = Math.log((after[i] + 8) / (av[i] + 8));
      mask[i] = +(av[i] > 3 && after[i] > 3);
      if (av[i] && after[i]) overlap++;
    }
    if (overlap / n < 0.6) throw Error("Less than 60% usable overlap.");
    if (quality) quality.overlap = overlap / n;
    const kernel = (s) => keep(cv.Mat.ones(s, s, cv.CV_8U));
    cv.erode(valid, valid, kernel(9));
    const local = mat(),
      change = mat(),
      maximum = mat();
    cv.blur(log, local, new cv.Size(41, 41));
    cv.absdiff(log, local, change);
    const diff = change.data32F.slice();
    cv.blur(change, change, new cv.Size(5, 5));
    const validPixels = valid.data;
    const values = change.data32F,
      usable = values.filter((_, i) => validPixels[i]);
    if (usable.length < n * 0.5)
      throw Error("Insufficient illuminated terrain.");
    const median = usable.sort()[Math.floor(usable.length / 2)];
    if (median > 0.16)
      throw Error("Comparison unreliable due to lighting or alignment.");
    const heat = new Uint8ClampedArray(n);
    for (let i = 0; i < n; i++) {
      values[i] *= validPixels[i];
      heat[i] = values[i] * 650;
    }
    cv.dilate(change, maximum, kernel(25));
    const peaks = maximum.data32F;
    const points = [];
    for (let y = 48; y <= h - 48; y++)
      for (let x = 48; x <= w - 48; x++) {
        const i = y * w + x;
        if (values[i] > Math.max(0.075, 4 * median) && values[i] === peaks[i])
          points.push({ x, y, strength: values[i] });
      }
    const candidates = [];
    const inputs = [];
    for (const p of points.sort((a, b) => b.strength - a.strength)) {
      if (candidates.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 48))
        continue;
      let masked = 0,
        horizontal = 0,
        vertical = 0;
      const patch = new Float32Array(4 * 9216);
      for (let j = 0; j < 9216; j++) {
        const k = (p.y - 48 + Math.floor(j / 96)) * w + p.x - 48 + (j % 96);
        horizontal += (j % 96 < 48 ? 1 : -1) * lv[k];
        vertical += (j < 4608 ? 1 : -1) * lv[k];
        patch[j] = av[k] / 255;
        patch[9216 + j] = after[k] / 255;
        patch[18432 + j] = Math.min(diff[k] * 2, 1);
        patch[27648 + j] = 1 - valid.data[k];
        masked += patch[27648 + j];
      }
      if (Math.max(Math.abs(horizontal), Math.abs(vertical)) > 0.32 * 4608)
        continue;
      inputs.push(patch);
      candidates.push({ ...p, masked: masked / 9216 });
      if (candidates.length === 32) break;
    }
    return { before: av.slice(), after, quality, heat, candidates, inputs };
  } finally {
    owned.reverse().forEach((obj) => obj.delete());
  }
}
