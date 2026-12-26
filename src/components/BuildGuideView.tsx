import React, { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { ProjectConfig } from '../types/project';

interface BuildGuideViewProps {
  config: ProjectConfig;
  onDownloadZip: () => void;
  isExporting: boolean;
}

interface CommandBlock {
  id: string;
  step: string;
  title: string;
  note: string;
  command: string;
}

export const BuildGuideView: React.FC<BuildGuideViewProps> = ({
  config,
  onDownloadZip,
  isExporting,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const steps: CommandBlock[] = [
    {
      id: 'github-cloud-build',
      step: '01',
      title: 'Fertige APKs kostenlos über GitHub Actions bauen (ohne Android Studio / Rust)',
      note: 'Der Workflow .github/workflows/build-apks.yml ist bereits im ZIP enthalten und erstellt beide fertigen APKs in der Cloud.',
      command: `# 1. Projekt-ZIP entpacken und in den Ordner wechseln
unzip ultimatedisplay-*.zip && cd ultimatedisplay-rust-android

# 2. Neues GitHub-Repository (privat oder öffentlich) anlegen und pushen
git init -b main
git add .
git commit -m "Initial UltimateDisplay Rust + Android project"
git remote add origin https://github.com/<DEIN-NUTZERNAME>/ultimatedisplay.git
git push -u origin main

# 3. Auf GitHub im Tab "Actions" -> "Build Android APKs (Rust + Gradle)"
#    Nach ca. 3-5 Min. unten unter "Artifacts" beide APKs herunterladen!`,
    },
    {
      id: 'rust-toolchain',
      step: '02',
      title: 'Alternativ lokal: Rust Android-Target & cargo-ndk einrichten',
      note: 'Nur nötig, wenn du die APKs lokal auf deinem eigenen PC statt über GitHub Actions bauen willst.',
      command: `rustup target add aarch64-linux-android
cargo install cargo-ndk
chmod +x scripts/build-rust-android.sh
./scripts/build-rust-android.sh`,
    },
    {
      id: 'build-apks',
      step: '03',
      title: 'Lokaler APK-Build (optional)',
      note: 'Host-App für Pixel 9a und Receiver-App für OnePlus Pad 3 lokal bauen.',
      command: `# Host-App für Pixel 9a bauen
cd android-host && gradle assembleDebug

# Receiver-App für OnePlus Pad 3 bauen
cd ../android-receiver && gradle assembleDebug`,
    },
    {
      id: 'touch-enable',
      step: '04',
      title: 'Touch-Rückkanal für Display #2 freischalten (ohne Root)',
      note: 'Empfohlen für volles 10-Finger Multi-Touch & Stylus-Druck auf dem virtuellen Zweitbildschirm.',
      command: `# Option A (empfohlen): Shizuku-App auf Pixel 9a per WLAN-Debugging starten und UltimateDisplay autorisieren.
# Option B (Entwickler-Test über USB-ADB): Desktop-Modus für Sekundärdisplays aktivieren:
adb shell settings put global force_desktop_mode_on_external_displays 1
adb shell settings put global enable_freeform_support 1`,
    },
    {
      id: 'connect-modes',
      step: '05',
      title: 'Verbindung per USB-C oder lokalem Netzwerk (Browser & Tablet)',
      note: 'Alle Modi laufen parallel über denselben Rust-StreamHub auf dem Smartphone.',
      command: `# 1. USB-C Direktverbindung (niedrigste Latenz < 10 ms):
#    USB-C 3.2 Datenkabel zwischen Pixel 9a und OnePlus Pad 3 stecken -> AOA v2 startet automatisch.

# 2. Lokales WLAN (OnePlus Pad 3):
#    Receiver-App findet das Pixel 9a automatisch via mDNS (_ultimatedisplay._tcp.local. Port ${config.lanPort}).

# 3. Beliebiger Browser im lokalen Netzwerk (PC, Laptop, zweites Tablet):
#    Im Browser öffnen: http://<PIXEL-9A-LAN-IP>:${config.wsPort}`,
    },
  ];

  const copyCommand = async (id: string, cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Build-Anleitung · Android NDK r27+ · Rust 2021 · API 31–35
          </p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Kompilieren & auf Geräten starten
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
            In fünf Schritten vom exportierten Monorepo zur laufenden Zweitbildschirm-Verbindung
            zwischen Pixel 9a, OnePlus Pad 3 und Browsern im lokalen Netzwerk.
          </p>
        </div>

        <button
          type="button"
          onClick={onDownloadZip}
          disabled={isExporting}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start lg:self-auto cursor-pointer"
        >
          <Download className="w-4 h-4" />
          {isExporting ? 'Erzeuge ZIP…' : 'Projekt-ZIP herunterladen'}
        </button>
      </div>

      {/* Step Cards */}
      <div className="space-y-4">
        {steps.map((item) => (
          <section
            key={item.id}
            className="bg-white border border-slate-200 rounded-xl overflow-hidden"
          >
            <div className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div>
                <div className="text-xs font-mono text-slate-400">Schritt {item.step}</div>
                <h2 className="mt-0.5 text-base font-semibold text-slate-900">{item.title}</h2>
                <p className="mt-1 text-xs text-slate-600">{item.note}</p>
              </div>
              <button
                type="button"
                onClick={() => copyCommand(item.id, item.command)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start cursor-pointer"
              >
                {copiedId === item.id ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    Kopiert
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Befehle kopieren
                  </>
                )}
              </button>
            </div>
            <div className="px-5 py-4 bg-[#0D1117] border-t border-slate-800 overflow-x-auto">
              <pre className="text-xs font-mono leading-relaxed text-slate-200">
                <code>{item.command}</code>
              </pre>
            </div>
          </section>
        ))}
      </div>

      {/* Praxishinweise für Pixel 9a & OnePlus Pad 3 */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <h2 className="text-base font-semibold text-slate-900">
          Wichtige Hinweise für maximale Performance im Alltag
        </h2>
        <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-6 text-xs text-slate-600 leading-relaxed">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">USB-C Kabelwahl</h3>
            <p className="mt-1.5">
              Verwende ein USB-3.2-Datenkabel (mind. 5 Gbit/s), kein reines USB-2.0-Ladekabel. Bei
              USB 2.0 ist die Bandbreite zwar für 24 Mbit/s ausreichend, aber USB 3.2 reduziert den
              Bulk-Transfer-Jitter deutlich.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900">OnePlus Pad 3 · 7:5 Format</h3>
            <p className="mt-1.5">
              Das voreingestellte Profil <span className="font-mono">2400×1714 @ 120 Hz</span> trifft
              exakt das 7:5-Seitenverhältnis des OnePlus Pad 3 ohne schwarze Balken und halbiert
              gleichzeitig die Pixel-Last gegenüber vollem 3.4K für dauerhaft kühle Temperaturen.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Browser-Kompatibilität</h3>
            <p className="mt-1.5">
              Für den LAN-Browser-Zugriff unter <span className="font-mono">http://&lt;ip&gt;:{config.wsPort}</span>{' '}
              nutze Chrome, Edge oder Safari 16.4+ (WebCodecs Hardware-VideoDecoder). Wenn ein Browser
              HEVC nicht unterstützt, im Code-Studio auf H.264 umschalten.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
