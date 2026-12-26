import React, { useState } from 'react';
import { DEVICE_PRESETS, ProjectConfig, VideoCodec } from '../types/project';

interface ArchitectureViewProps {
  config: ProjectConfig;
  onUpdateConfig: (patch: Partial<ProjectConfig>) => void;
  onOpenCodeFile: (path: string) => void;
}

interface PipelineStage {
  id: string;
  direction: 'video' | 'touch';
  step: string;
  title: string;
  subtitle: string;
  tech: string;
  latencyUsbMs: number;
  latencyLanMs: number;
  description: string;
  filePath: string;
}

const PIPELINE_STAGES: PipelineStage[] = [
  {
    id: 'virtual-display',
    direction: 'video',
    step: '01',
    title: 'Android Zweitbildschirm',
    subtitle: 'Pixel 9a · DisplayManager',
    tech: 'VirtualDisplay → Surface',
    latencyUsbMs: 2.1,
    latencyLanMs: 2.1,
    description:
      'Erzeugt ein echtes, eigenständiges Android-Sekundärdisplay (Android Desktop-Modus / Presentation) mit der exakten Zielauflösung und DPI des Tablets. Das Surface wird direkt ohne GPU-Readback in den Encoder gebunden.',
    filePath: 'android-host/app/src/main/java/dev/ultimatedisplay/host/VirtualDisplayEngine.kt',
  },
  {
    id: 'hw-encode',
    direction: 'video',
    step: '02',
    title: 'Hardware-Encoder',
    subtitle: 'Tensor G4 · MediaCodec',
    tech: 'HEVC / H.264 · LOW_LATENCY=1',
    latencyUsbMs: 3.4,
    latencyLanMs: 3.4,
    description:
      'Komprimiert jeden Frame in Hardware mit CBR-Bitrate und Echtzeit-Priorität (KEY_PRIORITY=0). Über GetDirectBufferAddress übergibt die JNI-Brücke die NAL-Units ohne JVM-ByteArray-Kopie direkt an Rust.',
    filePath: 'rust/jni-bridge/src/lib.rs',
  },
  {
    id: 'rust-transport',
    direction: 'video',
    step: '03',
    title: 'Rust Transport-Kern',
    subtitle: 'libultimatedisplay.so',
    tech: 'USB-C AOA v2 / LAN TCP & WS',
    latencyUsbMs: 1.2,
    latencyLanMs: 4.8,
    description:
      'Ein einziger Rust-Tokio-Hub verteilt die geframten 16-Byte-Header-Pakete gleichzeitig über USB-C Bulk-Endpoints (raw File-Descriptor), native TCP_NODELAY-Sockets (Tablet) und WebSockets (Browser im WLAN).',
    filePath: 'rust/transport/src/lan_server.rs',
  },
  {
    id: 'hw-decode',
    direction: 'video',
    step: '04',
    title: 'Zero-Copy Decoder',
    subtitle: 'OnePlus Pad 3 / Browser',
    tech: 'MediaCodec Surface / WebCodecs',
    latencyUsbMs: 3.1,
    latencyLanMs: 4.2,
    description:
      'Auf dem OnePlus Pad 3 rendert MediaCodec direkt auf ein Fullscreen-SurfaceView (1-Frame-Queue). Im Browser dekodiert die native WebCodecs-API (VideoDecoder) hardwarebeschleunigt auf ein Canvas.',
    filePath: 'android-receiver/app/src/main/java/dev/ultimatedisplay/receiver/HardwareDecoderSurface.kt',
  },
  {
    id: 'touch-capture',
    direction: 'touch',
    step: '05',
    title: 'Touch- & Stylus-Erfassung',
    subtitle: 'Tablet & Browser Rückkanal',
    tech: '28-Byte Binärpaket',
    latencyUsbMs: 0.6,
    latencyLanMs: 2.1,
    description:
      'Erfasst bis zu 10 Finger, OnePlus Stylus-Druck und Mauszeiger, kompensiert Letterboxing und normalisiert Koordinaten auf 16-Bit-Ganzzahlen (0..65535) — ein komplettes Touch-Event belegt exakt 28 Byte.',
    filePath: 'android-receiver/app/src/main/java/dev/ultimatedisplay/receiver/TouchBackchannelView.kt',
  },
  {
    id: 'touch-inject',
    direction: 'touch',
    step: '06',
    title: 'Sekundär-Display Injection',
    subtitle: 'Pixel 9a · InputManager',
    tech: 'setDisplayId(virtualDisplayId)',
    latencyUsbMs: 0.9,
    latencyLanMs: 0.9,
    description:
      'Rust ruft den Kotlin-TouchInjector per JNI-Thread auf. Über Shizuku/ADB-Shell-Privilegien (ohne Root) wird MotionEvent.setDisplayId() exakt dem zweiten Bildschirm zugeordnet — alternativ greift der AccessibilityService.',
    filePath: 'android-host/app/src/main/java/dev/ultimatedisplay/host/TouchInjector.kt',
  },
];

