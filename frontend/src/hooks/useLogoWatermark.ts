import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { DEFAULT_CREDIT_RULES, type CreditRuleKey } from '../types';
import type { LogoCreditPackageItem } from '../components/LogoCreditsModal';

const cachedWatermarkDataUrls = new Map<string, string | null>();

async function loadWatermarkDataUrl(sourceUrl: string | null): Promise<string | null> {
  if (sourceUrl === null || !sourceUrl.trim()) {
    return null;
  }
  const src = sourceUrl.trim();
  if (src.startsWith('data:image/')) {
    return src;
  }
  if (cachedWatermarkDataUrls.has(src)) {
    return cachedWatermarkDataUrls.get(src) ?? null;
  }
  try {
    const img = await new Promise<HTMLImageElement | null>((resolve) => {
      const el = new Image();
      if (!src.startsWith('data:') && !src.startsWith('blob:')) {
        el.crossOrigin = 'anonymous';
      }
      el.onload = () => resolve(el);
      el.onerror = () => resolve(null);
      el.src = src;
    });
    if (!img) {
      cachedWatermarkDataUrls.set(src, null);
      return null;
    }
    const maxDim = 512;
    const nw = Math.max(1, img.naturalWidth || img.width);
    const nh = Math.max(1, img.naturalHeight || img.height);
    const scale = Math.min(1, maxDim / Math.max(nw, nh));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(nw * scale));
    canvas.height = Math.max(1, Math.round(nh * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      cachedWatermarkDataUrls.set(src, null);
      return null;
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/png');
    cachedWatermarkDataUrls.set(src, dataUrl);
    return dataUrl;
  } catch {
    cachedWatermarkDataUrls.set(src, null);
    return null;
  }
}

export type WatermarkChoiceMode = 'system' | 'custom' | 'none';

export function useLogoWatermark(feature: CreditRuleKey) {
  const { token, user } = useAuth();
  const isAdminUser = user?.role === 'admin';

  const [watermarkMode, setWatermarkMode] = useState<WatermarkChoiceMode>('system');
  const useCustomLogo = watermarkMode === 'custom';
  const setUseCustomLogo = useCallback((val: boolean) => {
    setWatermarkMode(val ? 'custom' : 'system');
  }, []);
  const [logoCredits, setLogoCredits] = useState(0);
  const [logoPackages, setLogoPackages] = useState<LogoCreditPackageItem[]>([]);
  const [customLogoData, setCustomLogoData] = useState<string | null>(null);
  const [creditRuleEnabled, setCreditRuleEnabled] = useState<boolean>(DEFAULT_CREDIT_RULES[feature]);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoActionError, setLogoActionError] = useState<string | null>(null);
  const [logoCreditsModalOpen, setLogoCreditsModalOpen] = useState(false);
  const [watermarkDataUrl, setWatermarkDataUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    Promise.all([
      api.getLogoCreditsMe(token).catch(() => null),
      api.getSystemSettings(token).catch(() => null),
    ]).then(([meRes, sysRes]) => {
      if (cancelled) return;
      if (meRes) {
        setLogoCredits(meRes.data.credits);
        setCustomLogoData(meRes.data.custom_logo_data);
        setLogoPackages(meRes.data.packages);
      }
      if (sysRes?.data?.credit_rules) {
        setCreditRuleEnabled(Boolean(sysRes.data.credit_rules[feature] ?? DEFAULT_CREDIT_RULES[feature]));
      }
    });
    const onUpdated = (e: Event) => {
      const next = (e as CustomEvent<number>).detail;
      if (typeof next === 'number') setLogoCredits(next);
    };
    window.addEventListener('logo-credits-updated', onUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener('logo-credits-updated', onUpdated);
    };
  }, [token, feature]);

  const activeWatermarkUrl: string | null =
    watermarkMode === 'none'
      ? null
      : watermarkMode === 'custom' && customLogoData
        ? customLogoData
        : '/logo-watermark-v3.png';

  useEffect(() => {
    let cancelled = false;
    if (activeWatermarkUrl === null) {
      setWatermarkDataUrl(null);
      return;
    }
    void loadWatermarkDataUrl(activeWatermarkUrl).then((dataUrl) => {
      if (!cancelled) setWatermarkDataUrl(dataUrl);
    });
    return () => {
      cancelled = true;
    };
  }, [activeWatermarkUrl]);

  const chargesCredit = !isAdminUser && creditRuleEnabled;

  const handleUploadCustomLogo = useCallback(
    async (file: File) => {
      if (!token || uploadingLogo) return;
      setUploadingLogo(true);
      setLogoActionError(null);
      try {
        const objectUrl = URL.createObjectURL(file);
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const img = new Image();
          img.onload = () => {
            try {
              const maxDim = 512;
              const nw = Math.max(1, img.naturalWidth);
              const nh = Math.max(1, img.naturalHeight);
              const scale = Math.min(1, maxDim / Math.max(nw, nh));
              const canvas = document.createElement('canvas');
              canvas.width = Math.max(1, Math.round(nw * scale));
              canvas.height = Math.max(1, Math.round(nh * scale));
              const ctx = canvas.getContext('2d');
              if (!ctx) throw new Error('Não foi possível processar a imagem.');
              ctx.clearRect(0, 0, canvas.width, canvas.height);
              ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
              resolve(canvas.toDataURL('image/png'));
            } catch (e) {
              reject(e);
            } finally {
              URL.revokeObjectURL(objectUrl);
            }
          };
          img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error('Não foi possível ler a imagem da logo.'));
          };
          img.src = objectUrl;
        });

        const res = await api.saveUserCustomLogo(dataUrl, token);
        setCustomLogoData(res.data.custom_logo_data);
        setLogoCredits(res.data.credits);
        setUseCustomLogo(true);
      } catch (err) {
        setLogoActionError(err instanceof Error ? err.message : 'Não foi possível salvar sua logo.');
      } finally {
        setUploadingLogo(false);
      }
    },
    [token, uploadingLogo]
  );

  const handleRemoveCustomLogo = useCallback(async () => {
    if (!token || uploadingLogo) return;
    setUploadingLogo(true);
    setLogoActionError(null);
    try {
      const res = await api.saveUserCustomLogo(null, token);
      setCustomLogoData(res.data.custom_logo_data);
      setUseCustomLogo(false);
    } catch (err) {
      setLogoActionError(err instanceof Error ? err.message : 'Não foi possível remover a logo.');
    } finally {
      setUploadingLogo(false);
    }
  }, [token, uploadingLogo]);

  const authorizeLogoPrint = useCallback(async (): Promise<boolean> => {
    if (!useCustomLogo) return true;
    setLogoActionError(null);
    if (!customLogoData) {
      setLogoActionError('Envie a imagem da sua logo primeiro para imprimir com marca d’água própria.');
      return false;
    }
    if (!token) {
      setLogoActionError('Faça login novamente para usar seus créditos.');
      return false;
    }
    if (!chargesCredit) {
      return true;
    }
    if (logoCredits <= 0) {
      setLogoCreditsModalOpen(true);
      return false;
    }
    try {
      const res = await api.consumeLogoCredit(token, feature);
      setLogoCredits(res.data.credits);
      window.dispatchEvent(new CustomEvent('logo-credits-updated', { detail: res.data.credits }));
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) {
        setLogoCreditsModalOpen(true);
        return false;
      }
      setLogoActionError(err instanceof ApiError ? err.message : 'Não foi possível validar o crédito da logo.');
      return false;
    }
  }, [useCustomLogo, customLogoData, token, chargesCredit, logoCredits, feature]);

  return {
    token,
    isAdminUser,
    chargesCredit,
    watermarkMode,
    setWatermarkMode,
    useCustomLogo,
    setUseCustomLogo,
    logoCredits,
    setLogoCredits,
    logoPackages,
    customLogoData,
    uploadingLogo,
    handleUploadCustomLogo,
    handleRemoveCustomLogo,
    logoActionError,
    setLogoActionError,
    logoCreditsModalOpen,
    setLogoCreditsModalOpen,
    activeWatermarkUrl,
    watermarkDataUrl,
    authorizeLogoPrint,
  };
}

export type LogoWatermarkController = ReturnType<typeof useLogoWatermark>;
