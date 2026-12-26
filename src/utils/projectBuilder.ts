import JSZip from 'jszip';
import { ProjectConfig, ProjectFile } from '../types/project';
import { buildRustFiles } from '../data/rustFiles';
import { buildAndroidHostFiles } from '../data/androidHostFiles';
import { buildAndroidReceiverFiles } from '../data/androidReceiverFiles';
import { buildWebAndRootFiles } from '../data/webAndBuildFiles';

export function generateProjectFiles(config: ProjectConfig): ProjectFile[] {
  return [
    ...buildRustFiles(config),
    ...buildAndroidHostFiles(config),
    ...buildAndroidReceiverFiles(config),
    ...buildWebAndRootFiles(config),
  ];
}

export async function downloadProjectZip(config: ProjectConfig): Promise<number> {
  const files = generateProjectFiles(config);
  const zip = new JSZip();
  const rootFolder = zip.folder('ultimatedisplay-rust-android');

  if (!rootFolder) {
    throw new Error('ZIP-Ordner konnte nicht erstellt werden.');
  }

  for (const file of files) {
    rootFolder.file(file.path, file.content);
  }

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ultimatedisplay-${config.codec}-${config.width}x${config.height}-${config.fps}hz.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return files.length;
}
