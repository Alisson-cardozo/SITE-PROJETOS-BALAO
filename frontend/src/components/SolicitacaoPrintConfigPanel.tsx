import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CornerUpLeft,
  Download,
  FileText,
  Layers,
  Loader2,
  Mail,
  Printer,
  Ruler,
  ScrollText,
} from 'lucide-react';
import {
  buildWizardTaqueadoContext,
  type BaseModel,
  type ChatParte,
  type SolicitacaoPrintFormat,
  type SolicitacaoPrintOptions,
} from '../lib/solicitacaoTaqueado';
import { api } from '../lib/api';
import { ServiceProvidersList } from './ServiceProvidersList';
import type { ServiceProviderProfile, SolicitacaoPedido } from '../types';

interface Props {
  baseModel: BaseModel | null;
  pedido: SolicitacaoPedido;
  partes: ChatParte[];
  tipo: 'unico' | 'progressivo';
  tamanhoUnico: number;
  mode: 'before_send' | 'delivered';
  busy?: boolean;
  sendingEmail?: boolean;
  downloadingFormat?: SolicitacaoPrintFormat | null;
  error?: string | null;
  resendSuccess?: string | null;
  initialSettings?: SolicitacaoPrintOptions;
  providers?: ServiceProviderProfile[];
  onBackToChat?: () => void;
  onSendEmail: (opts: Required<SolicitacaoPrintOptions>) => Promise<void> | void;
  onDownloadFormat: (format: SolicitacaoPrintFormat, opts: Required<SolicitacaoPrintOptions>) => Promise<void> | void;
}

const fmt = (n: number, d = 1) =>
  Number.isFinite(n) ? n.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }) : '0';

const ROLL_PRESETS = [60, 90, 110, 120];

