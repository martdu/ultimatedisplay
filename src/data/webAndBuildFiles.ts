import { ProjectConfig, ProjectFile } from '../types/project';

export function buildWebAndRootFiles(cfg: ProjectConfig): ProjectFile[] {
  const codecCandidates =
    cfg.codec === 'hevc'
      ? `['hev1.1.6.L120.90', 'hvc1.1.6.L120.90', 'avc1.640028', 'avc1.42E028']`
      : cfg.codec === 'av1'
      ? `['av01.0.08M.08', 'avc1.640028']`
      : `['avc1.640028', 'avc1.4D4028', 'avc1.42E028']`;

  return [
    {
      path: 'web-client/index.html',
      name: 'index.html',
      category: 'web-client',
      language: 'html',
      summary: 'Plug-and-Play Browser-Receiver (WebCodecs + Auto-Keyframe-Sync + Touch/Maus/Stylus-Rückkanal).',
      content: `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
  <title>UltimateDisplay — Browser Monitor</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { background: #090d14; color: #e2e8f0; font-family: system-ui, -apple-system, sans-serif; height: 100vh; display: flex; flex-direction: column; overflow: hidden; }
    header { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 14px; background: #111827; border-bottom: 1px solid #1f2937; font-size: 12px; flex-wrap: wrap; }
    header.hidden { display: none; }
    .meta { display: flex; align-items: center; gap: 10px; min-width: 0; flex-wrap: wrap; }
    .transport-pill { display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px; border-radius: 999px; background: rgba(14, 165, 233, 0.16); border: 1px solid rgba(56, 189, 248, 0.45); color: #e0f2fe; font-weight: 600; font-size: 11px; }
    .transport-dot { width: 7px; height: 7px; border-radius: 50%; background: #38bdf8; display: inline-block; }
    #miniPill { position: absolute; top: 10px; right: 10px; z-index: 20; display: none; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 999px; background: rgba(15, 23, 42, 0.72); border: 1px solid rgba(255, 255, 255, 0.22); color: #f8fafc; font-size: 12px; cursor: pointer; opacity: 0.55; transition: opacity 0.2s; }
    #miniPill:hover { opacity: 1; }
    #miniPill.show { display: inline-flex; }
    .controls { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
    button, select, input { background: #1e293b; color: #f8fafc; border: 1px solid #334155; padding: 5px 9px; border-radius: 6px; font-size: 12px; }
    button { cursor: pointer; }
    button:hover { background: #2563eb; border-color: #2563eb; }
    button.accent { background: #1d4ed8; border-color: #2563eb; }
    button.accent:hover { background: #2563eb; }
    select { cursor: pointer; max-width: 210px; }
    input[type="number"] { width: 68px; }
    #customBox { display: none; gap: 4px; align-items: center; }
    #customBox.show { display: inline-flex; }
    main { flex: 1; display: grid; place-items: center; position: relative; touch-action: none; background: #05080f; overflow: hidden; width: 100%; height: 100%; }
    canvas { width: 100%; height: 100%; object-fit: contain; background: #000; touch-action: none; cursor: default; }
    #waiting { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 24px; text-align: center; pointer-events: none; color: #cbd5e1; background: rgba(5, 8, 15, 0.78); }
    #waiting small { color: #94a3b8; max-width: 480px; line-height: 1.5; }
  </style>
</head>
<body>
  <header id="topBar">
    <div class="meta">
      <strong>UltimateDisplay v2.2.0</strong>
      <span class="transport-pill" title="Browser-Verbindung über lokales Netzwerk"><span class="transport-dot"></span>WLAN · Browser</span>
      <span id="status">Verbinde…</span>
      <span id="resBadge" style="color:#38bdf8;font-family:monospace;">—</span>
      <span id="mode" style="color:#60a5fa;font-family:monospace;"></span>
      <span id="fps" style="color:#94a3b8;font-family:monospace;">0 FPS</span>
    </div>
    <div class="controls">
      <select id="resPreset" title="Auflösung wählen">
        <option value="fit-screen">Exakt: Bildschirm</option>
        <option value="fit-window">Exakt: Fenster</option>
        <option value="1920x1080">1920×1080 (Full HD)</option>
        <option value="1920x1200">1920×1200 (FHD+ 16:10)</option>
        <option value="2560x1440">2560×1440 (QHD 2K)</option>
        <option value="2560x1600">2560×1600 (QHD+ 16:10)</option>
        <option value="2880x1800">2880×1800 (2.8K)</option>
        <option value="3000x2000">3000×2000 (3K 3:2)</option>
        <option value="3392x2400">3392×2400 (Pad 3 Nativ)</option>
        <option value="3840x2160">3840×2160 (4K UHD)</option>
        <option value="custom">Benutzerdefiniert…</option>
      </select>
      <span id="customBox">
        <input id="customW" type="number" min="800" max="3840" step="8" value="2560" title="Breite (px)" />
        <span>×</span>
        <input id="customH" type="number" min="600" max="2400" step="8" value="1440" title="Höhe (px)" />
        <input id="customDpi" type="number" min="120" max="480" step="10" value="280" title="DPI" />
        <button class="accent" onclick="applyCustomRes()">OK</button>
      </span>
      <button class="accent" onclick="applyExactFitNow()" title="Exakt an dieses Gerät/Fenster anpassen">Passend</button>
      <select id="perfPreset" title="Geschwindigkeit / Qualität">
        <option value="turbo">Turbo (schnell)</option>
        <option value="balanced" selected>Ausgewogen</option>
        <option value="crisp">Scharf (HQ)</option>
      </select>
      <button onclick="sendNav(1)">Zurück</button>
      <button onclick="sendNav(2)">Home</button>
      <button onclick="sendNav(3)">Übersicht</button>
      <button onclick="toggleFullscreen()">Vollbild</button>
      <button onclick="setToolbarVisible(false)" title="Leiste ausblenden">▴</button>
    </div>
  </header>
  <main id="stage">
    <button id="miniPill" onclick="setToolbarVisible(true)" title="Leiste einblenden">
      <span class="transport-dot"></span><span>WLAN ▾</span>
    </button>
    <canvas id="screen" width="${cfg.width}" height="${cfg.height}"></canvas>
    <div id="waiting">
      <div id="waitTitle" style="font-size:16px;font-weight:600;">Warte auf Android-Desktop vom Smartphone…</div>
      <small id="waitHint">Öffne UltimateDisplay Host (v2.2.0) auf dem Smartphone, tippe auf „Echten Android-Desktop starten“ und wähle oben bei Bedarf deine Wunsch-Auflösung.</small>
    </div>
  </main>

  <script>
    const stageEl = document.getElementById('stage');
    const canvas = document.getElementById('screen');
    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    const statusEl = document.getElementById('status');
    const resBadgeEl = document.getElementById('resBadge');
    const modeEl = document.getElementById('mode');
    const fpsEl = document.getElementById('fps');
    const waitingEl = document.getElementById('waiting');
    const waitTitleEl = document.getElementById('waitTitle');
    const resPresetEl = document.getElementById('resPreset');
    const perfPresetEl = document.getElementById('perfPreset');
    const customBoxEl = document.getElementById('customBox');
    const customWEl = document.getElementById('customW');
    const customHEl = document.getElementById('customH');
    const customDpiEl = document.getElementById('customDpi');
    const wsUrl = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/stream';

    let ws;
    let decoder = null;
    let seq = 1;
    let waitingForKey = true;
    let frameCount = 0;
    let totalRendered = 0;
    let rxPackets = 0;
    let useJpegFallback = !('VideoDecoder' in window);
    let decodingJpeg = false;
    let pendingJpeg = null;
    let lastSentConfigKey = '';

    // Gespeicherte Client-Einstellungen laden
    try {
      const savedRes = localStorage.getItem('ud_res_preset');
      if (savedRes && resPresetEl.querySelector('option[value="' + savedRes + '"]')) {
        resPresetEl.value = savedRes;
      }
      const savedPerf = localStorage.getItem('ud_perf_preset');
      if (savedPerf && perfPresetEl.querySelector('option[value="' + savedPerf + '"]')) {
        perfPresetEl.value = savedPerf;
      }
      const sw = localStorage.getItem('ud_custom_w');
      const sh = localStorage.getItem('ud_custom_h');
      const sd = localStorage.getItem('ud_custom_dpi');
      if (sw) customWEl.value = sw;
      if (sh) customHEl.value = sh;
      if (sd) customDpiEl.value = sd;
    } catch (_) {}

    function round8(val, minV, maxV) {
      const clamped = Math.max(minV, Math.min(maxV, Math.round(val)));
      return Math.round(clamped / 8) * 8;
    }

    function computeAutoDpi(width) {
      return Math.max(160, Math.min(420, Math.round((width / 1920) * 210)));
    }

    function getPerfParams() {
      const mode = perfPresetEl.value;
      if (mode === 'turbo') return { quality: 68, bitrate: 18, fps: 60 };
      if (mode === 'crisp') return { quality: 90, bitrate: 36, fps: 60 };
      return { quality: 80, bitrate: 26, fps: 60 };
    }

    function computeSelectedResolution() {
      const preset = resPresetEl.value;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      if (preset === 'fit-screen') {
        const rawW = Math.max(window.screen.width, window.screen.height) * dpr;
        const rawH = Math.min(window.screen.width, window.screen.height) * dpr;
        const w = round8(rawW, 1280, 3840);
        const h = round8(rawH, 720, 2400);
        return { width: w, height: h, dpi: computeAutoDpi(w) };
      }
      if (preset === 'fit-window') {
        const rect = stageEl.getBoundingClientRect();
        const w = round8(rect.width * dpr, 960, 3840);
        const h = round8(rect.height * dpr, 600, 2400);
        return { width: w, height: h, dpi: computeAutoDpi(w) };
      }
      if (preset === 'custom') {
        const w = round8(parseInt(customWEl.value, 10) || 2560, 800, 3840);
        const h = round8(parseInt(customHEl.value, 10) || 1440, 600, 2400);
        const dpi = Math.max(120, Math.min(480, parseInt(customDpiEl.value, 10) || computeAutoDpi(w)));
        return { width: w, height: h, dpi };
      }
      const parts = preset.split('x');
      const w = round8(parseInt(parts[0], 10) || 1920, 800, 3840);
      const h = round8(parseInt(parts[1], 10) || 1200, 600, 2400);
      return { width: w, height: h, dpi: computeAutoDpi(w) };
    }

    function sendDisplayConfig(width, height, dpi, fps, quality, bitrateMbps) {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      const key = width + 'x' + height + '@' + dpi + ':' + fps + ':' + quality + ':' + bitrateMbps;
      if (key === lastSentConfigKey) return;
      lastSentConfigKey = key;

      const buf = new ArrayBuffer(28);
      const v = new DataView(buf);
      v.setUint8(0, 0x44); v.setUint8(1, 0x42); v.setUint8(2, 0x01); v.setUint8(3, 0x02);
      v.setUint32(4, seq++, false);
      v.setUint32(8, 0, false);
      v.setUint32(12, 12, false);
      v.setUint16(16, width, false);
      v.setUint16(18, height, false);
      v.setUint16(20, dpi, false);
      v.setUint16(22, fps, false);
      v.setUint8(24, quality);
      v.setUint8(25, bitrateMbps);
      v.setUint16(26, 0, false);
      ws.send(buf);
      resBadgeEl.textContent = width + '×' + height;
    }

    function applyCurrentSelection(forceSend) {
      customBoxEl.classList.toggle('show', resPresetEl.value === 'custom');
      if (forceSend) lastSentConfigKey = '';
      const res = computeSelectedResolution();
      const perf = getPerfParams();
      try {
        localStorage.setItem('ud_res_preset', resPresetEl.value);
        localStorage.setItem('ud_perf_preset', perfPresetEl.value);
      } catch (_) {}
      sendDisplayConfig(res.width, res.height, res.dpi, perf.fps, perf.quality, perf.bitrate);
    }

    function applyCustomRes() {
      try {
        localStorage.setItem('ud_custom_w', customWEl.value);
        localStorage.setItem('ud_custom_h', customHEl.value);
        localStorage.setItem('ud_custom_dpi', customDpiEl.value);
      } catch (_) {}
      applyCurrentSelection(true);
    }

    function applyExactFitNow() {
      resPresetEl.value = document.fullscreenElement ? 'fit-screen' : 'fit-window';
      applyCurrentSelection(true);
    }

    function toggleFullscreen() {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
      } else {
        document.exitFullscreen().catch(() => {});
      }
    }

    function setToolbarVisible(visible) {
      document.getElementById('topBar').classList.toggle('hidden', !visible);
      document.getElementById('miniPill').classList.toggle('show', !visible);
    }

    resPresetEl.addEventListener('change', () => {
      if (resPresetEl.value === 'custom') {
        customBoxEl.classList.add('show');
      } else {
        applyCurrentSelection(true);
      }
    });

    perfPresetEl.addEventListener('change', () => applyCurrentSelection(true));

    document.addEventListener('fullscreenchange', () => {
      if (resPresetEl.value === 'fit-window' || resPresetEl.value === 'fit-screen') {
        setTimeout(() => applyCurrentSelection(true), 250);
      }
    });

    function markFrameRendered(w, h) {
      frameCount++;
      totalRendered++;
      if (w && h) resBadgeEl.textContent = w + '×' + h;
      if (waitingEl && waitingEl.style.display !== 'none') {
        waitingEl.style.display = 'none';
      }
    }

    setInterval(() => {
      fpsEl.textContent = frameCount + ' FPS';
      frameCount = 0;
    }, 1000);

    async function initDecoder() {
      if (useJpegFallback) {
        modeEl.textContent = 'HTTP-JPEG';
        return;
      }

      const candidates = ${codecCandidates};
      let chosenCodec = null;
      for (const c of candidates) {
        try {
          const support = await VideoDecoder.isConfigSupported({
            codec: c,
            optimizeForLatency: true,
            hardwareAcceleration: 'prefer-hardware'
          });
          if (support.supported) {
            chosenCodec = c;
            break;
          }
        } catch (_) {}
      }

      if (!chosenCodec) {
        useJpegFallback = true;
        modeEl.textContent = 'HTTP-JPEG';
        return;
      }

      modeEl.textContent = 'WebCodecs';
      decoder = new VideoDecoder({
        output: (frame) => {
          if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
            canvas.width = frame.displayWidth;
            canvas.height = frame.displayHeight;
          }
          ctx.drawImage(frame, 0, 0);
          const w = frame.displayWidth;
          const h = frame.displayHeight;
          frame.close();
          markFrameRendered(w, h);
        },
        error: () => {
          useJpegFallback = true;
          modeEl.textContent = 'HTTP-JPEG';
          requestMode(2);
        }
      });

      decoder.configure({
        codec: chosenCodec,
        optimizeForLatency: true,
        hardwareAcceleration: 'prefer-hardware'
      });
    }

    function requestMode(modeCode) {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      if (modeCode === 2) {
        useJpegFallback = true;
        modeEl.textContent = 'HTTP-JPEG';
      }
      const buf = new ArrayBuffer(17);
      const v = new DataView(buf);
      v.setUint8(0, 0x44); v.setUint8(1, 0x42); v.setUint8(2, 0x01); v.setUint8(3, 0x11);
      v.setUint32(4, seq++, false);
      v.setUint32(8, 0, false);
      v.setUint32(12, 1, false);
      v.setUint8(16, modeCode);
      ws.send(buf);
    }

    // 1-Slot Pending-Queue: dekodiert immer sofort das allerneueste Frame ohne Latenz-Stau
    function enqueueJpegBytes(jpegBytes) {
      if (decodingJpeg) {
        pendingJpeg = jpegBytes;
        return;
      }
      decodeNextJpeg(jpegBytes);
    }

    function decodeNextJpeg(jpegBytes) {
      decodingJpeg = true;
      const blob = new Blob([jpegBytes], { type: 'image/jpeg' });
      const onDone = () => {
        if (pendingJpeg) {
          const next = pendingJpeg;
          pendingJpeg = null;
          decodeNextJpeg(next);
        } else {
          decodingJpeg = false;
        }
      };

      if ('createImageBitmap' in window) {
        createImageBitmap(blob).then((bmp) => {
          if (canvas.width !== bmp.width || canvas.height !== bmp.height) {
            canvas.width = bmp.width;
            canvas.height = bmp.height;
          }
          ctx.drawImage(bmp, 0, 0);
          const w = bmp.width;
          const h = bmp.height;
          bmp.close();
          markFrameRendered(w, h);
          onDone();
        }).catch(onDone);
      } else {
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
          if (canvas.width !== img.naturalWidth || canvas.height !== img.naturalHeight) {
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
          }
          ctx.drawImage(img, 0, 0);
          const w = img.naturalWidth;
          const h = img.naturalHeight;
          URL.revokeObjectURL(url);
          markFrameRendered(w, h);
          onDone();
        };
        img.onerror = () => { URL.revokeObjectURL(url); onDone(); };
        img.src = url;
      }
    }

    function connect() {
      waitingForKey = true;
      lastSentConfigKey = '';
      ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => {
        statusEl.textContent = 'Verbunden (' + location.host + ')';
        requestMode(useJpegFallback ? 2 : 1);
        // Gespeicherte / exakt passende Client-Auflösung automatisch an den Host senden
        setTimeout(() => applyCurrentSelection(false), 180);
        setTimeout(() => {
          if (totalRendered === 0 && !useJpegFallback) {
            requestMode(2);
          }
        }, 1800);
      };
      ws.onclose = () => {
        statusEl.textContent = 'Getrennt — verbinde neu…';
        setTimeout(connect, 1200);
      };
      ws.onmessage = (ev) => {
        const view = new DataView(ev.data);
        if (view.byteLength < 16 || view.getUint8(0) !== 0x44 || view.getUint8(1) !== 0x42) return;
        const type = view.getUint8(3);
        const payloadLen = view.getUint32(12, false);
        rxPackets++;
        if (totalRendered === 0 && waitTitleEl) {
          waitTitleEl.textContent = 'Verbunden · ' + rxPackets + ' Pakete empfangen…';
        }

        if (type === 0x12 && payloadLen > 0) {
          const jpg = new Uint8Array(ev.data, 16, payloadLen);
          enqueueJpegBytes(jpg);
          return;
        }

        if (type === 0x10 && !useJpegFallback && decoder && decoder.state === 'configured' && payloadLen > 4) {
          const ptsUs = view.getUint32(8, false);
          const flags = view.getUint8(16);
          const isKey = (flags & 0x01) !== 0;
          const isCsdOnly = (flags & 0x02) !== 0;
          if (isCsdOnly) return;
          if (waitingForKey) {
            if (!isKey) return;
            waitingForKey = false;
          }
          const nal = new Uint8Array(ev.data, 20, payloadLen - 4);
          try {
            decoder.decode(new EncodedVideoChunk({
              type: isKey ? 'key' : 'delta',
              timestamp: ptsUs,
              data: nal
            }));
          } catch (_) {
            requestMode(2);
          }
        }
      };
    }

    // Exaktes Mapping auf das tatsächliche object-fit:contain Videobild im Canvas
    function getVideoContentRect() {
      const rect = canvas.getBoundingClientRect();
      const videoRatio = (canvas.width || 16) / (canvas.height || 9);
      const boxRatio = rect.width / Math.max(1, rect.height);
      if (boxRatio > videoRatio) {
        const h = rect.height;
        const w = h * videoRatio;
        return { left: rect.left + (rect.width - w) * 0.5, top: rect.top, width: w, height: h };
      } else {
        const w = rect.width;
        const h = w / videoRatio;
        return { left: rect.left, top: rect.top + (rect.height - h) * 0.5, width: w, height: h };
      }
    }

    function sendTouch(action, e) {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      const rect = getVideoContentRect();
      const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
      const buf = new ArrayBuffer(28);
      const v = new DataView(buf);
      v.setUint8(0, 0x44); v.setUint8(1, 0x42); v.setUint8(2, 0x01); v.setUint8(3, 0x20);
      v.setUint32(4, seq++, false);
      v.setUint32(8, Math.floor(performance.now() * 1000) >>> 0, false);
      v.setUint32(12, 12, false);
      v.setUint8(16, action);
      v.setUint8(17, e.pointerId & 0xff);
      v.setUint8(18, e.pointerType === 'pen' ? 2 : e.pointerType === 'mouse' ? 3 : 1);
      v.setUint8(19, 1);
      v.setUint16(20, Math.round(nx * 65535), false);
      v.setUint16(22, Math.round(ny * 65535), false);
      v.setUint16(24, Math.round((e.pressure || 0.5) * 65535), false);
      v.setUint16(26, 0, false);
      ws.send(buf);
    }

    function sendNav(cmd) {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      const buf = new ArrayBuffer(20);
      const v = new DataView(buf);
      v.setUint8(0, 0x44); v.setUint8(1, 0x42); v.setUint8(2, 0x01); v.setUint8(3, 0x22);
      v.setUint32(4, seq++, false);
      v.setUint32(8, Math.floor(performance.now() * 1000) >>> 0, false);
      v.setUint32(12, 4, false);
      v.setUint8(16, cmd);
      ws.send(buf);
    }

    let pendingMoveEvent = null;
    let moveRafScheduled = false;
    canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); sendTouch(0, e); });
    canvas.addEventListener('pointermove', (e) => {
      if (!(e.buttons > 0 || e.pointerType === 'touch')) return;
      pendingMoveEvent = e;
      if (!moveRafScheduled) {
        moveRafScheduled = true;
        requestAnimationFrame(() => {
          moveRafScheduled = false;
          if (pendingMoveEvent) {
            sendTouch(1, pendingMoveEvent);
            pendingMoveEvent = null;
          }
        });
      }
    });
    canvas.addEventListener('pointerup', (e) => { pendingMoveEvent = null; sendTouch(2, e); });
    canvas.addEventListener('pointercancel', (e) => { pendingMoveEvent = null; sendTouch(3, e); });

    customBoxEl.classList.toggle('show', resPresetEl.value === 'custom');
    initDecoder().then(connect);
  </script>
</body>
</html>
`,
    },
    {
      path: 'scripts/build-rust-android.sh',
      name: 'build-rust-android.sh',
      category: 'root',
      language: 'bash',
      summary: 'Kompiliert libultimatedisplay.so für ARM64 (Pixel 9a & OnePlus Pad 3) und kopiert es in beide APKs.',
      content: `#!/usr/bin/env bash
set -euo pipefail

echo ">> Baue UltimateDisplay Rust Core (aarch64-linux-android, Release)..."

cargo ndk \\
  --target aarch64-linux-android \\
  --platform 31 \\
  --output-dir android-host/app/src/main/jniLibs \\
  build --release -p ultimatedisplay-jni

mkdir -p android-receiver/app/src/main/jniLibs/arm64-v8a
cp android-host/app/src/main/jniLibs/arm64-v8a/libultimatedisplay.so \\
   android-receiver/app/src/main/jniLibs/arm64-v8a/libultimatedisplay.so

echo ">> Fertig! libultimatedisplay.so liegt in android-host und android-receiver bereit."
`,
    },
    {
      path: '.github/workflows/build-apks.yml',
      name: 'build-apks.yml',
      category: 'root',
      language: 'yaml',
      summary: 'GitHub Actions Workflow: Nutzt das vorinstallierte Android SDK (ohne deprecated sdkmanager tools) und baut beide APKs.',
      content: `name: Build Android APKs (Rust + Gradle)

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:
  schedule:
    # Alle 5 Tage den Signatur-Keystore im Cache auffrischen, damit direkte App-Updates dauerhaft funktionieren
    - cron: '0 4 */5 * *'

jobs:
  keep-keystore-alive:
    if: github.event_name == 'schedule'
    runs-on: ubuntu-latest
    steps:
      - name: Signatur-Keystore-Cache auffrischen
        uses: actions/cache/restore@v4
        with:
          path: ~/.android/ultimatedisplay.jks
          key: ud-stable-signing-keystore-v1

  build-apks:
    if: github.event_name != 'schedule'
    runs-on: ubuntu-latest
    permissions:
      contents: write

    steps:
      - name: Repository auschecken
        uses: actions/checkout@v4

      - name: Java 17 einrichten
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '17'

      - name: Stabilen Signatur-Keystore aus Cache wiederherstellen
        uses: actions/cache@v4
        with:
          path: ~/.android/ultimatedisplay.jks
          key: ud-stable-signing-keystore-v1

      - name: Stabilen Signatur-Keystore für einfache Updates vorbereiten
        env:
          UD_KEYSTORE_BASE64: \${{ secrets.UD_KEYSTORE_BASE64 }}
          UD_KEYSTORE_PASS: \${{ secrets.UD_KEYSTORE_PASS }}
          UD_KEY_ALIAS: \${{ secrets.UD_KEY_ALIAS }}
          UD_KEY_PASS: \${{ secrets.UD_KEY_PASS }}
        run: |
          mkdir -p "\$HOME/.android"
          KEYSTORE="\$HOME/.android/ultimatedisplay.jks"
          STORE_PASS="\${UD_KEYSTORE_PASS:-ultimatedisplay-update-key}"
          KEY_ALIAS="\${UD_KEY_ALIAS:-ultimatedisplay}"
          KEY_PASS="\${UD_KEY_PASS:-\$STORE_PASS}"

          if [ -n "\${UD_KEYSTORE_BASE64:-}" ]; then
            echo "\$UD_KEYSTORE_BASE64" | base64 -d > "\$KEYSTORE"
            echo "Dauerhafter Signatur-Keystore aus GitHub Secret geladen."
          elif [ -f "\$KEYSTORE" ]; then
            echo "Stabiler Signatur-Keystore aus Cache wiederhergestellt — direkte Updates aktiv."
          else
            keytool -genkeypair -noprompt \\
              -keystore "\$KEYSTORE" \\
              -storepass "\$STORE_PASS" \\
              -alias "\$KEY_ALIAS" \\
              -keypass "\$KEY_PASS" \\
              -keyalg RSA -keysize 2048 -validity 10000 \\
              -dname "CN=UltimateDisplay, OU=Android, O=UltimateDisplay, L=Local, ST=Local, C=DE"
            echo "Neuen stabilen Signatur-Keystore erzeugt (wird für alle künftigen Updates wiederverwendet)."
          fi

          echo "UD_KEYSTORE_PATH=\$KEYSTORE" >> "\$GITHUB_ENV"
          echo "UD_KEYSTORE_PASS=\$STORE_PASS" >> "\$GITHUB_ENV"
          echo "UD_KEY_ALIAS=\$KEY_ALIAS" >> "\$GITHUB_ENV"
          echo "UD_KEY_PASS=\$KEY_PASS" >> "\$GITHUB_ENV"
          keytool -list -keystore "\$KEYSTORE" -storepass "\$STORE_PASS" -alias "\$KEY_ALIAS" | grep -i "SHA-256" || true

      - name: Rust Toolchain & Android ARM64 Target einrichten
        uses: dtolnay/rust-toolchain@stable
        with:
          targets: aarch64-linux-android

      - name: cargo-ndk installieren
        run: cargo install cargo-ndk --locked

      - name: Android NDK r27 & API 35 über vorinstalliertes SDK installieren
        run: |
          SDK_ROOT="\${ANDROID_HOME:-/usr/local/lib/android/sdk}"
          SDKMGR="\$(find "\$SDK_ROOT/cmdline-tools" -name sdkmanager | head -n 1)"
          yes | "\$SDKMGR" --licenses > /dev/null || true
          "\$SDKMGR" "ndk;27.2.12479018" "platforms;android-35" "build-tools;35.0.0"
          echo "ANDROID_HOME=\$SDK_ROOT" >> "\$GITHUB_ENV"
          echo "ANDROID_NDK_HOME=\$SDK_ROOT/ndk/27.2.12479018" >> "\$GITHUB_ENV"

      - name: Rust-Bibliothek (libultimatedisplay.so) für ARM64 bauen
        run: |
          chmod +x scripts/build-rust-android.sh
          ./scripts/build-rust-android.sh

      - name: Gradle 8.11 einrichten
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '8.11.1'

      - name: Host-APK (Pixel 9a) bauen
        working-directory: android-host
        run: gradle assembleDebug -PudVersionCode=\$((100 + \${{ github.run_number }})) --no-daemon

      - name: Receiver-APK (OnePlus Pad 3) bauen
        working-directory: android-receiver
        run: gradle assembleDebug -PudVersionCode=\$((100 + \${{ github.run_number }})) --no-daemon

      - name: Host-APK (Pixel 9a) als Artifact bereitstellen
        uses: actions/upload-artifact@v4
        with:
          name: UltimateDisplay-Host-Pixel9a-APK
          path: android-host/app/build/outputs/apk/debug/app-debug.apk

      - name: Receiver-APK (OnePlus Pad 3) als Artifact bereitstellen
        uses: actions/upload-artifact@v4
        with:
          name: UltimateDisplay-Receiver-Tablet-APK
          path: android-receiver/app/build/outputs/apk/debug/app-debug.apk

      - name: APKs direkt und ohne Anmeldung über GitHub Releases veröffentlichen
        env:
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
        run: |
          cp android-host/app/build/outputs/apk/debug/app-debug.apk UltimateDisplay-Host-Pixel9a.apk
          cp android-receiver/app/build/outputs/apk/debug/app-debug.apk UltimateDisplay-Receiver-Tablet.apk
          if gh release view latest >/dev/null 2>&1; then
            gh release upload latest UltimateDisplay-Host-Pixel9a.apk UltimateDisplay-Receiver-Tablet.apk --clobber
          else
            gh release create latest UltimateDisplay-Host-Pixel9a.apk UltimateDisplay-Receiver-Tablet.apk \\
              --title "UltimateDisplay Latest APKs" \\
              --notes "Direkter APK-Download ohne Anmeldung und ohne ZIP-Entpacken (Pixel 9a Host & OnePlus Pad 3 Receiver)."
          fi
`,
    },
    {
      path: 'README.md',
      name: 'README.md',
      category: 'root',
      language: 'markdown',
      summary: 'Komplette Build- und Betriebs-Dokumentation für Pixel 9a, OnePlus Pad 3 und Browser.',
      content: `# UltimateDisplay — Rust & Android Zweitbildschirm

Zwei native Android-Apps mit gemeinsamem **Rust-Kern** (\`libultimatedisplay.so\`), um den zweiten Android-Bildschirm eines Smartphones (z. B. **Google Pixel 9a**) per **USB-C (AOA v2)** oder **lokalem Netzwerk (LAN + Browser)** an ein Android-Tablet (z. B. **OnePlus Pad 3**) oder beliebige Browser mit **Touch-Rückübertragung** zu senden.

## Aktuelle Projekt-Konfiguration
- **Zielauflösung:** ${cfg.width} × ${cfg.height} px (${cfg.dpi} DPI)
- **Bildwiederholrate:** ${cfg.fps} Hz
- **Hardware-Codec:** ${cfg.codec.toUpperCase()} (${cfg.bitrateMbps} Mbit/s CBR Low-Latency)
- **LAN Native-Port:** TCP ${cfg.lanPort} (TCP_NODELAY + mDNS)
- **Browser HTTP/WebSocket-Port:** ${cfg.wsPort} (\`http://<smartphone-ip>:${cfg.wsPort}\`)

## Fertige APKs über GitHub Actions
1. Repository auf GitHub öffnen → Tab **Actions** → Workflow **Build Android APKs (Rust + Gradle)**.
2. Unter **Artifacts** beide APKs herunterladen:
   - \`UltimateDisplay-Host-Pixel9a-APK\` (Smartphone)
   - \`UltimateDisplay-Receiver-Tablet-APK\` (Tablet)
`,
    },
  ];
}
