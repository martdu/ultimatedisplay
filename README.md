# DisplayBridge — Rust & Android Zweitbildschirm

Zwei native Android-Apps mit gemeinsamem **Rust-Kern** (`libdisplaybridge.so`), um den zweiten Android-Bildschirm eines Smartphones (z. B. **Google Pixel 9a**) extrem effizient per **USB-C (AOA v2)** oder **lokalem Netzwerk (LAN + Browser)** an ein Android-Tablet (z. B. **OnePlus Pad 3**) oder beliebige Browser mit **vollwertiger Touch-Rückübertragung** zu senden.

## Aktuelle Projekt-Konfiguration
- **Zielauflösung:** 2400 × 1714 px (280 DPI)
- **Bildwiederholrate:** 120 Hz
- **Hardware-Codec:** HEVC (24 Mbit/s CBR Low-Latency)
- **LAN Native-Port:** TCP 8764 (TCP_NODELAY + mDNS)
- **Browser HTTP/WebSocket-Port:** 8765 (`http://<smartphone-ip>:8765`)

## Fertige APKs ohne lokale Installation über GitHub Actions bauen
1. Neues Repository auf GitHub anlegen (privat oder öffentlich).
2. Alle Dateien aus diesem Ordner inkl. `.github/workflows/build-apks.yml` hochladen/pushen.
3. Im GitHub-Repository oben auf den Tab **Actions** klicken → Workflow **Build Android APKs (Rust + Gradle)** öffnen.
4. Nach ca. 3–5 Minuten unter **Artifacts** die beiden fertigen APKs herunterladen:
   - `DisplayBridge-Host-Pixel9a-APK` (für das Pixel 9a)
   - `DisplayBridge-Receiver-Tablet-APK` (für das OnePlus Pad 3)

## Lokaler Schnellstart (optional)
```bash
rustup target add aarch64-linux-android
cargo install cargo-ndk
chmod +x scripts/build-rust-android.sh
./scripts/build-rust-android.sh
```