export function SolicitacaoPrintConfigPanel({
  baseModel,
  pedido,
  partes,
  tipo,
  tamanhoUnico,
  mode,
  busy = false,
  sendingEmail = false,
  downloadingFormat = null,
  error = null,
  resendSuccess = null,
  initialSettings,
  providers: providersProp,
  onBackToChat,
  onSendEmail,
  onDownloadFormat,
}: Props) {
  const [formato, setFormato] = useState<SolicitacaoPrintFormat>(initialSettings?.formato ?? 'plotter');
  const [rollWidthInput, setRollWidthInput] = useState<string>(
    String(initialSettings?.rollWidthCm ?? 90)
  );
  const [printMode, setPrintMode] = useState<'economy' | 'whole'>(
    initialSettings?.printMode ?? 'economy'
  );
  const [joinAllowanceCm, setJoinAllowanceCm] = useState<number>(
    initialSettings?.joinAllowanceCm ?? 1
  );
  const [incluirFatiados, setIncluirFatiados] = useState<boolean>(
    initialSettings?.incluirFatiados ?? true
  );
  const [providersLocal, setProvidersLocal] = useState<ServiceProviderProfile[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<ServiceProviderProfile | null>(null);

  useEffect(() => {
    if (providersProp !== undefined) return;
    api.publicProviders()
      .then((res) => setProvidersLocal(res.data))
      .catch(() => setProvidersLocal([]));
  }, [providersProp]);

  const providers = providersProp ?? providersLocal;

  const requestedRoll = Number(rollWidthInput.replace(',', '.'));

  const ctx = useMemo(() => {
    if (!baseModel || partes.length === 0) return null;
    try {
      return buildWizardTaqueadoContext(
        {
          base: baseModel,
          modeloKey: pedido.modelo_key ?? undefined,
          alturaCm: pedido.tamanho_cm,
          gomos: pedido.gomos,
          bainhaCm: pedido.bainha_cm,
          nome: pedido.modelo_nome,
          modelo: pedido.categoria ?? '',
          partes,
          tipo,
          tamanhoUnico,
        },
        {
          formato,
          rollWidthCm: Number.isFinite(requestedRoll) && requestedRoll > 0 ? requestedRoll : 90,
          printMode,
          joinAllowanceCm,
          incluirFatiados,
        }
      );
    } catch {
      return null;
    }
  }, [
    baseModel,
    pedido.modelo_key,
    pedido.tamanho_cm,
    pedido.gomos,
    pedido.bainha_cm,
    pedido.modelo_nome,
    pedido.categoria,
    partes,
    tipo,
    tamanhoUnico,
    formato,
    requestedRoll,
    printMode,
    joinAllowanceCm,
    incluirFatiados,
  ]);

  const minRoll = ctx?.minRollWidthCm ?? 45;
  useEffect(() => {
    if (ctx && Number.isFinite(requestedRoll) && requestedRoll > 0 && requestedRoll < ctx.minRollWidthCm) {
      // mantém o valor digitado para o usuário ver o aviso, mas usamos o mínimo seguro no cálculo
    }
  }, [ctx, requestedRoll]);

  const rollTooSmall = Number.isFinite(requestedRoll) && requestedRoll > 0 && requestedRoll < minRoll;
  const invalidRoll = !Number.isFinite(requestedRoll) || requestedRoll <= 0;
  const effectiveRoll = ctx?.rollWidthCm ?? Math.max(90, minRoll);

  const currentOpts: Required<SolicitacaoPrintOptions> = {
    formato,
    rollWidthCm: effectiveRoll,
    printMode,
    joinAllowanceCm: printMode === 'whole' ? 0 : joinAllowanceCm,
    incluirFatiados,
  };

  const baseSlug = pedido.modelo_nome.replace(/\s+/g, '-').toLowerCase();
  const isWorking = busy || sendingEmail || downloadingFormat !== null;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
        background: '#0b0f18',
        border: '1px solid #23304d',
        borderRadius: '14px',
        padding: '16px',
        textAlign: 'left',
      }}
    >
      {/* Cabeçalho */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', flexWrap: 'wrap' }}>
        <div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', color: '#7dd3fc', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            <Printer size={14} /> Impressão em Escala Real 1:1 e Envio
          </div>
          <h4 style={{ margin: '4px 0 0', fontSize: '16px', color: '#f8fafc', fontWeight: 700 }}>
            {mode === 'before_send'
              ? 'Escolha a bobina e como deseja receber no e-mail'
              : 'Configurar bobina, baixar novamente ou reenviar'}
          </h4>
        </div>
        {onBackToChat && mode === 'before_send' && (
          <button
            type="button"
            onClick={onBackToChat}
            disabled={isWorking}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              background: '#161e2e',
              color: '#93c5fd',
              border: '1px solid #2d3748',
              borderRadius: '8px',
              padding: '7px 11px',
              fontSize: '12.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <CornerUpLeft size={13} /> Ajustar medidas
          </button>
        )}
      </div>

      {/* 1. Escolha do formato principal */}
      <div>
        <label style={{ display: 'block', color: '#cbd5e1', fontSize: '13px', fontWeight: 700, marginBottom: '8px' }}>
          1. Como você pretende imprimir?
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '8px' }}>
          <button
            type="button"
            onClick={() => setFormato('plotter')}
            style={{
              textAlign: 'left',
              padding: '10px 11px',
              borderRadius: '10px',
              border: formato === 'plotter' ? '1.5px solid #38bdf8' : '1px solid #25324a',
              background: formato === 'plotter' ? 'rgba(56, 189, 248, 0.14)' : '#111827',
              color: '#f8fafc',
              cursor: 'pointer',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, fontSize: '13.5px', color: formato === 'plotter' ? '#7dd3fc' : '#e2e8f0' }}>
              <ScrollText size={15} /> Bobina Plotter
            </div>
            <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '3px', lineHeight: 1.35 }}>
              Escala 1:1 completa ou em cones p/ gráfica.
            </div>
          </button>

          <button
            type="button"
            onClick={() => setFormato('a4')}
            style={{
              textAlign: 'left',
              padding: '10px 11px',
              borderRadius: '10px',
              border: formato === 'a4' ? '1.5px solid #38bdf8' : '1px solid #25324a',
              background: formato === 'a4' ? 'rgba(56, 189, 248, 0.14)' : '#111827',
              color: '#f8fafc',
              cursor: 'pointer',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, fontSize: '13.5px', color: formato === 'a4' ? '#7dd3fc' : '#e2e8f0' }}>
              <FileText size={15} /> Folha A4
            </div>
            <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '3px', lineHeight: 1.35 }}>
              Impressora comum {ctx ? `(${ctx.a4Sheets} folhas)` : ''}.
            </div>
          </button>

          <button
            type="button"
            onClick={() => setFormato('a3')}
            style={{
              textAlign: 'left',
              padding: '10px 11px',
              borderRadius: '10px',
              border: formato === 'a3' ? '1.5px solid #38bdf8' : '1px solid #25324a',
              background: formato === 'a3' ? 'rgba(56, 189, 248, 0.14)' : '#111827',
              color: '#f8fafc',
              cursor: 'pointer',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, fontSize: '13.5px', color: formato === 'a3' ? '#7dd3fc' : '#e2e8f0' }}>
              <Layers size={15} /> Folha A3
            </div>
            <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '3px', lineHeight: 1.35 }}>
              Menos folhas p/ colar {ctx ? `(${ctx.a3Sheets} folhas)` : ''}.
            </div>
          </button>
        </div>
      </div>

      {/* 2. Configuração da Bobina (largura + gomo inteiro vs economizar papel) */}
      <div
        style={{
          background: '#111827',
          border: '1px solid #25324a',
          borderRadius: '10px',
          padding: '12px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <label style={{ color: '#e2e8f0', fontSize: '13px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <Ruler size={14} color="#38bdf8" /> 2. Largura da bobina da Plotter (cm)
          </label>
          {ctx && (
            <span style={{ fontSize: '11.5px', color: '#7dd3fc', fontWeight: 600 }}>
              Mínima recomendada: {fmt(minRoll, 1)} cm (larg. gomo: {fmt(ctx.geom.dimensions.larguraMaxGomoCm, 1)} cm)
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            type="number"
            min={Math.ceil(minRoll)}
            max={300}
            step={1}
            value={rollWidthInput}
            onChange={(e) => setRollWidthInput(e.target.value)}
            aria-label="Largura da bobina em cm"
            style={{
              width: '110px',
              padding: '9px 10px',
              background: '#0b0f18',
              border: rollTooSmall || invalidRoll ? '1px solid #ef4444' : '1px solid #2d3748',
              borderRadius: '8px',
              color: '#fff',
              fontSize: '14px',
              fontWeight: 700,
              outline: 'none',
            }}
          />
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {ROLL_PRESETS.map((preset) => {
              const disabled = preset < minRoll;
              const active = Math.abs(effectiveRoll - preset) < 0.2;
              return (
                <button
                  key={preset}
                  type="button"
                  disabled={disabled}
                  onClick={() => setRollWidthInput(String(preset))}
                  title={disabled ? `Menor que o gomo (${fmt(minRoll, 1)} cm)` : `Bobina de ${preset} cm`}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '7px',
                    border: active ? '1px solid #38bdf8' : '1px solid #2d3748',
                    background: active ? 'rgba(56, 189, 248, 0.18)' : '#0b0f18',
                    color: disabled ? '#475569' : active ? '#e0f2fe' : '#cbd5e1',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: disabled ? 'not-allowed' : 'pointer',
                  }}
                >
                  {preset} cm
                </button>
              );
            })}
          </div>
        </div>

        {(rollTooSmall || invalidRoll) && (
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '7px', padding: '8px 10px', borderRadius: '8px', background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.4)', color: '#fca5a5', fontSize: '12px', lineHeight: 1.4 }}>
            <AlertCircle size={15} style={{ flexShrink: 0, marginTop: '1px' }} />
            <span>
              A largura da bobina não pode ser menor que <strong>{fmt(minRoll, 1)} cm</strong> (o gomo tem {fmt(ctx?.geom.dimensions.larguraMaxGomoCm ?? 0, 1)} cm na batata + margens), senão corta o molde. Vamos usar no mínimo <strong>{fmt(minRoll, 1)} cm</strong>.
            </span>
          </div>
        )}

        {/* Organização: Economizar Papel vs Gomo inteiro completo */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '8px', marginTop: '2px' }}>
          <button
            type="button"
            onClick={() => setPrintMode('economy')}
            style={{
              textAlign: 'left',
              padding: '9px 10px',
              borderRadius: '8px',
              border: printMode === 'economy' ? '1px solid #38bdf8' : '1px solid #263349',
              background: printMode === 'economy' ? 'rgba(56, 189, 248, 0.12)' : '#0b0f18',
              color: '#f1f5f9',
              cursor: 'pointer',
            }}
          >
            <div style={{ fontSize: '12.5px', fontWeight: 700, color: printMode === 'economy' ? '#7dd3fc' : '#e2e8f0' }}>
              Economizar Papel (em cones)
            </div>
            <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '2px' }}>
              Divide nos cones e encaixa lado a lado para gastar menos bobina.
            </div>
          </button>

          <button
            type="button"
            onClick={() => setPrintMode('whole')}
            style={{
              textAlign: 'left',
              padding: '9px 10px',
              borderRadius: '8px',
              border: printMode === 'whole' ? '1px solid #38bdf8' : '1px solid #263349',
              background: printMode === 'whole' ? 'rgba(56, 189, 248, 0.12)' : '#0b0f18',
              color: '#f1f5f9',
              cursor: 'pointer',
            }}
          >
            <div style={{ fontSize: '12.5px', fontWeight: 700, color: printMode === 'whole' ? '#7dd3fc' : '#e2e8f0' }}>
              Gomo inteiro completo
            </div>
            <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '2px' }}>
              Molde completo contínuo de ponta a ponta (sem emenda de cones).
            </div>
          </button>
        </div>

        {printMode === 'economy' && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', paddingTop: '2px' }}>
            <span style={{ fontSize: '12px', color: '#cbd5e1' }}>Bainha de união entre os cones (cm):</span>
            <input
              type="number"
              min={0}
              max={5}
              step={0.5}
              value={joinAllowanceCm}
              onChange={(e) => setJoinAllowanceCm(Math.max(0, Math.min(5, Number(e.target.value) || 0)))}
              style={{
                width: '80px',
                padding: '6px 8px',
                background: '#0b0f18',
                border: '1px solid #2d3748',
                borderRadius: '7px',
                color: '#fff',
                fontSize: '13px',
                textAlign: 'center',
              }}
            />
          </div>
        )}
      </div>

      {/* 3. Explicação detalhada do formato selecionado + Resumo do envio */}
      <div
        style={{
          background: 'rgba(14, 165, 233, 0.08)',
          border: '1px solid rgba(56, 189, 248, 0.3)',
          borderRadius: '10px',
          padding: '12px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <div style={{ fontSize: '13px', fontWeight: 700, color: '#7dd3fc' }}>
          3. Resumo detalhado de como será enviado e impresso
        </div>

        {formato === 'plotter' && ctx && (
          <p style={{ margin: 0, fontSize: '12.5px', color: '#e2e8f0', lineHeight: 1.5 }}>
            <strong>Padrão Plotter em Bobina ({fmt(effectiveRoll, 0)} cm):</strong> o arquivo vai em PDF vetorial na{' '}
            <strong>Escala Real 1:1</strong> configurado exatamente para bobina de{' '}
            <strong>{fmt(effectiveRoll, 1)} cm de largura × {fmt(ctx.layout.totalLengthCm / 100, 2)} m de papel</strong>{' '}
            ({ctx.layout.placed.length} {ctx.layout.placed.length === 1 ? 'peça inteira completa' : 'peças encaixadas'}
            {ctx.layout.savedMeters > 0.05 ? `, economizando ${fmt(ctx.layout.savedMeters, 2)} m` : ''}). Inclui régua de conferência de{' '}
            <strong>10,0 cm exatos</strong> no topo. Leve à gráfica/plotter e peça para imprimir em{' '}
            <strong>100% (tamanho real, sem “ajustar à página”)</strong>.
          </p>
        )}

        {formato === 'a4' && ctx && (
          <p style={{ margin: 0, fontSize: '12.5px', color: '#e2e8f0', lineHeight: 1.5 }}>
            <strong>Como será enviado em Folha A4 (21 × 29,7 cm):</strong> para você imprimir em qualquer impressora comum de casa ou escritório, o molde completo em Escala 1:1 será{' '}
            <strong>fatiado automaticamente em {ctx.a4Sheets} folhas A4</strong> em formato de quebra-cabeça (
            {printMode === 'whole' ? 'gomo inteiro' : `${ctx.layout.placed.length} peças de cones`}). Cada página vai{' '}
            <strong>numerada em ordem</strong>, com <strong>seta indicando o lado do BICO</strong> e{' '}
            <strong>faixa azul tracejada de 1,8 cm</strong> de sobreposição para recortar e colar uma folha na outra perfeitamente em tamanho real.
          </p>
        )}

        {formato === 'a3' && ctx && (
          <p style={{ margin: 0, fontSize: '12.5px', color: '#e2e8f0', lineHeight: 1.5 }}>
            <strong>Por que enviar em Folha A3 (29,7 × 42 cm):</strong> a folha A3 tem o{' '}
            <strong>dobro da área da A4</strong>, reduzindo o seu molde em Escala 1:1 para apenas{' '}
            <strong>{ctx.a3Sheets} folhas A3</strong> — muito menos páginas para imprimir e bem menos emendas para colar na hora da montagem, mantendo a numeração por parte, seta para o bico e faixa tracejada de 1,8 cm.
          </p>
        )}

        <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', fontSize: '12.5px', color: '#cbd5e1', cursor: 'pointer', marginTop: '2px' }}>
          <input
            type="checkbox"
            checked={incluirFatiados}
            onChange={(e) => setIncluirFatiados(e.target.checked)}
            style={{ marginTop: '3px', accentColor: '#38bdf8' }}
          />
          <span>
            Enviar no e-mail <strong>todas as opções juntas</strong> (Plotter Bobina {fmt(effectiveRoll, 0)} cm + Folha A4 + Folha A3) para que eu tenha os 3 formatos guardados.
          </span>
        </label>

        <div style={{ background: '#0b0f18', border: '1px solid #1e293b', borderRadius: '8px', padding: '9px 11px', fontSize: '12px', color: '#94a3b8', lineHeight: 1.55 }}>
          <strong style={{ color: '#e2e8f0' }}>Destinatário:</strong> {pedido.email}
          <br />
          <strong style={{ color: '#e2e8f0' }}>Arquivos que serão anexados:</strong>{' '}
          {incluirFatiados ? (
            <>
              <code>molde-{baseSlug}-bobina-{Math.round(effectiveRoll)}cm-1-1.pdf</code>,{' '}
              <code>molde-{baseSlug}-a4.pdf</code> ({ctx?.a4Sheets ?? '—'} fls) e{' '}
              <code>molde-{baseSlug}-a3.pdf</code> ({ctx?.a3Sheets ?? '—'} fls)
            </>
          ) : formato === 'plotter' ? (
            <code>molde-{baseSlug}-bobina-{Math.round(effectiveRoll)}cm-1-1.pdf</code>
          ) : formato === 'a4' ? (
            <><code>molde-{baseSlug}-a4.pdf</code> ({ctx?.a4Sheets ?? '—'} fls)</>
          ) : (
            <><code>molde-{baseSlug}-a3.pdf</code> ({ctx?.a3Sheets ?? '—'} fls)</>
          )}
        </div>
      </div>

      {error && (
        <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.45)', color: '#fca5a5', fontSize: '12.5px' }}>
          {error}
        </div>
      )}

      {resendSuccess && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 12px', borderRadius: '8px', background: 'rgba(72, 187, 120, 0.14)', border: '1px solid rgba(72, 187, 120, 0.4)', color: '#86efac', fontSize: '12.5px', fontWeight: 600 }}>
          <CheckCircle2 size={16} /> {resendSuccess}
        </div>
      )}

      {/* 4. Ações de envio por e-mail + download direto */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <button
          type="button"
          disabled={isWorking || !ctx}
          onClick={() => void onSendEmail(currentOpts)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            background: mode === 'before_send' ? '#16a34a' : '#2563eb',
            color: '#fff',
            border: 'none',
            borderRadius: '10px',
            padding: '13px 16px',
            fontSize: '14.5px',
            fontWeight: 700,
            cursor: isWorking || !ctx ? 'default' : 'pointer',
          }}
        >
          {sendingEmail ? <Loader2 size={16} className="mold-import-spinner" /> : <Mail size={16} />}
          {sendingEmail
            ? 'Gerando e enviando para seu e-mail...'
            : mode === 'before_send'
            ? `Enviar para ${pedido.email}`
            : `Reenviar para ${pedido.email} com esta bobina`}
        </button>

        <div style={{ fontSize: '12px', color: '#94a3b8', fontWeight: 600, marginTop: '2px' }}>
          Ou baixe os arquivos diretamente agora (usando a bobina e modo acima):
        </div>

        <button
          type="button"
          disabled={isWorking || !ctx}
          onClick={() => void onDownloadFormat('plotter', currentOpts)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            background: '#0ea5e9',
            color: '#fff',
            border: 'none',
            borderRadius: '9px',
            padding: '12px 14px',
            fontSize: '13.5px',
            fontWeight: 700,
            cursor: isWorking || !ctx ? 'default' : 'pointer',
          }}
        >
          {downloadingFormat === 'plotter' ? <Loader2 size={15} className="mold-import-spinner" /> : <Download size={15} />}
          Baixar PDF Plotter 1:1 (Bobina {fmt(effectiveRoll, 0)} cm · {printMode === 'whole' ? 'Gomo inteiro' : 'Economizar papel'})
        </button>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            disabled={isWorking || !ctx}
            onClick={() => void onDownloadFormat('a4', currentOpts)}
            style={{
              flex: '1 1 140px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              background: '#1a202c',
              color: '#e2e8f0',
              border: '1px solid #2d3748',
              borderRadius: '8px',
              padding: '10px 12px',
              fontSize: '13px',
              fontWeight: 600,
              cursor: isWorking || !ctx ? 'default' : 'pointer',
            }}
          >
            {downloadingFormat === 'a4' ? <Loader2 size={14} className="mold-import-spinner" /> : <Download size={14} />}
            Baixar Folha A4 {ctx ? `(${ctx.a4Sheets} fls)` : ''}
          </button>

          <button
            type="button"
            disabled={isWorking || !ctx}
            onClick={() => void onDownloadFormat('a3', currentOpts)}
            style={{
              flex: '1 1 140px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              background: '#1a202c',
              color: '#e2e8f0',
              border: '1px solid #2d3748',
              borderRadius: '8px',
              padding: '10px 12px',
              fontSize: '13px',
              fontWeight: 600,
              cursor: isWorking || !ctx ? 'default' : 'pointer',
            }}
          >
            {downloadingFormat === 'a3' ? <Loader2 size={14} className="mold-import-spinner" /> : <Download size={14} />}
            Baixar Folha A3 {ctx ? `(${ctx.a3Sheets} fls)` : ''}
          </button>
        </div>
      </div>

      {/* Profissionais disponíveis para impressão deste molde taqueado */}
      <div style={{ marginTop: '6px' }}>
        {selectedProvider && (
          <div style={{ marginBottom: '10px', padding: '10px 12px', borderRadius: '9px', background: 'rgba(56, 189, 248, 0.12)', border: '1px solid rgba(56, 189, 248, 0.35)', color: '#e0f2fe', fontSize: '12.5px' }}>
            Profissional selecionado: <strong>{selectedProvider.nome}</strong> · Clique em <strong>WhatsApp</strong> no card abaixo para enviar o seu arquivo PDF.
          </div>
        )}
        <ServiceProvidersList
          providers={providers}
          title="Quem imprime esse molde taqueado para você"
          subtitle="Escolha um profissional cadastrado que trabalha com impressão de molde taqueado e fale direto pelo WhatsApp."
          defaultFilter="impressao_molde_taqueado"
          selectedId={selectedProvider?.id ?? null}
          onSelectProvider={(p) => setSelectedProvider(p)}
          whatsappContextMessage={`Olá! Acabei de gerar meu molde taqueado "${pedido.modelo_nome}" (${pedido.tamanho_cm} cm, ${pedido.gomos} gomos${pedido.chave_unica ? `, chave ${pedido.chave_unica}` : ''}) na bobina ${Math.round(effectiveRoll)} cm pelo Alisson Projetos e gostaria de orçar a impressão!`}
          emptyText="Ainda não há prestadores de impressão de molde taqueado ativos nesta lista."
        />
      </div>
    </div>
  );
}
