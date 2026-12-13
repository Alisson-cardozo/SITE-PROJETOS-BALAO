import { useEffect, useRef, useState } from 'react';
import { Bot, CheckCircle2, CornerUpLeft, RotateCcw, Send } from 'lucide-react';
import type { FreeModuleDef } from '../lib/gomoWizardEngine';

type TipoTaco = 'unico' | 'progressivo';
type Etapa = 'tipo' | 'tamanhoUnico' | 'porGomo' | 'subindo' | 'tamanhoParte' | 'concluido';

interface Parte {
  tacosPorGomo: number;
  tacosSubindo: number;
  tamanhoTaco: number;
}

interface Msg {
  from: 'bot' | 'user';
  text: string;
}

interface Snapshot {
  msgs: Msg[];
  etapa: Etapa;
  tipo: TipoTaco;
  tamanhoUnico: number;
  partes: Parte[];
  curPorGomo: number;
  curSubindo: number;
}

const ORDINAIS = ['primeira', 'segunda', 'terceira', 'quarta', 'quinta', 'sexta', 'sétima', 'oitava', 'nona', 'décima'];
const TACO_SIZES = [2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 8, 9, 10, 12, 15];

function ordinal(i: number): string {
  return ORDINAIS[i] ?? `${i + 1}ª`;
}

function somaAltura(partes: Parte[]): number {
  return Math.round(partes.reduce((s, p) => s + p.tacosSubindo * p.tamanhoTaco, 0) * 10) / 10;
}

function toFreeModules(partes: Parte[]): FreeModuleDef[] {
  return partes.map((p, idx) => ({
    id: `carla_${idx}`,
    heightCm: Math.max(1, Math.round(p.tacosSubindo * p.tamanhoTaco * 10) / 10),
    tacoHeightCm: Math.max(0.5, p.tamanhoTaco),
    cols: Math.max(1, Math.round(p.tacosPorGomo)),
  }));
}

interface WizardCarlaAssistantProps {
  moldName: string;
  targetLengthCm: number;
  gomos: number;
  onApplyModules: (modules: FreeModuleDef[]) => void;
  onCompleted?: () => void;
}

