const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const puppeteer = require('puppeteer-core');

const ROOT = 'd:/抖音视频复刻/qingtian_pv';
const HTML_URL = 'file:///' + path.join(ROOT, 'pv_final.html').replace(/\\/g, '/');
const AUDIO_PATH = path.join(ROOT, 'assets/qingtian_91s.mp3');
const ENERGY_PATH = path.join(ROOT, 'assets/audio_energy_91s.json');
const PREVIEW_DIR = path.join(ROOT, 'previews_final');
const CHUNK_DIR = path.join(ROOT, 'chunks_final');
const OUTPUT_VIDEO = 'd:/抖音视频复刻/晴天_终极收官脑洞神作版PV.mp4';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const FPS = 60;
const DURATION = 91.0;
const TOTAL_FRAMES = Math.round(FPS * DURATION); // 5460 frames
const WORKERS = 4;

const mode = process.argv[2] || 'preview';

async function launchBrowser() {
  return puppeteer.launch({
    executablePath: EDGE_PATH,
    headless: 'new',
    args: [
      '--no-sandbox', '--disable-setuid-sandbox', '--disable-web-security',
      '--allow-file-access-from-files', '--force-device-scale-factor=1', '--window-size=1920,1080'
    ]
  });
}

async function renderChunk(workerId, startFrame, endFrame, energy) {
  const chunkOut = path.join(CHUNK_DIR, `chunk_${workerId}.mp4`);
  const browser = await launchBrowser();
  const page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
  await page.goto(HTML_URL, { waitUntil: 'networkidle0' });
  await page.evaluate(async (en) => { window.__AUDIO_ENERGY__ = en; await document.fonts.ready; }, energy);

  const client = await page.createCDPSession();
  const ffmpeg = spawn('ffmpeg', [
    '-y', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-framerate', String(FPS), '-i', 'pipe:0',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p', chunkOut
  ], { stdio: ['pipe', 'ignore', 'pipe'] });

  let ffErr = '';
  ffmpeg.stderr.on('data', d => { ffErr += d.toString(); });

  const total = endFrame - startFrame, t0 = Date.now();
  for (let f = startFrame; f < endFrame; f++) {
    const t = f / FPS;
    await page.evaluate(time => window.renderAt(time), t);
    const { data } = await client.send('Page.captureScreenshot', { format: 'jpeg', quality: 94 });
    const buf = Buffer.from(data, 'base64');
    if (!ffmpeg.stdin.write(buf)) await new Promise(res => ffmpeg.stdin.once('drain', res));
    const done = f - startFrame + 1;
    if (done % 250 === 0 || f === endFrame - 1) {
      console.log(`[W${workerId}] ${done}/${total} (${(done / total * 100).toFixed(1)}%) - ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    }
  }

  ffmpeg.stdin.end();
  await new Promise((resolve, reject) => {
    ffmpeg.on('close', code => code === 0 ? resolve() : reject(new Error(`W${workerId} ffmpeg ${code}: ${ffErr.slice(-500)}`)));
  });
  await browser.close();
  return chunkOut;
}

async function main() {
  const energy = JSON.parse(fs.readFileSync(ENERGY_PATH, 'utf8'));

  if (mode === 'preview') {
    fs.mkdirSync(PREVIEW_DIR, { recursive: true });
    const browser = await launchBrowser();
    const page = await browser.newPage();
    await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
    await page.goto(HTML_URL, { waitUntil: 'networkidle0' });
    await page.evaluate(async (en) => { window.__AUDIO_ENERGY__ = en; await document.fonts.ready; }, energy);

    const shots = [
      { name: '01_cassette_rewind.jpg', t: 0.65 },
      { name: '02_paper_plane.jpg', t: 6.40 },
      { name: '03_prism_wipe.jpg', t: 43.55 },
      { name: '04_polaroid_postmark.jpg', t: 46.80 },
      { name: '05_rainbow_waves.jpg', t: 56.80 },
      { name: '06_tape_stop_end.jpg', t: 86.50 }
    ];
    for (const s of shots) {
      await page.evaluate(t => window.renderAt(t), s.t);
      await page.screenshot({ path: path.join(PREVIEW_DIR, s.name), type: 'jpeg', quality: 92 });
      console.log('Saved finale preview:', s.name);
    }
    await browser.close();
    return;
  }

  fs.mkdirSync(CHUNK_DIR, { recursive: true });
  const perWorker = Math.ceil(TOTAL_FRAMES / WORKERS);
  const tasks = [], startAll = Date.now();
  for (let w = 0; w < WORKERS; w++) {
    tasks.push(renderChunk(w, w * perWorker, Math.min(TOTAL_FRAMES, (w + 1) * perWorker), energy));
  }
  const chunkFiles = await Promise.all(tasks);

  const concatList = path.join(CHUNK_DIR, 'list.txt');
  fs.writeFileSync(concatList, chunkFiles.map(f => `file '${f.replace(/\\/g, '/')}'`).join('\n'));

  await new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', [
      '-y', '-f', 'concat', '-safe', '0', '-i', concatList, '-i', AUDIO_PATH,
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', '-shortest',
      OUTPUT_VIDEO
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    ff.stderr.on('data', d => { err += d.toString(); });
    ff.on('close', code => code === 0 ? resolve() : reject(new Error(`Concat failed ${code}: ${err.slice(-600)}`)));
  });

  console.log(`ALL DONE in ${((Date.now() - startAll) / 1000).toFixed(1)}s -> ${OUTPUT_VIDEO}`);
}

main().catch(err => { console.error(err); process.exit(1); });
