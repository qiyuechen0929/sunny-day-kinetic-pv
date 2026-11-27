const sharp = require('sharp');

async function cleanBg(inPath, outPath, tolerance = 26) {
  const { data, info } = await sharp(inPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width, h = info.height;
  const bgR = data[0], bgG = data[1], bgB = data[2];
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0, tail = 0;

  function isBg(idx) {
    const p = idx * 4;
    const dr = data[p] - bgR, dg = data[p + 1] - bgG, db = data[p + 2] - bgB;
    return (dr * dr + dg * dg + db * db) <= tolerance * tolerance;
  }

  for (let x = 0; x < w; x++) {
    for (const y of [0, h - 1]) {
      const idx = y * w + x;
      if (!visited[idx] && isBg(idx)) { visited[idx] = 1; queue[tail++] = idx; }
    }
  }
  for (let y = 0; y < h; y++) {
    for (const x of [0, w - 1]) {
      const idx = y * w + x;
      if (!visited[idx] && isBg(idx)) { visited[idx] = 1; queue[tail++] = idx; }
    }
  }

  while (head < tail) {
    const idx = queue[head++];
    data[idx * 4 + 3] = 0;
    const x = idx % w, y = (idx - x) / w;
    if (x > 0) { const n = idx - 1; if (!visited[n] && isBg(n)) { visited[n] = 1; queue[tail++] = n; } }
    if (x < w - 1) { const n = idx + 1; if (!visited[n] && isBg(n)) { visited[n] = 1; queue[tail++] = n; } }
    if (y > 0) { const n = idx - w; if (!visited[n] && isBg(n)) { visited[n] = 1; queue[tail++] = n; } }
    if (y < h - 1) { const n = idx + w; if (!visited[n] && isBg(n)) { visited[n] = 1; queue[tail++] = n; } }
  }

  // 1px soft edge feather for pixels touching transparent bg
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (data[idx * 4 + 3] > 0) {
        const touch = (data[(idx - 1) * 4 + 3] === 0 || data[(idx + 1) * 4 + 3] === 0 || data[(idx - w) * 4 + 3] === 0 || data[(idx + w) * 4 + 3] === 0);
        if (touch) {
          const p = idx * 4;
          const dist = Math.sqrt((data[p] - bgR) ** 2 + (data[p + 1] - bgG) ** 2 + (data[p + 2] - bgB) ** 2);
          if (dist < tolerance * 2.1) {
            data[p + 3] = Math.round(Math.max(0, Math.min(255, ((dist - tolerance * 0.7) / (tolerance * 1.4)) * 255)));
          }
        }
      }
    }
  }

  await sharp(data, { raw: { width: w, height: h, channels: 4 } }).png().toFile(outPath);
  console.log('Flood-cleaned:', outPath);
}

(async () => {
  await cleanBg('assets/scene1_wind.jpg', 'assets/scene1_wind_clean.png', 26);
  await cleanBg('assets/scene7_back.jpg', 'assets/scene7_back_clean.png', 26);
  await cleanBg('assets/yellow_flower.jpg', 'assets/yellow_flower_clean.png', 30);
})();
