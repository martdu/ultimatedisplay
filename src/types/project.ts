export type VideoCodec = 'hevc' | 'h264' | 'av1';
export type TransportPreference = 'auto' | 'usb_aoa' | 'lan_quic' | 'lan_ws';
export type TouchInjectionMode = 'shizuku_input' | 'accessibility';

export interface ProjectConfig {
  appPackageBase: string;
  width: number;
  height: number;
  dpi: number;
  fps: number;
  bitrateMbps: number;
  codec: VideoCodec;
  lanPort: number;
  wsPort: number;
  transport: TransportPreference;
  touchMode: TouchInjectionMode;
  enableWebClient: boolean;
}

export interface DevicePreset {
  id: string;
  label: string;
  device: string;
  width: number;
  height: number;
  dpi: number;
  fps: number;
  bitrateMbps: number;
  aspectLabel: string;
}

export type ProjectCategory =
  | 'root'
  | 'rust-protocol'
  | 'rust-transport'
  | 'rust-jni'
  | 'android-host'
  | 'android-receiver'
  | 'web-client';

export interface ProjectFile {
  path: string;
  name: string;
  category: ProjectCategory;
  language: 'rust' | 'kotlin' | 'toml' | 'xml' | 'html' | 'bash' | 'markdown' | 'yaml';
  summary: string;
  content: string;
}

export type TouchAction = 'down' | 'move' | 'up' | 'cancel';
export type ToolType = 'finger' | 'stylus' | 'mouse';

export interface EncodedPacketLog {
  id: number;
  timestamp: string;
  direction: 'tx' | 'rx';
  kind: 'TOUCH' | 'KEY' | 'CONFIG' | 'VIDEO_IDR' | 'VIDEO_P' | 'PING';
  bytes: number;
  summary: string;
  hex: string;
}

export const DEVICE_PRESETS: DevicePreset[] = [
  {
    id: 'oneplus-pad-3-native',
    label: 'OnePlus Pad 3 (7:5 · 120 Hz)',
    device: 'OnePlus Pad 3',
    width: 2400,
    height: 1714,
    dpi: 280,
    fps: 120,
    bitrateMbps: 24,
    aspectLabel: '7:5',
  },
  {
    id: 'oneplus-pad-3-ultra',
    label: 'OnePlus Pad 3 (Nativ 3392×2400 · 144 Hz)',
    device: 'OnePlus Pad 3',
    width: 3392,
    height: 2400,
    dpi: 315,
    fps: 144,
    bitrateMbps: 42,
    aspectLabel: '7:5',
  },
  {
    id: 'fhd-desktop',
    label: 'Browser / Monitor (1920×1080 · 60 Hz)',
    device: 'Desktop Browser',
    width: 1920,
    height: 1080,
    dpi: 180,
    fps: 60,
    bitrateMbps: 14,
    aspectLabel: '16:9',
  },
  {
    id: 'qhd-tablet',
    label: 'QHD+ Tablet (2560×1600 · 90 Hz)',
    device: 'Android Tablet',
    width: 2560,
    height: 1600,
    dpi: 240,
    fps: 90,
    bitrateMbps: 22,
    aspectLabel: '16:10',
  },
];

export const DEFAULT_CONFIG: ProjectConfig = {
  appPackageBase: 'dev.ultimatedisplay',
  width: 1920,
  height: 1200,
  dpi: 240,
  fps: 60,
  bitrateMbps: 16,
  codec: 'h264',
  lanPort: 8764,
  wsPort: 8765,
  transport: 'auto',
  touchMode: 'accessibility',
  enableWebClient: true,
};
