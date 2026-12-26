import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Circle,
  Maximize2,
  Minimize2,
  MousePointer2,
  PenTool,
  Plug,
  RotateCw,
  Smartphone,
  Square,
  Terminal,
  Trash2,
  Unplug,
  Wifi,
} from 'lucide-react';
import {
  DEVICE_PRESETS,
  EncodedPacketLog,
  ProjectConfig,
  ToolType,
  TouchAction,
} from '../types/project';
import {
  decodeServerPacket,
  encodeDisplayConfig,
  encodeNavPacket,
  encodeTouchPacket,
  formatHexPreview,
  NavCommand,
  PacketType,
} from '../utils/protocol';

interface BrowserReceiverViewProps {
  config: ProjectConfig;
  onUpdateConfig: (patch: Partial<ProjectConfig>) => void;
}

interface DesktopWindow {
  id: string;
  title: string;
  appType: 'notes' | 'terminal' | 'browser';
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  minimized: boolean;
}

interface DrawStroke {
  points: Array<{ x: number; y: number }>;
  tool: ToolType;
}

interface TouchRipple {
  id: number;
  nx: number;
  ny: number;
  px: number;
  py: number;
  createdAt: number;
  tool: ToolType;
}

type ReceiverMode = 'preview' | 'lan';
type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export const BrowserReceiverView: React.FC<BrowserReceiverViewProps> = ({
  config,
  onUpdateConfig,
}) => {
  const [mode, setMode] = useState<ReceiverMode>('preview');
  const [toolType, setToolType] = useState<ToolType>('finger');
  const [isPortrait, setIsPortrait] = useState(false);
  const [showInspector, setShowInspector] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // LAN WebSocket state
  const [lanHost, setLanHost] = useState('192.168.178.42');
  const [connState, setConnState] = useState<ConnectionState>('disconnected');
  const [connMessage, setConnMessage] = useState<string>(
    'Bereit für LAN-Verbindung zum Pixel 9a Host-Server.'
  );
  const [decodedFrames, setDecodedFrames] = useState(0);
  const [txPacketCount, setTxPacketCount] = useState(0);

  // Interactive Secondary Desktop Preview state (normalized 0..1 coordinates)
  const [windows, setWindows] = useState<DesktopWindow[]>([
    {
      id: 'win-notes',
      title: 'Notizen · Stylus & Touch-Test',
      appType: 'notes',
      x: 0.04,
      y: 0.08,
      w: 0.48,
      h: 0.72,
      z: 2,
      minimized: false,
    },
    {
      id: 'win-term',
      title: 'Pixel 9a · Rust Transport Log',
      appType: 'terminal',
      x: 0.54,
      y: 0.11,
      w: 0.42,
      h: 0.66,
      z: 1,
      minimized: false,
    },
  ]);
  const [strokes, setStrokes] = useState<DrawStroke[]>([]);
  const [activeStroke, setActiveStroke] = useState<DrawStroke | null>(null);
  const [ripples, setRipples] = useState<TouchRipple[]>([]);
  const [lastPointer, setLastPointer] = useState<{
    px: number;
    py: number;
    nx: number;
    ny: number;
    active: boolean;
  }>({ px: 0, py: 0, nx: 0, ny: 0, active: false });
  const [packetLogs, setPacketLogs] = useState<EncodedPacketLog[]>([]);
  const [navToast, setNavToast] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const displaySurfaceRef = useRef<HTMLDivElement | null>(null);
  const lanCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const decoderRef = useRef<VideoDecoder | null>(null);
  const logIdRef = useRef(1);
  const dragRef = useRef<{
    winId: string;
    startNx: number;
    startNy: number;
    origX: number;
    origY: number;
  } | null>(null);

  const effectiveWidth = isPortrait ? config.height : config.width;
  const effectiveHeight = isPortrait ? config.width : config.height;
  const webCodecsSupported = typeof window !== 'undefined' && 'VideoDecoder' in window;

  const pushLog = useCallback(
    (
      direction: 'tx' | 'rx',
      kind: EncodedPacketLog['kind'],
      bytes: Uint8Array,
      summary: string
    ) => {
      const now = new Date();
      const timestamp = now.toTimeString().slice(0, 8) + '.' + String(now.getMilliseconds()).padStart(3, '0');
      const entry: EncodedPacketLog = {
        id: logIdRef.current++,
        timestamp,
        direction,
        kind,
        bytes: bytes.length,
        summary,
        hex: formatHexPreview(bytes, 28),
      };
      setPacketLogs((prev) => [entry, ...prev].slice(0, 40));
    },
    []
  );

  // Clean up expired touch ripples
  useEffect(() => {
    if (ripples.length === 0) return;
    const timer = window.setTimeout(() => {
      const cutoff = Date.now() - 480;
      setRipples((prev) => prev.filter((r) => r.createdAt > cutoff));
    }, 180);
    return () => window.clearTimeout(timer);
  }, [ripples]);

  // Clean up WebSocket & VideoDecoder on unmount
  useEffect(() => {
    return () => {
      wsRef.current?.close();
      try {
        decoderRef.current?.close();
      } catch {
        // ignore
      }
    };
  }, []);

  const disconnectLan = useCallback(() => {
    wsRef.current?.close();
    wsRef.current = null;
    try {
      decoderRef.current?.close();
    } catch {
      // ignore
    }
    decoderRef.current = null;
    setConnState('disconnected');
    setConnMessage('Verbindung getrennt.');
  }, []);

  const connectLan = useCallback(() => {
    disconnectLan();
    const cleanedHost = lanHost.trim().replace(/^https?:\/\//, '').replace(/^wss?:\/\//, '');
    if (!cleanedHost) {
      setConnState('error');
      setConnMessage('Bitte eine gültige lokale IP-Adresse eingeben (z. B. 192.168.178.42).');
      return;
    }

    const wsUrl = cleanedHost.includes(':')
      ? `ws://${cleanedHost}/stream`
      : `ws://${cleanedHost}:${config.wsPort}/stream`;

    setConnState('connecting');
    setConnMessage(`Verbinde zu ${wsUrl} …`);
    setDecodedFrames(0);

    // Prepare WebCodecs hardware decoder if available
    if (webCodecsSupported && lanCanvasRef.current) {
      const canvas = lanCanvasRef.current;
      const ctx = canvas.getContext('2d');
      try {
        const decoder = new VideoDecoder({
          output: (frame) => {
            if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
              canvas.width = frame.displayWidth;
              canvas.height = frame.displayHeight;
            }
            ctx?.drawImage(frame, 0, 0);
            frame.close();
            setDecodedFrames((n) => n + 1);
          },
          error: (err) => {
            setConnMessage(`WebCodecs Decoder-Fehler: ${err.message}`);
          },
        });
        const codecStr =
          config.codec === 'hevc'
            ? 'hev1.1.6.L120.90'
            : config.codec === 'av1'
            ? 'av01.0.08M.08'
            : 'avc1.640028';
        decoder.configure({
          codec: codecStr,
          optimizeForLatency: true,
          hardwareAcceleration: 'prefer-hardware',
        });
        decoderRef.current = decoder;
      } catch {
        // Fallback info without crashing
      }
    }

    try {
      const ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';
      wsRef.current = ws;

      ws.onopen = () => {
        setConnState('connected');
        setConnMessage(`Verbunden mit ${wsUrl} · Touch-Rückkanal aktiv`);
        const cfgPkt = encodeDisplayConfig({
          width: effectiveWidth,
          height: effectiveHeight,
          dpi: config.dpi,
          fps: config.fps,
          bitrateMbps: config.bitrateMbps,
          codec: config.codec,
        });
        ws.send(cfgPkt);
        pushLog('tx', 'CONFIG', cfgPkt, `${effectiveWidth}×${effectiveHeight} @ ${config.fps}Hz (${config.codec.toUpperCase()})`);
      };

      ws.onmessage = (event) => {
        if (!(event.data instanceof ArrayBuffer)) return;
        const frame = decodeServerPacket(event.data);
        if (!frame) return;
        if (frame.type === PacketType.VideoFrame && decoderRef.current?.state === 'configured') {
          try {
            decoderRef.current.decode(
              new EncodedVideoChunk({
                type: frame.isKeyframe ? 'key' : 'delta',
                timestamp: frame.ptsUs,
                data: frame.payload,
              })
            );
          } catch {
            // Wait for next IDR keyframe
          }
        }
      };

      ws.onerror = () => {
        setConnState('error');
        setConnMessage(
          `Keine Antwort unter ${wsUrl}. Prüfe, ob die UltimateDisplay Host-App auf dem Smartphone läuft und im selben WLAN ist.`
        );
      };

      ws.onclose = () => {
        setConnState((prev) => (prev === 'error' ? 'error' : 'disconnected'));
      };
    } catch (err) {
      setConnState('error');
      setConnMessage(`WebSocket-Fehler: ${err instanceof Error ? err.message : 'Unbekannt'}`);
    }
  }, [
    config.bitrateMbps,
    config.codec,
    config.dpi,
    config.fps,
    config.wsPort,
    disconnectLan,
    effectiveHeight,
    effectiveWidth,
    lanHost,
    pushLog,
    webCodecsSupported,
  ]);

  const dispatchTouch = useCallback(
    (action: TouchAction, pointerId: number, nx: number, ny: number, pressure: number) => {
      const clampedX = Math.max(0, Math.min(1, nx));
      const clampedY = Math.max(0, Math.min(1, ny));
      const px = Math.round(clampedX * effectiveWidth);
      const py = Math.round(clampedY * effectiveHeight);

      const pkt = encodeTouchPacket({
        action,
        pointerId,
        normX: clampedX,
        normY: clampedY,
        pressure,
        toolType,
      });

      setTxPacketCount((c) => c + 1);
      setLastPointer({ px, py, nx: clampedX, ny: clampedY, active: action !== 'up' && action !== 'cancel' });

      if (mode === 'lan' && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(pkt);
      }

      // Log down/up always, sample move packets so the log stays readable
      if (action !== 'move' || Math.random() < 0.25) {
        pushLog(
          'tx',
          'TOUCH',
          pkt,
          `${action.toUpperCase()} #${pointerId} (${toolType}) → ${px},${py} px`
        );
      }

      if (action === 'down') {
        setRipples((prev) => [
          ...prev.slice(-6),
          {
            id: Date.now() + Math.random(),
            nx: clampedX,
            ny: clampedY,
            px,
            py,
            createdAt: Date.now(),
            tool: toolType,
          },
        ]);
      }
    },
    [effectiveHeight, effectiveWidth, mode, pushLog, toolType]
  );

  const handleNavCommand = (cmd: NavCommand, label: string) => {
    const pkt = encodeNavPacket(cmd);
    if (mode === 'lan' && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(pkt);
    }
    pushLog('tx', 'KEY', pkt, `Android Nav: ${label}`);
    setTxPacketCount((c) => c + 1);

    if (cmd === NavCommand.Rotate) {
      setIsPortrait((p) => !p);
    } else if (cmd === NavCommand.Home) {
      setWindows((prev) => prev.map((w) => ({ ...w, minimized: true })));
    } else if (cmd === NavCommand.Recents) {
      setWindows((prev) => prev.map((w) => ({ ...w, minimized: false })));
    }

    setNavToast(`Signal gesendet: ${label}`);
    window.setTimeout(() => setNavToast(null), 1500);
  };

  const toggleFullscreen = () => {
    if (!stageRef.current) return;
    if (!document.fullscreenElement) {
      stageRef.current.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  const getNormalizedCoords = (e: React.PointerEvent<HTMLElement>) => {
    const surface = displaySurfaceRef.current;
    if (!surface) return { nx: 0, ny: 0 };
    const rect = surface.getBoundingClientRect();
    return {
      nx: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      ny: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const bringToFront = (winId: string) => {
    setWindows((prev) => {
      const maxZ = Math.max(...prev.map((w) => w.z), 1);
      return prev.map((w) => (w.id === winId ? { ...w, z: maxZ + 1, minimized: false } : w));
    });
  };

  const handleSurfacePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const { nx, ny } = getNormalizedCoords(e);
    dispatchTouch('down', e.pointerId, nx, ny, e.pressure || 0.6);
  };

  const handleSurfacePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const { nx, ny } = getNormalizedCoords(e);
    if (dragRef.current) {
      const drag = dragRef.current;
      const dx = nx - drag.startNx;
      const dy = ny - drag.startNy;
      setWindows((prev) =>
        prev.map((w) =>
          w.id === drag.winId
            ? {
                ...w,
                x: Math.max(0.01, Math.min(1 - w.w - 0.01, drag.origX + dx)),
                y: Math.max(0.05, Math.min(0.86 - w.h, drag.origY + dy)),
              }
            : w
        )
      );
    }
    if (e.buttons > 0 || e.pointerType === 'touch') {
      dispatchTouch('move', e.pointerId, nx, ny, e.pressure || 0.5);
    }
  };

  const handleSurfacePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const { nx, ny } = getNormalizedCoords(e);
    dragRef.current = null;
    if (activeStroke) {
      setStrokes((prev) => [...prev, activeStroke]);
      setActiveStroke(null);
    }
    dispatchTouch('up', e.pointerId, nx, ny, 0);
  };

  const handlePresetChange = (presetId: string) => {
    const preset = DEVICE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    onUpdateConfig({
      width: preset.width,
      height: preset.height,
      dpi: preset.dpi,
      fps: preset.fps,
      bitrateMbps: preset.bitrateMbps,
    });
  };

  const activePresetId =
    DEVICE_PRESETS.find((p) => p.width === config.width && p.height === config.height && p.fps === config.fps)
      ?.id ?? DEVICE_PRESETS[0].id;

  return (
    <div className="space-y-6">
      {/* Contextual Workspace Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Browser-Client · WebCodecs + WebSocket · Binärer Touch-Rückkanal
          </p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Zweitbildschirm-Receiver im Browser
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
            Empfängt den zweiten Android-Bildschirm direkt im lokalen Netzwerk oder testet die
            Touch-Rückübertragung interaktiv mit dem originalen 28-Byte Rust-Binärprotokoll.
          </p>
        </div>

        {/* Mode Segmented Control */}
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start lg:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setMode('preview')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'preview'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Interaktive Vorschau
          </button>
          <button
            type="button"
            onClick={() => setMode('lan')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'lan'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            LAN-Verbindung (Live)
          </button>
        </div>
      </div>

      {/* Toolbar Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          {mode === 'lan' ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center border border-slate-300 rounded-lg bg-slate-50 px-3 py-1.5 focus-within:border-blue-600 focus-within:bg-white">
                <Wifi className="w-4 h-4 text-slate-400 mr-2 shrink-0" />
                <span className="text-xs font-mono text-slate-400 mr-1">ws://</span>
                <input
                  type="text"
                  value={lanHost}
                  onChange={(e) => setLanHost(e.target.value)}
                  aria-label="Smartphone LAN IP-Adresse"
                  placeholder="192.168.178.42"
                  className="bg-transparent text-xs font-mono text-slate-900 outline-none w-36"
                />
                <span className="text-xs font-mono text-slate-400">:{config.wsPort}</span>
              </div>
              {connState === 'connected' || connState === 'connecting' ? (
                <button
                  type="button"
                  onClick={disconnectLan}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  Trennen
                </button>
              ) : (
                <button
                  type="button"
                  onClick={connectLan}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plug className="w-3.5 h-3.5" />
                  Verbinden
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <label htmlFor="preset-select" className="text-xs font-medium text-slate-500 whitespace-nowrap">
                Zielprofil
              </label>
              <select
                id="preset-select"
                value={activePresetId}
                onChange={(e) => handlePresetChange(e.target.value)}
                className="text-xs font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-blue-600"
              >
                {DEVICE_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Input Tool Type */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'finger', label: 'Finger', icon: Smartphone },
                { id: 'stylus', label: 'Stylus', icon: PenTool },
                { id: 'mouse', label: 'Maus', icon: MousePointer2 },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setToolType(id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  toolType === id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Android Secondary Display Nav Controls */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleNavCommand(NavCommand.Back, 'Zurück')}
            title="Android Zurück auf Sekundär-Display"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Zurück
          </button>
          <button
            type="button"
            onClick={() => handleNavCommand(NavCommand.Home, 'Home')}
            title="Android Home"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Circle className="w-3.5 h-3.5" />
            Home
          </button>
          <button
            type="button"
            onClick={() => handleNavCommand(NavCommand.Recents, 'Übersicht')}
            title="Alle Fenster anzeigen"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Square className="w-3.5 h-3.5" />
            Übersicht
          </button>
          <button
            type="button"
            onClick={() => handleNavCommand(NavCommand.Rotate, 'Drehen')}
            title="Ausrichtung umschalten"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" />
            Drehen
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            title="Vollbild umschalten"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            Vollbild
          </button>
          <button
            type="button"
            onClick={() => setShowInspector((s) => !s)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showInspector
                ? 'bg-slate-900 text-white'
                : 'text-slate-700 bg-slate-100 hover:bg-slate-200'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            Protokoll
          </button>
        </div>
      </div>

      {/* Main Split: Display Hardware Viewport + Optional Binary Protocol Inspector */}
      <div
        ref={stageRef}
        className={`grid gap-6 items-start ${
          showInspector && !isFullscreen ? 'xl:grid-cols-[minmax(0,1fr)_360px]' : 'grid-cols-1'
        }`}
      >
        {/* Hardware Display Frame (Dominant Visual Anchor) */}
        <div className="bg-[#0B0F17] rounded-2xl p-4 sm:p-5 border border-slate-800">
          {/* Bezel Metadata Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-800 text-xs text-slate-400">
            <div className="flex items-center gap-2 font-mono tabular-nums">
              {mode === 'lan' ? (
                <span
                  className={`inline-block w-2 h-2 rounded-full ${
                    connState === 'connected'
                      ? 'bg-emerald-500'
                      : connState === 'connecting'
                      ? 'bg-amber-500'
                      : connState === 'error'
                      ? 'bg-red-500'
                      : 'bg-slate-500'
                  }`}
                />
              ) : null}
              <span className="text-slate-200 font-medium font-sans">
                {mode === 'preview' ? 'Pixel 9a · Virtuelles Sekundär-Display' : `LAN Stream · ${lanHost}:${config.wsPort}`}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {effectiveWidth}×{effectiveHeight}
              </span>
              <span aria-hidden="true">·</span>
              <span>{config.fps} Hz</span>
              <span aria-hidden="true">·</span>
              <span>{config.codec.toUpperCase()}</span>
            </div>
            <div className="font-mono tabular-nums text-slate-400">
              Touch: {lastPointer.px}, {lastPointer.py} px · Pakete: {txPacketCount}
            </div>
          </div>

          {/* Interactive Display Canvas */}
          <div className="flex items-center justify-center bg-[#06090F] rounded-xl overflow-hidden min-h-[440px] sm:min-h-[540px] p-2">
            <div
              ref={displaySurfaceRef}
              onPointerDown={handleSurfacePointerDown}
              onPointerMove={handleSurfacePointerMove}
              onPointerUp={handleSurfacePointerUp}
              onPointerCancel={handleSurfacePointerUp}
              style={{
                aspectRatio: `${effectiveWidth} / ${effectiveHeight}`,
              }}
              className="relative w-full max-h-[600px] bg-[#101827] rounded-lg overflow-hidden select-none touch-none border border-slate-800"
            >
              {mode === 'lan' ? (
                <>
                  <canvas
                    ref={lanCanvasRef}
                    width={effectiveWidth}
                    height={effectiveHeight}
                    className="w-full h-full block bg-black"
                  />
                  {connState !== 'connected' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#0B111D]/95">
                      <Wifi className="w-8 h-8 text-slate-400 mb-3" />
                      <h2 className="text-base font-semibold text-white">
                        {connState === 'connecting'
                          ? 'Verbindungsaufbau läuft…'
                          : connState === 'error'
                          ? 'Host nicht erreichbar'
                          : 'Bereit für Live-Stream aus dem lokalen Netzwerk'}
                      </h2>
                      <p className="mt-2 text-xs text-slate-400 max-w-md leading-relaxed">
                        {connMessage}
                      </p>
                      <div className="mt-4 text-xs font-mono text-slate-400">
                        WebCodecs Hardware-Decoder:{' '}
                        <span className={webCodecsSupported ? 'text-emerald-400' : 'text-amber-400'}>
                          {webCodecsSupported ? 'Verfügbar' : 'Nicht unterstützt'}
                        </span>
                        {decodedFrames > 0 ? ` · ${decodedFrames} Frames dekodiert` : ''}
                      </div>
                      <button
                        type="button"
                        onClick={connectLan}
                        className="mt-5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer"
                      >
                        Jetzt verbinden
                      </button>
                    </div>
                  )}
                </>
              ) : (
                /* Interactive Android 15/16 Desktop Mode Simulation */
                <div className="absolute inset-0 bg-gradient-to-br from-[#141E30] via-[#182438] to-[#0F172A] overflow-hidden">
                  {/* Android Desktop Top Status Bar */}
                  <div className="h-7 px-3 flex items-center justify-between text-[11px] font-mono text-slate-300 bg-black/35 border-b border-white/10">
                    <span>Display #2 · Android Desktop-Modus</span>
                    <span className="tabular-nums">
                      {config.bitrateMbps} Mbit/s · {config.codec.toUpperCase()} · {config.fps} Hz
                    </span>
                  </div>

                  {/* Desktop Windows */}
                  {windows
                    .filter((w) => !w.minimized)
                    .sort((a, b) => a.z - b.z)
                    .map((win) => (
                      <div
                        key={win.id}
                        style={{
                          left: `${win.x * 100}%`,
                          top: `${win.y * 100}%`,
                          width: `${win.w * 100}%`,
                          height: `${win.h * 100}%`,
                          zIndex: win.z,
                        }}
                        onPointerDown={() => bringToFront(win.id)}
                        className="absolute flex flex-col rounded-lg bg-[#0F172A]/95 border border-slate-700/90 shadow-lg overflow-hidden"
                      >
                        {/* Draggable Window Titlebar */}
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            bringToFront(win.id);
                            const { nx, ny } = getNormalizedCoords(e);
                            dragRef.current = {
                              winId: win.id,
                              startNx: nx,
                              startNy: ny,
                              origX: win.x,
                              origY: win.y,
                            };
                            dispatchTouch('down', e.pointerId, nx, ny, 0.7);
                          }}
                          className="h-8 px-3 flex items-center justify-between bg-slate-800/90 border-b border-slate-700 cursor-grab active:cursor-grabbing"
                        >
                          <span className="text-[11px] font-medium text-slate-200 truncate">
                            {win.title}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {win.appType === 'notes' && strokes.length > 0 && (
                              <button
                                type="button"
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={() => setStrokes([])}
                                title="Zeichnung leeren"
                                className="p-1 text-slate-400 hover:text-white rounded cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={() =>
                                setWindows((prev) =>
                                  prev.map((item) =>
                                    item.id === win.id ? { ...item, minimized: true } : item
                                  )
                                )
                              }
                              className="text-[10px] px-1.5 py-0.5 text-slate-300 hover:text-white hover:bg-slate-700 rounded cursor-pointer"
                            >
                              Min
                            </button>
                          </div>
                        </div>

                        {/* Window Content */}
                        {win.appType === 'notes' ? (
                          <div
                            className="relative flex-1 bg-[#111827] cursor-crosshair"
                            onPointerDown={(e) => {
                              const rect = e.currentTarget.getBoundingClientRect();
                              const x = ((e.clientX - rect.left) / rect.width) * 100;
                              const y = ((e.clientY - rect.top) / rect.height) * 100;
                              setActiveStroke({ points: [{ x, y }], tool: toolType });
                            }}
                            onPointerMove={(e) => {
                              if (!activeStroke || (e.buttons === 0 && e.pointerType !== 'touch')) return;
                              const rect = e.currentTarget.getBoundingClientRect();
                              const x = ((e.clientX - rect.left) / rect.width) * 100;
                              const y = ((e.clientY - rect.top) / rect.height) * 100;
                              setActiveStroke((prev) =>
                                prev ? { ...prev, points: [...prev.points, { x, y }] } : null
                              );
                            }}
                          >
                            <div className="absolute top-2.5 left-3 right-3 text-[11px] text-slate-400 pointer-events-none">
                              Hier zeichnen oder Fenster an der Titelleiste verschieben, um Touch- & Stylus-Pakete live zu testen.
                            </div>
                            <svg
                              viewBox="0 0 100 100"
                              preserveAspectRatio="none"
                              className="w-full h-full block"
                            >
                              {[...strokes, ...(activeStroke ? [activeStroke] : [])].map((s, idx) => (
                                <polyline
                                  key={idx}
                                  fill="none"
                                  stroke={s.tool === 'stylus' ? '#38BDF8' : s.tool === 'mouse' ? '#A78BFA' : '#F8FAFC'}
                                  strokeWidth={s.tool === 'stylus' ? '0.6' : '1.1'}
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  points={s.points.map((pt) => `${pt.x},${pt.y}`).join(' ')}
                                />
                              ))}
                            </svg>
                          </div>
                        ) : (
                          <div className="flex-1 p-3 font-mono text-[11px] leading-relaxed text-slate-300 overflow-y-auto studio-scroll">
                            <div className="text-slate-400">ultimatedisplay-host · arm64-v8a</div>
                            <div className="mt-1.5 text-emerald-400">
                              virtual_display_id = 2 ({effectiveWidth}x{effectiveHeight}@{config.fps}Hz)
                            </div>
                            <div className="text-slate-300">
                              encoder = MediaCodec({config.codec.toUpperCase()}, LOW_LATENCY=1)
                            </div>
                            <div className="text-slate-300">
                              transport = USB-C AOA v2 + LAN :{config.lanPort} + WS :{config.wsPort}
                            </div>
                            <div className="mt-2 pt-2 border-t border-slate-800 text-slate-400">
                              Letzte Touch-Koordinate:
                              <div className="text-white tabular-nums mt-0.5">
                                X={lastPointer.px} px ({Math.round(lastPointer.nx * 65535)}) · Y={lastPointer.py} px ({Math.round(lastPointer.ny * 65535)})
                              </div>
                            </div>
                            <div className="mt-2 text-slate-400">
                              Injection-Modus:{' '}
                              <span className="text-slate-200">
                                {config.touchMode === 'shizuku_input'
                                  ? 'InputManager.setDisplayId(2)'
                                  : 'AccessibilityService.dispatchGesture'}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}

                  {/* Touch Ripples showing mapped Android coordinates */}
                  {ripples.map((r) => (
                    <div
                      key={r.id}
                      style={{ left: `${r.nx * 100}%`, top: `${r.ny * 100}%` }}
                      className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-40"
                    >
                      <div className="w-7 h-7 rounded-full border-2 border-blue-400 bg-blue-500/20" />
                    </div>
                  ))}

                  {/* Nav Toast Feedback */}
                  {navToast && (
                    <div className="absolute bottom-14 left-1/2 -translate-x-1/2 z-50 px-3 py-1.5 rounded-lg bg-slate-900/95 border border-slate-700 text-xs text-white font-medium">
                      {navToast}
                    </div>
                  )}

                  {/* Android Desktop Bottom Taskbar */}
                  <div className="absolute bottom-0 inset-x-0 h-11 px-4 bg-black/55 backdrop-blur-sm border-t border-white/10 flex items-center justify-between text-xs text-slate-200">
                    <div className="flex items-center gap-2">
                      {windows.map((w) => (
                        <button
                          key={w.id}
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => bringToFront(w.id)}
                          className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                            w.minimized
                              ? 'bg-white/10 text-slate-400 hover:text-white'
                              : 'bg-blue-600/85 text-white'
                          }`}
                        >
                          {w.appType === 'notes' ? 'Notizen' : 'Rust-Log'}
                        </button>
                      ))}
                    </div>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      http://{lanHost}:{config.wsPort}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Binary Protocol Inspector Side Panel */}
        {showInspector && !isFullscreen && (
          <aside className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col max-h-[630px]">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Binärprotokoll-Inspektor</h2>
                <p className="text-xs text-slate-500 font-mono">Header 0x44 0x42 · 28 Byte / Touch</p>
              </div>
              {packetLogs.length > 0 && (
                <button
                  type="button"
                  onClick={() => setPacketLogs([])}
                  className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Leeren
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 studio-scroll">
              {packetLogs.length === 0 ? (
                <div className="p-6 text-center">
                  <p className="text-xs font-medium text-slate-700">Noch keine Rückkanal-Pakete</p>
                  <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                    Klicke, ziehe oder zeichne auf dem Zweitbildschirm links, um die exakt generierten
                    28-Byte-Rust-Pakete live zu inspizieren.
                  </p>
                </div>
              ) : (
                packetLogs.map((log) => (
                  <div key={log.id} className="px-4 py-2.5 hover:bg-slate-50 transition-colors">
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                      <span className="font-semibold text-slate-900">
                        {log.direction.toUpperCase()} · {log.kind}
                      </span>
                      <span className="text-slate-400">
                        {log.bytes} B · {log.timestamp}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">{log.summary}</p>
                    <p className="mt-1 font-mono text-[10px] text-slate-400 break-all leading-normal">
                      {log.hex}
                    </p>
                  </div>
                ))
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
