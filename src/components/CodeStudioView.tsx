import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2, FolderOpen, Search } from 'lucide-react';
import { ProjectCategory, ProjectConfig, ProjectFile } from '../types/project';

interface CodeStudioViewProps {
  config: ProjectConfig;
  files: ProjectFile[];
  selectedPath: string;
  onSelectPath: (path: string) => void;
  onUpdateConfig: (patch: Partial<ProjectConfig>) => void;
  onDownloadZip: () => void;
  isExporting: boolean;
}

const CATEGORY_LABELS: Record<ProjectCategory, string> = {
  root: 'Workspace & Build',
  'rust-protocol': 'Rust · Protocol',
  'rust-transport': 'Rust · Transport',
  'rust-jni': 'Rust · JNI Bridge',
  'android-host': 'Android Host (Pixel 9a)',
  'android-receiver': 'Android Receiver (Pad 3)',
  'web-client': 'Browser-Client (LAN)',
};

const CATEGORY_ORDER: ProjectCategory[] = [
  'rust-protocol',
  'rust-transport',
  'rust-jni',
  'android-host',
  'android-receiver',
  'web-client',
  'root',
];

export const CodeStudioView: React.FC<CodeStudioViewProps> = ({
  config,
  files,
  selectedPath,
  onSelectPath,
  onUpdateConfig,
  onDownloadZip,
  isExporting,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<ProjectCategory | 'all'>('all');
  const [copied, setCopied] = useState(false);

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return files.filter((f) => {
      if (categoryFilter !== 'all' && f.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        f.path.toLowerCase().includes(q) ||
        f.summary.toLowerCase().includes(q) ||
        f.language.toLowerCase().includes(q)
      );
    });
  }, [files, searchQuery, categoryFilter]);

  const activeFile =
    files.find((f) => f.path === selectedPath) ?? filteredFiles[0] ?? files[0];

  const handleCopy = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const lines = activeFile ? activeFile.content.split('\n') : [];

  return (
    <div className="space-y-6">
      {/* Header + Live Code Parameters */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Monorepo · {files.length} Quelldateien · Rust + Kotlin + WebCodecs
          </p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Projekt-Quellcode & Export
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
            Vollständige Rust-Crates, beide Android-App-Module und der eingebettete Browser-Client.
            Parameter-Änderungen fließen sofort in die Dateien und den ZIP-Download ein.
          </p>
        </div>

        <button
          type="button"
          onClick={onDownloadZip}
          disabled={isExporting}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start lg:self-auto cursor-pointer"
        >
          <Download className="w-4 h-4" />
          {isExporting ? 'Erzeuge ZIP…' : `Alle ${files.length} Dateien als ZIP`}
        </button>
      </div>

      {/* Inline Project Config Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-2 md:grid-cols-5 gap-4">
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Android Paket-Basis
          </label>
          <input
            type="text"
            value={config.appPackageBase}
            onChange={(e) =>
              onUpdateConfig({
                appPackageBase: e.target.value.replace(/[^a-zA-Z0-9._]/g, '') || 'dev.ultimatedisplay',
              })
            }
            className="w-full text-xs font-mono bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 text-slate-900 outline-none focus:border-blue-600"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Native LAN-Port
          </label>
          <input
            type="number"
            min={1024}
            max={65535}
            value={config.lanPort}
            onChange={(e) => onUpdateConfig({ lanPort: Number(e.target.value) || 8764 })}
            className="w-full text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 text-slate-900 outline-none focus:border-blue-600"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Browser HTTP/WS-Port
          </label>
          <input
            type="number"
            min={1024}
            max={65535}
            value={config.wsPort}
            onChange={(e) => onUpdateConfig({ wsPort: Number(e.target.value) || 8765 })}
            className="w-full text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 text-slate-900 outline-none focus:border-blue-600"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Video-Codec
          </label>
          <select
            value={config.codec}
            onChange={(e) => onUpdateConfig({ codec: e.target.value as ProjectConfig['codec'] })}
            className="w-full text-xs font-mono bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 text-slate-900 outline-none focus:border-blue-600"
          >
            <option value="hevc">HEVC (H.265)</option>
            <option value="h264">AVC (H.264)</option>
            <option value="av1">AV1 Hardware</option>
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Touch-Injection
          </label>
          <select
            value={config.touchMode}
            onChange={(e) =>
              onUpdateConfig({ touchMode: e.target.value as ProjectConfig['touchMode'] })
            }
            className="w-full text-xs bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 text-slate-900 outline-none focus:border-blue-600"
          >
            <option value="shizuku_input">Shizuku / InputManager</option>
            <option value="accessibility">AccessibilityService</option>
          </select>
        </div>
      </div>

      {/* File Explorer + Code Editor */}
      <div className="grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)] gap-6 items-start">
        {/* Sidebar Tree */}
        <aside className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col max-h-[680px]">
          <div className="p-3 border-b border-slate-200 space-y-2.5">
            <div className="flex items-center gap-2 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg focus-within:border-blue-600 focus-within:bg-white">
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Datei oder Modul suchen…"
                className="w-full bg-transparent text-xs text-slate-900 outline-none"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as ProjectCategory | 'all')}
              aria-label="Modul filtern"
              className="w-full text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700 outline-none focus:border-blue-600"
            >
              <option value="all">Alle Module ({files.length})</option>
              {CATEGORY_ORDER.map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-4 studio-scroll">
            {filteredFiles.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-500">
                Keine passenden Dateien gefunden.
              </div>
            ) : (
              CATEGORY_ORDER.map((cat) => {
                const catFiles = filteredFiles.filter((f) => f.category === cat);
                if (catFiles.length === 0) return null;
                return (
                  <div key={cat}>
                    <div className="px-2 pb-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                      <FolderOpen className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{CATEGORY_LABELS[cat]}</span>
                    </div>
                    <div className="space-y-0.5">
                      {catFiles.map((file) => {
                        const isSelected = activeFile?.path === file.path;
                        return (
                          <button
                            key={file.path}
                            type="button"
                            onClick={() => onSelectPath(file.path)}
                            className={`w-full text-left px-2.5 py-2 rounded-lg text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                              isSelected
                                ? 'bg-slate-900 text-white font-medium'
                                : 'text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <FileCode2
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  isSelected ? 'text-blue-400' : 'text-slate-400'
                                }`}
                              />
                              <span className="truncate font-mono">{file.name}</span>
                            </span>
                            <span
                              className={`text-[10px] font-mono shrink-0 ${
                                isSelected ? 'text-slate-400' : 'text-slate-400'
                              }`}
                            >
                              {file.language}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Code Viewer */}
        {activeFile && (
          <div className="bg-[#0D1117] border border-slate-800 rounded-xl overflow-hidden flex flex-col max-h-[680px]">
            <div className="px-4 py-3 bg-[#161B22] border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-mono text-slate-100 truncate">{activeFile.path}</div>
                <div className="mt-0.5 text-xs text-slate-400">{activeFile.summary}</div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {lines.length} Zeilen
                </span>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      Kopiert
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Kopieren
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-4 studio-scroll">
              <pre className="text-xs leading-6 font-mono text-slate-200">
                <code>
                  {lines.map((line, idx) => (
                    <div key={idx} className="table-row hover:bg-white/[0.03]">
                      <span className="table-cell pr-4 text-right select-none text-slate-600 tabular-nums w-10">
                        {idx + 1}
                      </span>
                      <span className="table-cell whitespace-pre">{line}</span>
                    </div>
                  ))}
                </code>
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
