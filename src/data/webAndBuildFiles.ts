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
      <strong>UltimateDisplay v2.3.1</strong>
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
      <small id="waitHint">Öffne UltimateDisplay Host (v2.3.1) auf dem Smartphone, tippe auf „Echten Android-Desktop starten“ und wähle oben bei Bedarf deine Wunsch-Auflösung.</small>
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
      path: 'android-signing/ultimatedisplay-signing.p12.b64',
      name: 'ultimatedisplay-signing.p12.b64',
      category: 'root',
      language: 'markdown',
      summary: 'Dauerhafter deterministischer Android-Signatur-Keystore (PKCS12, SHA-256: 183e44db...e546), damit APK-Updates ohne Deinstallation immer funktionieren.',
      content: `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
Iim8i6Z5yMztV2YECNV86uPRfuonAgIIAA==
`,
    },
    {
      path: '.github/workflows/build-apks.yml',
      name: 'build-apks.yml',
      category: 'root',
      language: 'yaml',
      summary: 'GitHub Actions Workflow: Signiert beide APKs dauerhaft mit dem im Repo verankerten Keystore und prüft den SHA-256-Fingerabdruck via apksigner.',
      content: `name: Build Android APKs (Rust + Gradle)

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  build-apks:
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

      - name: Dauerhaften Signatur-Keystore für direkte Updates vorbereiten
        env:
          UD_KEYSTORE_BASE64: \${{ secrets.UD_KEYSTORE_BASE64 }}
          UD_KEYSTORE_PASS: \${{ secrets.UD_KEYSTORE_PASS }}
          UD_KEY_ALIAS: \${{ secrets.UD_KEY_ALIAS }}
          UD_KEY_PASS: \${{ secrets.UD_KEY_PASS }}
        run: |
          mkdir -p "\$HOME/.android" android-signing
          KEYSTORE="\$HOME/.android/ultimatedisplay-signing.p12"
          STORE_PASS="\${UD_KEYSTORE_PASS:-ultimatedisplay-update-key}"
          KEY_ALIAS="\${UD_KEY_ALIAS:-ultimatedisplay}"
          KEY_PASS="\${UD_KEY_PASS:-\$STORE_PASS}"

          if [ -n "\${UD_KEYSTORE_BASE64:-}" ]; then
            echo "\$UD_KEYSTORE_BASE64" | base64 -d > "\$KEYSTORE"
            echo "UD_EXPECTED_SHA256=" >> "\$GITHUB_ENV"
            echo "Eigener Signatur-Keystore aus GitHub Secret geladen."
          else
            base64 -d android-signing/ultimatedisplay-signing.p12.b64 > "\$KEYSTORE"
            cp "\$KEYSTORE" android-signing/ultimatedisplay-signing.p12
            echo "UD_EXPECTED_SHA256=183e44dbba295922d6a9d6aac631ed5ca614a4b147b390d2e8ad1f54efd4e546" >> "\$GITHUB_ENV"
            echo "Dauerhafter Repo-Signatur-Keystore geladen (100% stabil für direkte App-Updates)."
          fi

          # Sofort prüfen, ob Java 17 den Keystore sauber lesen kann
          keytool -list -storetype PKCS12 -keystore "\$KEYSTORE" -storepass "\$STORE_PASS" -alias "\$KEY_ALIAS"

          echo "UD_KEYSTORE_PATH=\$KEYSTORE" >> "\$GITHUB_ENV"
          echo "UD_KEYSTORE_PASS=\$STORE_PASS" >> "\$GITHUB_ENV"
          echo "UD_KEY_ALIAS=\$KEY_ALIAS" >> "\$GITHUB_ENV"
          echo "UD_KEY_PASS=\$KEY_PASS" >> "\$GITHUB_ENV"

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
        run: gradle assembleDebug -PudVersionCode=\$((200 + \${{ github.run_number }})) --no-daemon

      - name: Receiver-APK (OnePlus Pad 3) bauen
        working-directory: android-receiver
        run: gradle assembleDebug -PudVersionCode=\$((200 + \${{ github.run_number }})) --no-daemon

      - name: APK-Signatur & Update-Kompatibilität verbindlich prüfen
        run: |
          APKSIGNER="\${ANDROID_HOME}/build-tools/35.0.0/apksigner"
          for APK in android-host/app/build/outputs/apk/debug/app-debug.apk android-receiver/app/build/outputs/apk/debug/app-debug.apk; do
            echo "Prüfe Signatur von \$APK:"
            INFO="\$("\$APKSIGNER" verify --print-certs "\$APK")"
            echo "\$INFO"
            if [ -n "\${UD_EXPECTED_SHA256:-}" ]; then
              ACTUAL="\$(echo "\$INFO" | grep -i 'SHA-256 digest:' | head -n 1 | awk '{print \$NF}' | tr '[:upper:]' '[:lower:]')"
              if [ "\$ACTUAL" != "\$UD_EXPECTED_SHA256" ]; then
                echo "FEHLER: Unerwarteter APK-Signatur-Fingerabdruck (\$ACTUAL != \$UD_EXPECTED_SHA256)!"
                exit 1
              fi
            fi
          done
          echo "Beide APKs sind identisch und dauerhaft update-kompatibel signiert."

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
