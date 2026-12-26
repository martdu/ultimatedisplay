# UltimateDisplay — Rust & Android Zweitbildschirm

Zwei native Android-Apps mit gemeinsamem **Rust-Kern** (`libultimatedisplay.so`), um den zweiten Android-Bildschirm eines Smartphones (z. B. **Google Pixel 9a**) per **USB-C (AOA v2)** oder **lokalem Netzwerk (LAN + Browser)** an ein Android-Tablet (z. B. **OnePlus Pad 3**) oder beliebige Browser mit **Touch-Rückübertragung** zu senden.

## Aktuelle Projekt-Konfiguration
- **Zielauflösung:** 1920 × 1200 px (240 DPI)
- **Bildwiederholrate:** 60 Hz
- **Hardware-Codec:** H264 (16 Mbit/s CBR Low-Latency)
- **LAN Native-Port:** TCP 8764 (TCP_NODELAY + mDNS)
- **Browser HTTP/WebSocket-Port:** 8765 (`http://<smartphone-ip>:8765`)

## Fertige APKs über GitHub Actions
1. Repository auf GitHub öffnen → Tab **Actions** → Workflow **Build Android APKs (Rust + Gradle)**.
2. Unter **Artifacts** beide APKs herunterladen:
   - `UltimateDisplay-Host-Pixel9a-APK` (Smartphone)
   - `UltimateDisplay-Receiver-Tablet-APK` (Tablet)
