export type UsageTrackModule =
  | 'molde'
  | 'leque'
  | 'balao'
  | 'bandeira'
  | 'painel'
  | 'lanternagem'
  | 'gaiola_prato'
  | 'biscoito'
  | 'pipa'
  | 'outro';

function inferModuleFromFilename(filename: string): UsageTrackModule | null {
  const f = filename.toLowerCase();
  if (f.endsWith('.json') || f.includes('-reduzida.')) {
    return null;
  }
  if (f.includes('bandeira')) return 'bandeira';
  if (f.includes('painel')) return 'painel';
  if (f.includes('lanternagem')) return 'lanternagem';
  if (f.includes('biscoito')) return 'biscoito';
  if (f.includes('pipa')) return 'pipa';
  if (f.includes('gaiola') || f.includes('prato')) return 'gaiola_prato';
  if (f.includes('projeto-balao')) return 'balao';
  if (f.includes('leque')) return 'leque';
  if (f.endsWith('.pdf') || f.endsWith('.svg')) return 'molde';
  return 'outro';
}

export function trackUsageDownload(module: UsageTrackModule, filename?: string): void {
  try {
    const token = window.localStorage.getItem('plotter_token');
    if (!token) return;
    void fetch('/api/usage/track', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        module,
        action: 'download',
        filename: filename ?? null,
      }),
      keepalive: true,
    }).catch(() => {
      // telemetria silenciosa — nunca bloqueia o download
    });
  } catch {
    // ignora
  }
}

export function downloadBlob(blob: Blob, filename: string, module?: UsageTrackModule): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);

  const resolvedModule = module ?? inferModuleFromFilename(filename);
  if (resolvedModule) {
    trackUsageDownload(resolvedModule, filename);
  }
}

export function slugifyFilename(value: string): string {
  return (
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase() || 'molde'
  );
}

export function downloadCanvasAsPng(canvas: HTMLCanvasElement, filename: string, module?: UsageTrackModule): void {
  const dataUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();

  const resolvedModule = module ?? inferModuleFromFilename(filename);
  if (resolvedModule) {
    trackUsageDownload(resolvedModule, filename);
  }
}
