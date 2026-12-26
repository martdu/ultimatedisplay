/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { ArchitectureView } from './components/ArchitectureView';
import { BrowserReceiverView } from './components/BrowserReceiverView';
import { BuildGuideView } from './components/BuildGuideView';
import { CodeStudioView } from './components/CodeStudioView';
import { DEFAULT_CONFIG, ProjectConfig } from './types/project';
import { downloadProjectZip, generateProjectFiles } from './utils/projectBuilder';

type ActiveTab = 'receiver' | 'architecture' | 'code' | 'guide';

const STORAGE_KEY = 'ultimatedisplay_project_config_v1';

function loadInitialConfig(): ProjectConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CONFIG;
    return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('receiver');
  const [config, setConfig] = useState<ProjectConfig>(loadInitialConfig);
  const [selectedFilePath, setSelectedFilePath] = useState<string>('rust/protocol/src/lib.rs');
  const [isExporting, setIsExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      // ignore storage quota errors
    }
  }, [config]);

  const projectFiles = useMemo(() => generateProjectFiles(config), [config]);

  const handleUpdateConfig = (patch: Partial<ProjectConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  };

  const handleOpenCodeFile = (path: string) => {
    const exact = projectFiles.find((f) => f.path === path);
    if (exact) {
      setSelectedFilePath(exact.path);
    } else {
      const fileName = path.split('/').pop();
      const byName = projectFiles.find((f) => f.name === fileName);
      if (byName) setSelectedFilePath(byName.path);
    }
    setActiveTab('code');
  };

  const handleDownloadZip = async () => {
    setIsExporting(true);
    try {
      const count = await downloadProjectZip(config);
      setExportNotice(`ZIP mit ${count} Rust-, Android- und Web-Dateien wurde heruntergeladen.`);
      window.setTimeout(() => setExportNotice(null), 4000);
    } catch {
      setExportNotice('ZIP-Export fehlgeschlagen. Bitte erneut versuchen.');
      window.setTimeout(() => setExportNotice(null), 4000);
    } finally {
      setIsExporting(false);
    }
  };

  const navItems: Array<{ id: ActiveTab; label: string }> = [
    { id: 'receiver', label: 'Browser-Receiver' },
    { id: 'architecture', label: 'Architektur' },
    { id: 'code', label: 'Quellcode' },
    { id: 'guide', label: 'Build-Guide' },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F9FA] text-[#0F172A]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('receiver')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            UltimateDisplay
          </button>

          {/* Zone 2: 4 concise single-line text nav links */}
          <nav
            aria-label="Hauptnavigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                    active
                      ? 'text-slate-900 border-blue-600'
                      : 'text-slate-500 border-transparent hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={handleDownloadZip}
              disabled={isExporting}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {isExporting ? 'Export…' : 'Projekt als ZIP'}
            </button>
          </div>
        </div>

        {/* Mobile Nav Row (hidden on md+) */}
        <div className="md:hidden border-t border-slate-100 px-4 overflow-x-auto">
          <nav className="flex items-center gap-5 h-10 text-xs font-medium">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-2 whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
                    active
                      ? 'text-slate-900 border-blue-600'
                      : 'text-slate-500 border-transparent'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1380px] w-full mx-auto px-4 sm:px-6 py-8">
        {exportNotice && (
          <div
            role="status"
            className="mb-6 px-4 py-3 rounded-lg bg-slate-900 text-white text-xs font-medium flex items-center justify-between"
          >
            <span>{exportNotice}</span>
            <button
              type="button"
              onClick={() => setExportNotice(null)}
              className="text-slate-400 hover:text-white ml-4 cursor-pointer"
            >
              Schließen
            </button>
          </div>
        )}

        {activeTab === 'receiver' && (
          <BrowserReceiverView config={config} onUpdateConfig={handleUpdateConfig} />
        )}

        {activeTab === 'architecture' && (
          <ArchitectureView
            config={config}
            onUpdateConfig={handleUpdateConfig}
            onOpenCodeFile={handleOpenCodeFile}
          />
        )}

        {activeTab === 'code' && (
          <CodeStudioView
            config={config}
            files={projectFiles}
            selectedPath={selectedFilePath}
            onSelectPath={setSelectedFilePath}
            onUpdateConfig={handleUpdateConfig}
            onDownloadZip={handleDownloadZip}
            isExporting={isExporting}
          />
        )}

        {activeTab === 'guide' && (
          <BuildGuideView
            config={config}
            onDownloadZip={handleDownloadZip}
            isExporting={isExporting}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>UltimateDisplay · Rust + Android Zweitbildschirm-Monorepo</span>
          <span className="font-mono tabular-nums">
            {config.width}×{config.height} · {config.fps} Hz · {config.codec.toUpperCase()} · Ports {config.lanPort}/{config.wsPort}
          </span>
        </div>
      </footer>
    </div>
  );
}