export function WizardCarlaAssistant({
  moldName,
  targetLengthCm,
  gomos,
  onApplyModules,
  onCompleted,
}: WizardCarlaAssistantProps) {
  const safeTarget = Math.max(10, Math.round(targetLengthCm * 10) / 10);

  const [msgs, setMsgs] = useState<Msg[]>([
    {
      from: 'bot',
      text: `Oi! Eu sou a Carla 🙂 Vamos montar o taqueamento do gomo "${moldName}" (${safeTarget.toLocaleString('pt-BR')} cm · ${gomos} gomos) de baixo para cima.`,
    },
    { from: 'bot', text: 'O molde todo usa tacos de tamanho único, ou é progressivo?' },
  ]);
  const [etapa, setEtapa] = useState<Etapa>('tipo');
  const [tipo, setTipo] = useState<TipoTaco>('unico');
  const [tamanhoUnico, setTamanhoUnico] = useState<number>(5);
  const [partes, setPartes] = useState<Parte[]>([]);
  const [curPorGomo, setCurPorGomo] = useState<number>(0);
  const [curSubindo, setCurSubindo] = useState<number>(0);
  const [history, setHistory] = useState<Snapshot[]>([]);
  const [inputVal, setInputVal] = useState('');
  const [erro, setErro] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [msgs, etapa]);

  const pushHist = () => {
    setHistory((h) => [
      ...h,
      { msgs, etapa, tipo, tamanhoUnico, partes, curPorGomo, curSubindo },
    ]);
  };

  const voltar = () => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const prev = h[h.length - 1];
      setMsgs(prev.msgs);
      setEtapa(prev.etapa);
      setTipo(prev.tipo);
      setTamanhoUnico(prev.tamanhoUnico);
      setPartes(prev.partes);
      setCurPorGomo(prev.curPorGomo);
      setCurSubindo(prev.curSubindo);
      setInputVal('');
      setErro(null);
      if (prev.partes.length > 0) {
        onApplyModules(toFreeModules(prev.partes));
      }
      return h.slice(0, -1);
    });
  };

  const reiniciar = () => {
    setMsgs([
      {
        from: 'bot',
        text: `Conversa reiniciada para "${moldName}" (${safeTarget.toLocaleString('pt-BR')} cm · ${gomos} gomos).`,
      },
      { from: 'bot', text: 'O molde todo usa tacos de tamanho único, ou é progressivo?' },
    ]);
    setEtapa('tipo');
    setTipo('unico');
    setTamanhoUnico(5);
    setPartes([]);
    setCurPorGomo(0);
    setCurSubindo(0);
    setHistory([]);
    setInputVal('');
    setErro(null);
  };

  const escolherTipo = (t: TipoTaco) => {
    pushHist();
    setTipo(t);
    const label = t === 'unico' ? 'Tamanho único' : 'Progressivo';
    if (t === 'unico') {
      setMsgs((m) => [
        ...m,
        { from: 'user', text: label },
        { from: 'bot', text: 'Qual a altura de cada taco, em cm? (ex: 5 cm)' },
      ]);
      setEtapa('tamanhoUnico');
    } else {
      setMsgs((m) => [
        ...m,
        { from: 'user', text: label },
        { from: 'bot', text: `Na ${ordinal(0)} parte (começando pela boca), quantos tacos por gomo?` },
      ]);
      setEtapa('porGomo');
    }
  };

  const registrarParte = (novaParte: Parte, labelUsuario: string) => {
    const novas = [...partes, novaParte];
    setPartes(novas);
    setCurPorGomo(0);
    setCurSubindo(0);
    onApplyModules(toFreeModules(novas));

    const acc = somaAltura(novas);
    const faltam = Math.round((safeTarget - acc) * 10) / 10;
    const completo = faltam <= 0.05 || (tipo === 'unico' && faltam < tamanhoUnico);
    const partH = Math.round(novaParte.tacosSubindo * novaParte.tamanhoTaco * 10) / 10;

    const resumoBot = `✔ ${novaParte.tacosPorGomo} por gomo · ${novaParte.tacosSubindo} subindo · taco ${novaParte.tamanhoTaco} cm (${partH} cm).\nAcumulado: ${acc} / ${safeTarget} cm.`;

    if (completo) {
      setMsgs((m) => [
        ...m,
        { from: 'user', text: labelUsuario },
        {
          from: 'bot',
          text: `${resumoBot}\nPronto! Molde completo (${novas.length} módulo(s)). O desenho ao lado já foi atualizado — pode avançar para Cones/Impressão!`,
        },
      ]);
      setEtapa('concluido');
      onCompleted?.();
    } else {
      setMsgs((m) => [
        ...m,
        { from: 'user', text: labelUsuario },
        {
          from: 'bot',
          text: `${resumoBot} Faltam ${faltam} cm.`,
        },
        {
          from: 'bot',
          text: `Na ${ordinal(novas.length)} parte subindo, quantos tacos por gomo?`,
        },
      ]);
      setEtapa('porGomo');
    }
  };

  const processarNumero = (n: number, label: string) => {
    pushHist();
    setErro(null);

    if (etapa === 'tamanhoUnico') {
      setTamanhoUnico(n);
      setMsgs((m) => [
        ...m,
        { from: 'user', text: label },
        { from: 'bot', text: `Certo, taco único de ${n} cm. Na ${ordinal(0)} parte (boca), quantos tacos por gomo?` },
      ]);
      setEtapa('porGomo');
      return;
    }

    if (etapa === 'porGomo') {
      setCurPorGomo(n);
      setMsgs((m) => [
        ...m,
        { from: 'user', text: label },
        { from: 'bot', text: `Nessa parte com ${n} tacos por gomo, quantos tacos subindo?` },
      ]);
      setEtapa('subindo');
      return;
    }

    if (etapa === 'subindo') {
      if (tipo === 'progressivo') {
        setCurSubindo(n);
        setMsgs((m) => [
          ...m,
          { from: 'user', text: label },
          { from: 'bot', text: 'Qual o tamanho (altura em cm) do taco dessa parte?' },
        ]);
        setEtapa('tamanhoParte');
        return;
      }

      const acc = somaAltura(partes);
      const faltam = Math.round((safeTarget - acc) * 10) / 10;
      const partH = Math.round(n * tamanhoUnico * 10) / 10;
      if (partH > faltam + 0.05) {
        const maxSub = Math.max(1, Math.floor((faltam + 0.05) / tamanhoUnico));
        setMsgs((m) => [
          ...m,
          { from: 'user', text: label },
          {
            from: 'bot',
            text: `Isso passa do comprimento (${safeTarget} cm). Faltam ${faltam} cm — cabem no máximo ${maxSub} tacos subindo (de ${tamanhoUnico} cm). Toque em "Voltar" ou digite até ${maxSub}.`,
          },
        ]);
        return;
      }

      registrarParte({ tacosPorGomo: curPorGomo, tacosSubindo: n, tamanhoTaco: tamanhoUnico }, label);
      return;
    }

    if (etapa === 'tamanhoParte') {
      const acc = somaAltura(partes);
      const faltam = Math.round((safeTarget - acc) * 10) / 10;
      const partH = Math.round(curSubindo * n * 10) / 10;
      if (partH > faltam + 0.05) {
        setMsgs((m) => [
          ...m,
          { from: 'user', text: label },
          {
            from: 'bot',
            text: `Passou de ${safeTarget} cm (${curSubindo} × ${n} = ${partH} cm, faltam ${faltam} cm). Escolha um tamanho menor ou clique em Voltar.`,
          },
        ]);
        return;
      }
      registrarParte({ tacosPorGomo: curPorGomo, tacosSubindo: curSubindo, tamanhoTaco: n }, label);
    }
  };

  const finalizarComUltimaParte = () => {
    if (partes.length === 0) return;
    pushHist();
    const acc = somaAltura(partes);
    const faltam = Math.round((safeTarget - acc) * 10) / 10;
    let finais = partes;
    if (faltam > 0.05) {
      const last = partes[partes.length - 1];
      const fillSub = Math.max(1, Math.round(faltam / last.tamanhoTaco));
      finais = [
        ...partes,
        { tacosPorGomo: last.tacosPorGomo, tacosSubindo: fillSub, tamanhoTaco: last.tamanhoTaco },
      ];
      setPartes(finais);
      onApplyModules(toFreeModules(finais));
    }
    setMsgs((m) => [
      ...m,
      { from: 'user', text: 'Completar restante e aplicar' },
      {
        from: 'bot',
        text: `Aplicado! ${finais.length} módulo(s) gerados no desenho ao lado. Avance para as próximas etapas (Cones, 3D e Impressão 1:1).`,
      },
    ]);
    setEtapa('concluido');
    onCompleted?.();
  };

  const enviarInput = () => {
    const n = Number(inputVal.replace(',', '.'));
    if (!Number.isFinite(n) || n <= 0) {
      setErro('Digite um número maior que zero.');
      return;
    }
    setInputVal('');
    processarNumero(n, `${n}`);
  };

  const accNow = somaAltura(partes);
  const inputVisivel = etapa === 'porGomo' || etapa === 'subindo';
  const sizeVisivel = etapa === 'tamanhoUnico' || etapa === 'tamanhoParte';

  return (
    <div
      style={{
        background: '#0b0f18',
        border: '1px solid rgba(56, 189, 248, 0.3)',
        borderRadius: '10px',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        height: '380px',
      }}
    >
      <div
        style={{
          background: '#111827',
          borderBottom: '1px solid #1e293b',
          padding: '8px 10px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', fontWeight: 700, color: '#e0f2fe' }}>
          <Bot size={15} color="#38bdf8" /> Carla IA · {accNow}/{safeTarget} cm
        </span>
        <button
          type="button"
          onClick={reiniciar}
          title="Reiniciar conversa"
          style={{
            background: 'transparent',
            border: '1px solid #263349',
            color: '#94a3b8',
            borderRadius: 6,
            padding: '3px 7px',
            fontSize: '0.7rem',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
          }}
        >
          <RotateCcw size={11} /> Reiniciar
        </button>
      </div>

      <div
        ref={scrollRef}
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '10px',
          display: 'flex',
          flexDirection: 'column',
          gap: '7px',
        }}
      >
        {msgs.map((m, i) => (
          <div
            key={i}
            style={{
              alignSelf: m.from === 'bot' ? 'flex-start' : 'flex-end',
              maxWidth: '90%',
              background: m.from === 'bot' ? '#1a2234' : '#0284c7',
              color: m.from === 'bot' ? '#e2e8f0' : '#fff',
              padding: '7px 10px',
              borderRadius: '9px',
              fontSize: '0.76rem',
              lineHeight: 1.4,
              whiteSpace: 'pre-line',
            }}
          >
            {m.text}
          </div>
        ))}
      </div>

      <div style={{ borderTop: '1px solid #1e293b', padding: '8px', background: '#111827', display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {history.length > 0 && etapa !== 'concluido' && (
          <button
            type="button"
            onClick={voltar}
            style={{
              alignSelf: 'flex-start',
              background: 'none',
              border: 'none',
              color: '#7dd3fc',
              fontSize: '0.72rem',
              cursor: 'pointer',
              padding: 0,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <CornerUpLeft size={12} /> Voltar etapa
          </button>
        )}

        {erro && <span style={{ color: '#fca5a5', fontSize: '0.72rem' }}>{erro}</span>}

        {etapa === 'tipo' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <button type="button" className="gomo-wiz-btn primary" style={{ padding: '7px 8px', fontSize: '0.76rem' }} onClick={() => escolherTipo('unico')}>
              Tamanho único
            </button>
            <button type="button" className="gomo-wiz-btn" style={{ padding: '7px 8px', fontSize: '0.76rem' }} onClick={() => escolherTipo('progressivo')}>
              Progressivo
            </button>
          </div>
        )}

        {sizeVisivel && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4, maxHeight: 82, overflowY: 'auto' }}>
              {TACO_SIZES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => processarNumero(s, `${s} cm`)}
                  style={{
                    background: '#1e293b',
                    border: '1px solid #334155',
                    color: '#e2e8f0',
                    borderRadius: 6,
                    padding: '5px 2px',
                    fontSize: '0.72rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {s} cm
                </button>
              ))}
            </div>
          </div>
        )}

        {inputVisivel && (
          <div style={{ display: 'flex', gap: 5 }}>
            <input
              type="number"
              min={1}
              value={inputVal}
              onChange={(e) => {
                setInputVal(e.target.value);
                setErro(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') enviarInput();
              }}
              placeholder="Quantidade..."
              style={{
                flex: 1,
                minWidth: 0,
                padding: '7px 9px',
                background: '#0b0f18',
                border: '1px solid #334155',
                borderRadius: 7,
                color: '#fff',
                fontSize: '0.78rem',
              }}
            />
            <button
              type="button"
              className="gomo-wiz-btn primary"
              style={{ flex: '0 0 auto', padding: '7px 10px' }}
              onClick={enviarInput}
            >
              <Send size={13} />
            </button>
          </div>
        )}

        {etapa === 'porGomo' && partes.length > 0 && (
          <button
            type="button"
            onClick={finalizarComUltimaParte}
            style={{
              background: 'rgba(22, 163, 74, 0.16)',
              border: '1px solid rgba(74, 222, 128, 0.45)',
              color: '#86efac',
              borderRadius: 7,
              padding: '6px 8px',
              fontSize: '0.72rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            ✅ Finalizar completando o restante
          </button>
        )}

        {etapa === 'concluido' && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, color: '#4ade80', fontSize: '0.76rem', fontWeight: 700, padding: '4px 0' }}>
            <CheckCircle2 size={14} /> Taqueamento aplicado ao molde!
          </div>
        )}
      </div>
    </div>
  );
}
