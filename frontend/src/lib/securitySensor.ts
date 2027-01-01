import type { jsPDF } from 'jspdf';

const DEVICE_SIG_KEY = 'alisson_sec_dsig_v1';
const DEVTOOLS_COOLDOWN_MS = 15 * 60 * 1000;

let cachedTrace: { trace_id: string; issued_at: string } | null = null;
let lastDevtoolsSentAt = 0;

/**
 * Gera ou recupera um identificador pseudonimizado do navegador (sem coleta invasiva,
 * respeitando a LGPD — usado apenas para correlacionar sessoes em eventos de seguranca).
 */
export function getDeviceSignature(): string {
  if (typeof window === 'undefined') return '';
  try {
    let existing = window.localStorage.getItem(DEVICE_SIG_KEY);
    if (existing && existing.length >= 16) return existing;
    const bytes = new Uint8Array(16);
    if (window.crypto?.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    existing = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    window.localStorage.setItem(DEVICE_SIG_KEY, existing);
    return existing;
  } catch {
    return '';
  }
}

/**
 * Pré-carrega o token HMAC invisivel de rastreio para PDFs exportados.
 * Nunca bloqueia a interface e nao altera a geometria nem a escala real 1:1 dos moldes.
 */
export function primeExportTrace(token: string | null): void {
  if (!token || typeof window === 'undefined') return;
  void fetch('/api/security/export-trace?module=molde', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'X-Device-Sig': getDeviceSignature(),
    },
    cache: 'no-store',
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((payload: { data?: { trace_id?: string; issued_at?: string } } | null) => {
      if (payload?.data?.trace_id) {
        cachedTrace = {
          trace_id: payload.data.trace_id,
          issued_at: payload.data.issued_at ?? '',
        };
      }
    })
    .catch(() => {});
}

/**
 * Grava identificacao interna invisivel nos metadados do PDF gerado (Document Properties),
 * preservando integralmente dimensoes, escala 1:1 e qualidade visual do projeto.
 */
export function applyInvisiblePdfTrace(doc: jsPDF, title: string, moduleName = 'molde'): void {
  try {
    const traceId = cachedTrace?.trace_id ?? '';
    doc.setProperties({
      title: title || 'Projeto Alisson Projetos',
      subject: traceId ? `Escala Real 1:1 | Ref ${traceId}` : 'Escala Real 1:1 — Alisson Projetos',
      creator: 'Alisson Projetos',
      keywords: traceId ? `alisson-projetos,${moduleName},${traceId}` : `alisson-projetos,${moduleName}`,
    });
  } catch {
    // Nunca impede a exportacao do PDF
  }
}

function sendPassiveSignal(token: string, signalType: 'devtools_open' | 'automation_hint', details: Record<string, unknown>): void {
  try {
    void fetch('/api/security/signal', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Device-Sig': getDeviceSignature(),
      },
      body: JSON.stringify({ signal_type: signalType, details }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // silencioso
  }
}

/**
 * Inicia monitoramento passivo e nao invasivo para sessoes de clientes.
 * - DevTools/F12 gera apenas sinal de baixa confianca (nunca bloqueia o usuario).
 * - Sempre desabilitado para administradores.
 */
export function startPassiveSecuritySensor(token: string | null, isAdmin: boolean): () => void {
  if (!token || typeof window === 'undefined') {
    return () => {};
  }

  primeExportTrace(token);

  if (isAdmin) {
    return () => {};
  }

  // 1. Sinal leve de automacao/headless (navigator.webdriver)
  try {
    if ((navigator as Navigator & { webdriver?: boolean }).webdriver === true) {
      sendPassiveSignal(token, 'automation_hint', {
        webdriver: true,
        path: window.location.pathname,
      });
    }
  } catch {
    // ignora
  }

  // 2. Sinal passivo de baixa confianca para DevTools (throttled a 1x a cada 15 min)
  const checkDevtools = () => {
    const now = Date.now();
    if (now - lastDevtoolsSentAt < DEVTOOLS_COOLDOWN_MS) return;
    const widthGap = Math.abs(window.outerWidth - window.innerWidth);
    const heightGap = Math.abs(window.outerHeight - window.innerHeight);
    if (widthGap > 180 || heightGap > 180) {
      lastDevtoolsSentAt = now;
      sendPassiveSignal(token, 'devtools_open', {
        viewport_delta: { w: widthGap, h: heightGap },
        path: window.location.pathname,
      });
    }
  };

  const timer = window.setInterval(checkDevtools, 25000);
  return () => {
    window.clearInterval(timer);
  };
}