export const ArchitectureView: React.FC<ArchitectureViewProps> = ({
  config,
  onUpdateConfig,
  onOpenCodeFile,
}) => {
  const [selectedStageId, setSelectedStageId] = useState<string>('rust-transport');
  const [compareLink, setCompareLink] = useState<'usb' | 'lan' | 'browser'>('usb');

  const selectedStage =
    PIPELINE_STAGES.find((s) => s.id === selectedStageId) ?? PIPELINE_STAGES[0];

  // Deterministic math for engineering throughput & latency budget
  const frameBudgetMs = 1000 / config.fps;
  const megapixelsPerSec = (config.width * config.height * config.fps) / 1_000_000;
  const codecEfficiency = config.codec === 'av1' ? 0.72 : config.codec === 'hevc' ? 0.85 : 1.15;
  const recommendedMbps = Math.max(
    8,
    Math.min(60, Math.round((megapixelsPerSec / 18) * codecEfficiency))
  );
  const bytesPerFrameAvg = Math.round(((config.bitrateMbps * 1_000_000) / 8) / config.fps);
  const videoLatencyMs =
    compareLink === 'usb' ? 9.8 : compareLink === 'lan' ? 14.5 : 19.2;
  const touchLatencyMs =
    compareLink === 'usb' ? 1.5 : compareLink === 'lan' ? 3.0 : 4.1;

  return (
    <div className="space-y-8">
      {/* Section Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Systemarchitektur · Pixel 9a Host · OnePlus Pad 3 & Browser Receiver
          </p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Zero-Copy Rust- & Android-Pipeline
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
            Wähle eine Stufe im Datenfluss, um die technische Umsetzung und die zugehörige
            Rust- oder Kotlin-Datei im Monorepo direkt zu inspizieren.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start lg:self-auto shrink-0">
          {(
            [
              { id: 'usb', label: 'USB-C AOA v2' },
              { id: 'lan', label: 'WLAN 6E (Tablet)' },
              { id: 'browser', label: 'WLAN (Browser)' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setCompareLink(item.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                compareLink === item.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Interactive Pipeline Diagram & Stage Detail */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-6 border-b border-slate-200">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Video-Vorwärtskanal (Smartphone → Monitor)
            </h2>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              Ziel-Latenz Glas-zu-Glas: ~{videoLatencyMs.toFixed(1)} ms
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {PIPELINE_STAGES.filter((s) => s.direction === 'video').map((stage) => {
              const active = stage.id === selectedStage.id;
              const ms = compareLink === 'usb' ? stage.latencyUsbMs : stage.latencyLanMs;
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => setSelectedStageId(stage.id)}
                  className={`text-left p-4 rounded-lg border transition-colors cursor-pointer ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50/70 text-slate-900 border-slate-200 hover:border-slate-400'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className={active ? 'text-blue-400' : 'text-slate-400'}>
                      {stage.step}.
                    </span>
                    <span className={active ? 'text-slate-300' : 'text-slate-500'}>
                      ~{ms.toFixed(1)} ms
                    </span>
                  </div>
                  <div className="mt-2 text-sm font-semibold">{stage.title}</div>
                  <div className={`mt-0.5 text-xs ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                    {stage.subtitle}
                  </div>
                  <div
                    className={`mt-2.5 text-[11px] font-mono ${
                      active ? 'text-blue-300' : 'text-slate-600'
                    }`}
                  >
                    {stage.tech}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between mt-6 mb-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Touch- & Stylus-Rückkanal (Monitor → Smartphone)
            </h2>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              Eingabe-Latenz: ~{touchLatencyMs.toFixed(1)} ms · 28 Byte/Event
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {PIPELINE_STAGES.filter((s) => s.direction === 'touch').map((stage) => {
              const active = stage.id === selectedStage.id;
              const ms = compareLink === 'usb' ? stage.latencyUsbMs : stage.latencyLanMs;
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => setSelectedStageId(stage.id)}
                  className={`text-left p-4 rounded-lg border transition-colors cursor-pointer ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50/70 text-slate-900 border-slate-200 hover:border-slate-400'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className={active ? 'text-blue-400' : 'text-slate-400'}>
                      {stage.step}.
                    </span>
                    <span className={active ? 'text-slate-300' : 'text-slate-500'}>
                      ~{ms.toFixed(1)} ms
                    </span>
                  </div>
                  <div className="mt-2 text-sm font-semibold">{stage.title}</div>
                  <div className={`mt-0.5 text-xs ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                    {stage.subtitle}
                  </div>
                  <div
                    className={`mt-2.5 text-[11px] font-mono ${
                      active ? 'text-blue-300' : 'text-slate-600'
                    }`}
                  >
                    {stage.tech}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Stage Inspector Footer */}
        <div className="p-6 bg-slate-50 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="max-w-3xl">
            <div className="text-xs font-mono text-slate-500">
              Stufe {selectedStage.step} · {selectedStage.subtitle} · {selectedStage.tech}
            </div>
            <h3 className="mt-1 text-base font-semibold text-slate-900">{selectedStage.title}</h3>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
              {selectedStage.description}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenCodeFile(selectedStage.filePath)}
            className="px-4 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start md:self-center cursor-pointer"
          >
            Quellcode öffnen
          </button>
        </div>
      </div>

      {/* Bandwidth & Frame Budget Configurator + Hardware Comparison */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Interactive Stream Budget Calculator */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Durchsatz- & Frame-Budget-Rechner
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Änderungen aktualisieren automatisch die Konstanten im exportierbaren Rust- & Android-Code.
            </p>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Geräte-Preset
                </label>
                <select
                  value={
                    DEVICE_PRESETS.find(
                      (p) => p.width === config.width && p.height === config.height && p.fps === config.fps
                    )?.id ?? ''
                  }
                  onChange={(e) => {
                    const p = DEVICE_PRESETS.find((x) => x.id === e.target.value);
                    if (p) {
                      onUpdateConfig({
                        width: p.width,
                        height: p.height,
                        dpi: p.dpi,
                        fps: p.fps,
                        bitrateMbps: p.bitrateMbps,
                      });
                    }
                  }}
                  className="w-full text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 outline-none focus:border-blue-600"
                >
                  {DEVICE_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Hardware-Codec
                </label>
                <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                  {(['hevc', 'h264', 'av1'] as VideoCodec[]).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => onUpdateConfig({ codec: c })}
                      className={`py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                        config.codec === c
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {c.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-medium text-slate-600">Ziel-Bitrate</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {config.bitrateMbps} Mbit/s
                  </span>
                </div>
                <input
                  type="range"
                  min={6}
                  max={60}
                  step={2}
                  value={config.bitrateMbps}
                  onChange={(e) => onUpdateConfig({ bitrateMbps: Number(e.target.value) })}
                  className="w-full accent-blue-600"
                />
                <div className="mt-1 text-[11px] text-slate-400 font-mono tabular-nums">
                  Empfohlen für {config.width}×{config.height}@{config.fps}Hz: ~{recommendedMbps} Mbit/s
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-medium text-slate-600">Bildwiederholrate</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {config.fps} Hz
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-lg">
                  {[60, 90, 120, 144].map((hz) => (
                    <button
                      key={hz}
                      type="button"
                      onClick={() => onUpdateConfig({ fps: hz })}
                      className={`py-1.5 text-xs font-mono font-medium rounded-md transition-colors cursor-pointer ${
                        config.fps === hz
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {hz}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-5 border-t border-slate-200 grid grid-cols-3 gap-4">
            <div>
              <div className="text-xs text-slate-500">Frame-Budget</div>
              <div className="mt-1 text-lg font-bold font-mono text-slate-900 tabular-nums">
                {frameBudgetMs.toFixed(2)} ms
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Pixel-Durchsatz</div>
              <div className="mt-1 text-lg font-bold font-mono text-slate-900 tabular-nums">
                {megapixelsPerSec.toFixed(0)} MP/s
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Ø Frame-Größe</div>
              <div className="mt-1 text-lg font-bold font-mono text-slate-900 tabular-nums">
                {(bytesPerFrameAvg / 1024).toFixed(1)} KB
              </div>
            </div>
          </div>
        </div>

        {/* Concrete Engineering Decisions Table */}
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-base font-semibold text-slate-900">
            Hardware- & Android-Designentscheidungen
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Abgestimmt auf Google Pixel 9a (Android 15/16, Tensor G4) & OnePlus Pad 3 (Snapdragon 8 Elite).
          </p>

          <div className="mt-4 divide-y divide-slate-100 text-sm">
            <div className="py-3">
              <div className="font-medium text-slate-900">
                Warum Rust + MediaCodec statt reinem Kotlin oder FFmpeg?
              </div>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                Video-Encodierung bleibt zu 100 % in der Hardware-Engine (Tensor G4 / Snapdragon), während
                Rust den gesamten Paket-Framing-, USB-FD-, Socket-, WebSocket- und Touch-Hot-Path ohne
                JVM Garbage-Collector-Pausen übernimmt.
              </p>
            </div>
            <div className="py-3">
              <div className="font-medium text-slate-900">
                USB-C Direktverbindung (AOA v2) ohne Root & ohne ADB
              </div>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                Das OnePlus Pad 3 agiert als USB-Host und schaltet das Pixel 9a per AOA v2 Control-Transfer
                (Befehle 51/52/53) in den Accessory-Bulk-Modus. Der rohe File-Descriptor geht per{' '}
                <code className="text-[11px] bg-slate-100 px-1 py-0.5 rounded">detachFd()</code> direkt an Rust.
              </p>
            </div>
            <div className="py-3">
              <div className="font-medium text-slate-900">
                Touch-Rückübertragung gezielt auf Display #2
              </div>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                Android trennt Eingaben pro Display-ID. Mit Shizuku (einmalige WLAN-ADB-Freigabe ohne Root)
                injiziert <code className="text-[11px] bg-slate-100 px-1 py-0.5 rounded">TouchInjector.kt</code>{' '}
                echtes 10-Finger Multi-Touch & Stylus-Druck direkt auf{' '}
                <code className="text-[11px] bg-slate-100 px-1 py-0.5 rounded">virtualDisplayId</code>.
              </p>
            </div>
            <div className="py-3">
              <div className="font-medium text-slate-900">
                Browser-Zugriff im lokalen Netzwerk ohne Zusatzsoftware
              </div>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                Die Rust-Library enthält einen eingebetteten HTTP/WebSocket-Server auf Port{' '}
                <span className="font-mono tabular-nums">{config.wsPort}</span>. Jedes Gerät im WLAN öffnet
                einfach die lokale IP des Pixel 9a und dekodiert den Stream per WebCodecs im Browser.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
