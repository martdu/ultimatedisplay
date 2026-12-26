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
    header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 16px; background: #111827; border-bottom: 1px solid #1f2937; font-size: 13px; flex-wrap: wrap; }
    .meta { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .controls { display: flex; gap: 8px; align-items: center; flex-shrink: 0; }
    button { background: #1e293b; color: #f8fafc; border: 1px solid #334155; padding: 6px 12px; border-radius: 6px; cursor: pointer; font-size: 12px; }
    button:hover { background: #2563eb; border-color: #2563eb; }
    main { flex: 1; display: grid; place-items: center; position: relative; touch-action: none; background: #05080f; overflow: hidden; }
    canvas { max-width: 100%; max-height: 100%; background: #000; touch-action: none; cursor: crosshair; }
    #waiting { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 24px; text-align: center; pointer-events: none; color: #cbd5e1; background: rgba(5, 8, 15, 0.78); }
    #waiting small { color: #94a3b8; max-width: 460px; line-height: 1.5; }
  </style>
</head>
<body>
  <header>
    <div class="meta">
      <strong>UltimateDisplay v2.0.1</strong>
      <span id="status">Verbinde…</span>
      <span id="mode" style="color:#60a5fa;font-family:monospace;"></span>
      <span id="fps" style="color:#94a3b8;font-family:monospace;">0 FPS</span>
    </div>
    <div class="controls">
      <button onclick="requestMode(2)">HTTP-Stream</button>
      <button onclick="sendNav(1)">Zurück</button>
      <button onclick="sendNav(2)">Home</button>
      <button onclick="sendNav(3)">Übersicht</button>
      <button onclick="document.documentElement.requestFullscreen()">Vollbild</button>
    </div>
  </header>
  <main>
    <canvas id="screen" width="${cfg.width}" height="${cfg.height}"></canvas>
    <div id="waiting">
      <div id="waitTitle" style="font-size:16px;font-weight:600;">Warte auf Android-Desktop vom Smartphone…</div>
      <small id="waitHint">Öffne UltimateDisplay Host (v2.0.1) auf dem Smartphone, kopple einmalig WLAN-Debugging und tippe auf „Echten Android-Desktop starten“.</small>
    </div>
  </main>

  <script>
    const canvas = document.getElementById('screen');
    const ctx = canvas.getContext('2d');
    const statusEl = document.getElementById('status');
    const modeEl = document.getElementById('mode');
    const fpsEl = document.getElementById('fps');
    const waitingEl = document.getElementById('waiting');
    const waitTitleEl = document.getElementById('waitTitle');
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

    function markFrameRendered() {
      frameCount++;
      totalRendered++;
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
          frame.close();
          markFrameRendered();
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

    // modeCode: 1 = Hardware H.264/HEVC (WebCodecs), 2 = Universeller HTTP-JPEG-Stream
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

    function renderJpegBytes(jpegBytes) {
      if (decodingJpeg) return;
      decodingJpeg = true;
      const blob = new Blob([jpegBytes], { type: 'image/jpeg' });
      if ('createImageBitmap' in window) {
        createImageBitmap(blob).then((bmp) => {
          if (canvas.width !== bmp.width || canvas.height !== bmp.height) {
            canvas.width = bmp.width;
            canvas.height = bmp.height;
          }
          ctx.drawImage(bmp, 0, 0);
          bmp.close();
          markFrameRendered();
          decodingJpeg = false;
        }).catch(() => { decodingJpeg = false; });
      } else {
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
          if (canvas.width !== img.naturalWidth || canvas.height !== img.naturalHeight) {
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
          }
          ctx.drawImage(img, 0, 0);
          URL.revokeObjectURL(url);
          markFrameRendered();
          decodingJpeg = false;
        };
        img.onerror = () => { URL.revokeObjectURL(url); decodingJpeg = false; };
        img.src = url;
      }
    }

    function connect() {
      waitingForKey = true;
      ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => {
        statusEl.textContent = 'Verbunden (' + location.host + ')';
        requestMode(useJpegFallback ? 2 : 1);
        // Falls WebCodecs nach 2 Sekunden noch kein Frame gerendert hat -> automatisch auf HTTP-JPEG umschalten
        setTimeout(() => {
          if (totalRendered === 0 && !useJpegFallback) {
            requestMode(2);
          }
        }, 2000);
      };
      ws.onclose = () => {
        statusEl.textContent = 'Getrennt — verbinde neu…';
        setTimeout(connect, 1500);
      };
      ws.onmessage = (ev) => {
        const view = new DataView(ev.data);
        if (view.byteLength < 16 || view.getUint8(0) !== 0x44 || view.getUint8(1) !== 0x42) return;
        const type = view.getUint8(3);
        const payloadLen = view.getUint32(12, false);
        rxPackets++;
        if (totalRendered === 0 && waitTitleEl) {
          waitTitleEl.textContent = 'Verbunden · ' + rxPackets + ' Pakete empfangen (Typ 0x' + type.toString(16) + ')…';
        }

        // 0x12: Universeller HTTP-JPEG-Frame (funktioniert in JEDEM Browser über http://)
        if (type === 0x12 && payloadLen > 0) {
          const jpg = new Uint8Array(ev.data, 16, payloadLen);
          renderJpegBytes(jpg);
          return;
        }

        // 0x10: Hardware H.264/HEVC für WebCodecs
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

    function sendTouch(action, e) {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      const rect = canvas.getBoundingClientRect();
      const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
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

    canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); sendTouch(0, e); });
    canvas.addEventListener('pointermove', (e) => { if (e.buttons > 0 || e.pointerType === 'touch') sendTouch(1, e); });
    canvas.addEventListener('pointerup', (e) => sendTouch(2, e));
    canvas.addEventListener('pointercancel', (e) => sendTouch(3, e));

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
        run: gradle assembleDebug --no-daemon

      - name: Receiver-APK (OnePlus Pad 3) bauen
        working-directory: android-receiver
        run: gradle assembleDebug --no-daemon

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
