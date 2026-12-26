import { ProjectConfig, ProjectFile } from '../types/project';

export function buildWebAndRootFiles(cfg: ProjectConfig): ProjectFile[] {
  const codecString =
    cfg.codec === 'hevc'
      ? 'hev1.1.6.L120.90'
      : cfg.codec === 'av1'
      ? 'av01.0.08M.08'
      : 'avc1.640028';

  return [
    {
      path: 'web-client/index.html',
      name: 'index.html',
      category: 'web-client',
      language: 'html',
      summary: 'Eingebetteter Browser-Receiver (WebCodecs VideoDecoder + WebSocket + Touch/Maus-Rückkanal).',
      content: `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
  <title>DisplayBridge — Browser Monitor</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { background: #090d14; color: #e2e8f0; font-family: system-ui, -apple-system, sans-serif; height: 100vh; display: flex; flex-direction: column; overflow: hidden; }
    header { display: flex; align-items: center; justify-content: space-between; padding: 10px 16px; background: #111827; border-bottom: 1px solid #1f2937; font-size: 13px; }
    .controls { display: flex; gap: 8px; align-items: center; }
    button { background: #1e293b; color: #f8fafc; border: 1px solid #334155; padding: 6px 12px; border-radius: 6px; cursor: pointer; font-size: 12px; }
    button:hover { background: #2563eb; border-color: #2563eb; }
    main { flex: 1; display: grid; place-items: center; position: relative; touch-action: none; }
    canvas { max-width: 100%; max-height: 100%; background: #000; touch-action: none; cursor: crosshair; }
  </style>
</head>
<body>
  <header>
    <div><strong>DisplayBridge Browser-Receiver</strong> · <span id="status">Verbinde…</span></div>
    <div class="controls">
      <button onclick="sendNav(1)">Zurück</button>
      <button onclick="sendNav(2)">Home</button>
      <button onclick="sendNav(3)">Übersicht</button>
      <button onclick="document.documentElement.requestFullscreen()">Vollbild</button>
    </div>
  </header>
  <main>
    <canvas id="screen" width="${cfg.width}" height="${cfg.height}"></canvas>
  </main>

  <script>
    const canvas = document.getElementById('screen');
    const ctx = canvas.getContext('2d');
    const statusEl = document.getElementById('status');
    const wsUrl = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/stream';

    let ws;
    let decoder;
    let seq = 1;

    function initDecoder() {
      if (!('VideoDecoder' in window)) {
        statusEl.textContent = 'WebCodecs wird von diesem Browser nicht unterstützt (Chrome/Edge/Safari 16.4+ nutzen)';
        return;
      }
      decoder = new VideoDecoder({
        output: (frame) => {
          if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
            canvas.width = frame.displayWidth;
            canvas.height = frame.displayHeight;
          }
          ctx.drawImage(frame, 0, 0);
          frame.close();
        },
        error: (err) => console.error('Decoder-Fehler:', err)
      });
      decoder.configure({
        codec: '${codecString}',
        optimizeForLatency: true,
        hardwareAcceleration: 'prefer-hardware'
      });
    }

    function connect() {
      ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => { statusEl.textContent = 'Verbunden (' + location.host + ')'; };
      ws.onclose = () => { statusEl.textContent = 'Getrennt — verbinde neu…'; setTimeout(connect, 1500); };
      ws.onmessage = (ev) => {
        const view = new DataView(ev.data);
        if (view.byteLength < 20 || view.getUint8(0) !== 0x44 || view.getUint8(1) !== 0x42) return;
        const type = view.getUint8(3);
        if (type === 0x10 && decoder && decoder.state === 'configured') {
          const ptsUs = view.getUint32(8, false);
          const payloadLen = view.getUint32(12, false);
          const flags = view.getUint8(16);
          const isKey = (flags & 0x01) !== 0;
          const nal = new Uint8Array(ev.data, 20, payloadLen - 4);
          decoder.decode(new EncodedVideoChunk({
            type: isKey ? 'key' : 'delta',
            timestamp: ptsUs,
            data: nal
          }));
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

    initDecoder();
    connect();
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
      summary: 'Kompiliert libdisplaybridge.so für ARM64 (Pixel 9a & OnePlus Pad 3) und kopiert es in beide APKs.',
      content: `#!/usr/bin/env bash
set -euo pipefail

echo ">> Baue DisplayBridge Rust Core (aarch64-linux-android, Release + LTO)..."

# Voraussetzungen einmalig installieren:
#   rustup target add aarch64-linux-android
#   cargo install cargo-ndk

cargo ndk \\
  --target aarch64-linux-android \\
  --platform 31 \\
  --output-dir android-host/app/src/main/jniLibs \\
  build --release -p displaybridge-jni

mkdir -p android-receiver/app/src/main/jniLibs/arm64-v8a
cp android-host/app/src/main/jniLibs/arm64-v8a/libdisplaybridge.so \\
   android-receiver/app/src/main/jniLibs/arm64-v8a/libdisplaybridge.so

echo ">> Fertig! libdisplaybridge.so liegt in android-host und android-receiver bereit."
`,
    },
    {
      path: '.github/workflows/build-apks.yml',
      name: 'build-apks.yml',
      category: 'root',
      language: 'yaml',
      summary: 'GitHub Actions Workflow: Baut libdisplaybridge.so + beide fertigen Android-APKs automatisch in der Cloud.',
      content: `name: Build Android APKs (Rust + Gradle)

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  build-apks:
    runs-on: ubuntu-latest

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

      - name: Android SDK & NDK r27 installieren
        uses: android-actions/setup-android@v3

      - name: Android NDK & API 35 Plattform installieren
        run: |
          yes | sdkmanager --licenses > /dev/null || true
          sdkmanager "ndk;27.2.12479018" "platforms;android-35" "build-tools;35.0.0"
          echo "ANDROID_NDK_HOME=${'${ANDROID_HOME:-$ANDROID_SDK_ROOT}'}/ndk/27.2.12479018" >> "$GITHUB_ENV"

      - name: Rust-Bibliothek (libdisplaybridge.so) für ARM64 bauen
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

      - name: Host-APK (Pixel 9a) als Download bereitstellen
        uses: actions/upload-artifact@v4
        with:
          name: DisplayBridge-Host-Pixel9a-APK
          path: android-host/app/build/outputs/apk/debug/app-debug.apk

      - name: Receiver-APK (OnePlus Pad 3) als Download bereitstellen
        uses: actions/upload-artifact@v4
        with:
          name: DisplayBridge-Receiver-Tablet-APK
          path: android-receiver/app/build/outputs/apk/debug/app-debug.apk
`,
    },
    {
      path: 'README.md',
      name: 'README.md',
      category: 'root',
      language: 'markdown',
      summary: 'Komplette Build- und Betriebs-Dokumentation für Pixel 9a, OnePlus Pad 3 und Browser.',
      content: `# DisplayBridge — Rust & Android Zweitbildschirm

Zwei native Android-Apps mit gemeinsamem **Rust-Kern** (\`libdisplaybridge.so\`), um den zweiten Android-Bildschirm eines Smartphones (z. B. **Google Pixel 9a**) extrem effizient per **USB-C (AOA v2)** oder **lokalem Netzwerk (LAN + Browser)** an ein Android-Tablet (z. B. **OnePlus Pad 3**) oder beliebige Browser mit **vollwertiger Touch-Rückübertragung** zu senden.

## Aktuelle Projekt-Konfiguration
- **Zielauflösung:** ${cfg.width} × ${cfg.height} px (${cfg.dpi} DPI)
- **Bildwiederholrate:** ${cfg.fps} Hz
- **Hardware-Codec:** ${cfg.codec.toUpperCase()} (${cfg.bitrateMbps} Mbit/s CBR Low-Latency)
- **LAN Native-Port:** TCP ${cfg.lanPort} (TCP_NODELAY + mDNS)
- **Browser HTTP/WebSocket-Port:** ${cfg.wsPort} (\`http://<smartphone-ip>:${cfg.wsPort}\`)

## Fertige APKs ohne lokale Installation über GitHub Actions bauen
1. Neues Repository auf GitHub anlegen (privat oder öffentlich).
2. Alle Dateien aus diesem Ordner inkl. \`.github/workflows/build-apks.yml\` hochladen/pushen.
3. Im GitHub-Repository oben auf den Tab **Actions** klicken → Workflow **Build Android APKs (Rust + Gradle)** öffnen.
4. Nach ca. 3–5 Minuten unter **Artifacts** die beiden fertigen APKs herunterladen:
   - \`DisplayBridge-Host-Pixel9a-APK\` (für das Pixel 9a)
   - \`DisplayBridge-Receiver-Tablet-APK\` (für das OnePlus Pad 3)

## Lokaler Schnellstart (optional)
\`\`\`bash
rustup target add aarch64-linux-android
cargo install cargo-ndk
chmod +x scripts/build-rust-android.sh
./scripts/build-rust-android.sh
\`\`\`
`,
    },
  ];
}
