
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { financeiroService, Parcela } from '../services/financeiroService';
import { formatarMoeda, toLocalDateString } from '../utils/formatadores';
import { BlocoFluxo, CelulaMes, LinhaFluxo, VisaoFluxo, grupoDaParcela, montarFluxo, parcelaAberta } from '../utils/fluxoConciliacao';
import Button from '../components/UI/Button';
import ConciliacaoOcrDrawer from '../components/Conciliacao/ConciliacaoOcrDrawer';
import ModalBaixaCliente from '../components/Conciliacao/ModalBaixaCliente';
import { Search, ArrowUpRight, CalendarDays, AlertTriangle, History, ChevronLeft, ChevronRight, ScanLine, HandCoins } from 'lucide-react';

const MESES = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
const ROTULO_GRUPO = { planejamento: 'Planejamento', extra: 'Extras' };

const segBtn = (active: boolean) =>
  `h-8 px-3 flex items-center justify-center rounded-md text-[12px] font-semibold transition-all ${active ? 'bg-surface-3 text-primary' : 'text-faint hover:text-muted active:bg-surface-3/60'}`;

const valorOuTraco = (v: number) => (Math.abs(v) < 0.005 ? '—' : formatarMoeda(v));
const dataCurta = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** Recebido do mês, com a data de liquidação abaixo; pagamento depois do vencimento fica em âmbar. */
const CelulaRecebido: React.FC<{ c: CelulaMes; total?: boolean }> = ({ c, total }) => {
  if (c.recebido < 0.005) return <span className="text-faint">—</span>;
  const ultima = [...c.liquidacoes].sort((a, b) => b.data.localeCompare(a.data))[0];
  const atraso = Math.max(0, ...c.liquidacoes.map(l => l.diasAtraso));
  return (
    <>
      <span className={total ? 'font-bold' : 'font-semibold'}>{formatarMoeda(c.recebido)}</span>
      {!total && ultima && (
        <span
          className="block text-[9.5px] font-medium leading-tight mt-0.5"
          style={{ color: atraso > 0 ? 'var(--warning)' : 'var(--text-faint)' }}
          title={atraso > 0 ? `Pago ${atraso} dia(s) depois do vencimento` : 'Data de liquidação'}
        >
          {dataCurta(ultima.data)}{c.liquidacoes.length > 1 ? ` +${c.liquidacoes.length - 1}` : ''}{atraso > 0 ? ` · +${atraso}d` : ''}
        </span>
      )}
    </>
  );
};

/** Em aberto do mês; a parte vencida aparece em vermelho, com o atraso no tooltip. */
const CelulaAberto: React.FC<{ c: CelulaMes; total?: boolean }> = ({ c, total }) => {
  if (c.emAberto < 0.005) return <span className="text-faint">—</span>;
  const vencido = c.vencido > 0.005;
  return (
    <span
      className={total ? 'font-bold' : 'font-semibold'}
      style={{ color: vencido ? 'var(--danger)' : undefined }}
      title={vencido ? (total ? `${formatarMoeda(c.vencido)} vencido` : `Vencido há ${c.diasVencido} dia(s)`) : 'A vencer'}
    >
      {formatarMoeda(c.emAberto)}
    </span>
  );
};

const ConciliacaoPage: React.FC = () => {
  const hoje = toLocalDateString(new Date());
  const anoAtual = Number(hoje.slice(0, 4));
  const mesAtual = Number(hoje.slice(5, 7)) - 1;

  const [ano, setAno] = useState(anoAtual);
  const [visao, setVisao] = useState<VisaoFluxo>('competencia');
  const [busca, setBusca] = useState('');
  const [soAtraso, setSoAtraso] = useState(false);
  const [parcelas, setParcelas] = useState<Parcela[]>([]);
  const [loading, setLoading] = useState(true);
  const [isOcrDrawerOpen, setIsOcrDrawerOpen] = useState(false);
  const [baixa, setBaixa] = useState<{ linha: LinhaFluxo; grupo: BlocoFluxo['grupo'] } | null>(null);

  const carregarDados = useCallback(async () => {
    setLoading(true);
    try {
      setParcelas(await financeiroService.listarFluxoAno(ano));
    } catch (err) {
      console.error('Erro ao carregar o fluxo:', err);
    } finally {
      setLoading(false);
    }
  }, [ano]);

  useEffect(() => { carregarDados(); }, [carregarDados]);

  const { blocos, resumo } = useMemo(
    () => montarFluxo(parcelas, { ano, hoje, visao, termo: busca, soAtraso }),
    [parcelas, ano, hoje, visao, busca, soAtraso],
  );

  // Parcelas em aberto do cliente no grupo, do ano exibido e anteriores.
  const parcelasDaBaixa = useMemo(() => {
    if (!baixa) return [];
    return parcelas
      .filter(p => p.cliente_id === baixa.linha.clienteId && grupoDaParcela(p) === baixa.grupo && parcelaAberta(p)
        && Number(p.data_vencimento.slice(0, 4)) <= ano)
      .sort((a, b) => a.data_vencimento.localeCompare(b.data_vencimento));
  }, [baixa, parcelas, ano]);

  const semLinhas = blocos.every(b => b.linhas.length === 0);
  const thBase = 'px-2.5 py-2 text-[10px] font-bold uppercase tracking-wider whitespace-nowrap';
  const tdValor = 'px-2.5 py-2 text-[12px] text-right whitespace-nowrap align-top';
  const destaqueMes = (i: number) => (ano === anoAtual && i === mesAtual ? 'bg-primary/5' : '');
  const colunaFixa = 'sticky left-0 z-10';

  const kpi = (rotulo: React.ReactNode, valor: React.ReactNode, icone: React.ReactNode, cor: string, extra?: React.ReactNode) => (
    <div className="bg-surface border border-subtle p-4 rounded-xl flex flex-col h-[108px]">
      <div className="flex items-center justify-between gap-2 mb-4">
        <span className="text-[11px] font-medium text-faint leading-none">{rotulo}</span>
        {extra}
      </div>
      <div className="flex justify-between items-end mt-auto gap-2">
        <div className="min-w-0">{valor}</div>
        <div className="p-1.5 rounded-lg shrink-0" style={{ backgroundColor: `color-mix(in srgb, ${cor} 14%, transparent)`, color: cor }}>{icone}</div>
      </div>
    </div>
  );
  const valorKpi = (v: number) => <p className="text-[24px] font-bold text-main tracking-tight leading-none truncate">{formatarMoeda(v)}</p>;

  return (
    <div className="animate-fade-in max-w-[1600px] mx-auto pb-24 px-4 lg:px-8">
      <div className="pt-2 pb-6 border-b border-subtle mb-6">
        <div className="flex flex-col lg:flex-row lg:justify-between lg:items-center gap-3 mb-6">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center bg-surface-2 rounded-lg border border-subtle h-9 overflow-hidden">
              <button onClick={() => setAno(a => a - 1)} className="h-full px-2 text-faint hover:text-main hover:bg-surface-3 transition-colors" title="Ano anterior">
                <ChevronLeft size={16} />
              </button>
              <span className="px-3 text-[13px] font-semibold text-main min-w-[64px] text-center">{ano}</span>
              <button onClick={() => setAno(a => a + 1)} className="h-full px-2 text-faint hover:text-main hover:bg-surface-3 transition-colors" title="Próximo ano">
                <ChevronRight size={16} />
              </button>
            </div>

            <div className="flex bg-surface-2 p-0.5 rounded-lg border border-subtle h-9 items-center" title="Competência: recebido no mês do vencimento. Caixa: no mês em que o pagamento entrou.">
              {([['competencia', 'Competência'], ['caixa', 'Caixa']] as const).map(([id, label]) => (
                <button key={id} onClick={() => setVisao(id)} className={segBtn(visao === id)}>{label}</button>
              ))}
            </div>

            <button
              onClick={() => setSoAtraso(v => !v)}
              className="h-9 px-3 rounded-lg font-semibold text-[12px] flex items-center gap-1.5 border transition-all"
              style={soAtraso
                ? { backgroundColor: 'rgba(248,113,113,0.14)', color: 'var(--danger)', borderColor: 'rgba(248,113,113,0.3)' }
                : { backgroundColor: 'var(--bg-surface-2)', color: 'var(--text-muted)', borderColor: 'var(--border)' }}
            >
              <History size={14} /> Só em atraso
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative group lg:w-64 flex-1 lg:flex-none">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-faint group-focus-within:text-primary transition-colors" />
              <input
                type="text"
                placeholder="Buscar cliente..."
                value={busca}
                onChange={e => setBusca(e.target.value)}
                className="w-full pl-9 pr-3 h-9 bg-surface-2 border border-subtle rounded-lg font-medium text-[13px] outline-none focus:border-primary transition-all text-main placeholder:text-faint"
              />
            </div>
            <Button variant="outline" size="md" onClick={() => setIsOcrDrawerOpen(true)} className="h-9 gap-2 text-[12px] font-semibold shrink-0">
              <ScanLine size={15} />
              Conciliar arquivo
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {kpi(`Receita prevista (líquida) · ${ano}`, valorKpi(resumo.previsto), <CalendarDays size={16} strokeWidth={2.5} />, 'var(--primary)')}
          {kpi('Saldo período anterior', valorKpi(resumo.saldoAnterior), <History size={16} strokeWidth={2.5} />, 'var(--warning)')}
          {kpi(`Liquidação acumulada · ${visao === 'caixa' ? 'caixa' : 'competência'}`, valorKpi(resumo.liquidado), <ArrowUpRight size={16} strokeWidth={2.5} />, 'var(--info)')}
          {kpi(
            'Saldo a conciliar',
            <>
              <p className="text-[18px] font-bold tracking-tight leading-none truncate" style={{ color: resumo.vencido > 0 ? 'var(--danger)' : 'var(--text-main)' }}>
                {formatarMoeda(resumo.vencido)} <span className="text-[11px] font-semibold">vencido</span>
              </p>
              <p className="text-[12px] font-semibold text-muted mt-1.5 truncate">{formatarMoeda(resumo.aVencer)} a vencer</p>
            </>,
            <AlertTriangle size={16} strokeWidth={2.5} />,
            'var(--danger)',
            resumo.qtdVencidas > 0 ? <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold" style={{ color: 'var(--danger)', backgroundColor: 'rgba(248,113,113,0.12)' }}>{resumo.qtdVencidas} em atraso</span> : undefined,
          )}
        </div>
      </div>

      {loading && parcelas.length === 0 ? (
        <div className="py-32 flex justify-center"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[color:var(--primary)]" /></div>
      ) : semLinhas ? (
        <p className="py-32 text-center text-faint font-semibold text-[12px]">Nenhum recebível em {ano} para os filtros.</p>
      ) : (
        <div className="bg-surface rounded-xl border border-subtle overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-subtle">
                <th rowSpan={2} className={`${thBase} ${colunaFixa} bg-surface text-faint min-w-[220px] border-r border-subtle`}>Cliente</th>
                {MESES.map((m, i) => (
                  <th key={m} colSpan={2} className={`${thBase} text-center border-l border-subtle ${ano === anoAtual && i === mesAtual ? 'text-primary bg-primary/5' : 'text-muted'}`}>{m}</th>
                ))}
                <th rowSpan={2} className={`${thBase} text-right text-muted border-l border-subtle`}>Total<br />recebido</th>
                <th rowSpan={2} className={`${thBase} text-right text-muted`}>Total<br />em aberto</th>
                <th rowSpan={2} className={`${thBase} text-right text-muted`}>Saldo em aberto<br />período anterior</th>
              </tr>
              <tr className="border-b border-subtle">
                {MESES.map((m, i) => (
                  <React.Fragment key={m}>
                    <th className={`${thBase} text-right text-faint border-l border-subtle ${destaqueMes(i)}`}>Recebido</th>
                    <th className={`${thBase} text-right text-faint ${destaqueMes(i)}`}>Em aberto</th>
                  </React.Fragment>
                ))}
              </tr>
            </thead>
            <tbody>
              {blocos.filter(b => b.linhas.length > 0).map(bloco => (
                <React.Fragment key={bloco.grupo}>
                  <tr className="bg-surface-2 border-b border-subtle">
                    <td className={`px-2.5 py-2 text-[12px] font-bold uppercase tracking-wider text-main ${colunaFixa} bg-surface-2 border-r border-subtle`}>{ROTULO_GRUPO[bloco.grupo]}</td>
                    {bloco.total.meses.map((c, i) => (
                      <React.Fragment key={i}>
                        <td className={`${tdValor} border-l border-subtle ${destaqueMes(i)}`}><CelulaRecebido c={c} total /></td>
                        <td className={`${tdValor} ${destaqueMes(i)}`}><CelulaAberto c={c} total /></td>
                      </React.Fragment>
                    ))}
                    <td className={`${tdValor} font-bold border-l border-subtle`}>{valorOuTraco(bloco.total.totalRecebido)}</td>
                    <td className={`${tdValor} font-bold`}>{valorOuTraco(bloco.total.totalAberto)}</td>
                    <td className={`${tdValor} font-bold`} style={{ color: bloco.total.saldoAnterior > 0 ? 'var(--danger)' : undefined }}>{valorOuTraco(bloco.total.saldoAnterior)}</td>
                  </tr>
                  {bloco.linhas.map(linha => (
                    <tr key={`${bloco.grupo}:${linha.clienteId}`} className="group border-b border-subtle hover:bg-surface-2/60 transition-colors">
                      <td className={`px-2.5 py-2 ${colunaFixa} bg-surface group-hover:bg-surface-2 border-r border-subtle`}>
                        <div className="flex items-center justify-between gap-2 max-w-[260px]">
                          <span className="flex items-center gap-1.5 min-w-0">
                            {linha.emAtraso && <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: 'var(--danger)' }} title="Tem parcela vencida em aberto" />}
                            <span className="text-[12.5px] font-semibold text-main truncate">{linha.nome}</span>
                          </span>
                          {(linha.totalAberto > 0 || linha.saldoAnterior > 0) && (
                            <button
                              type="button"
                              onClick={() => setBaixa({ linha, grupo: bloco.grupo })}
                              title="Baixar recebimentos"
                              className="shrink-0 p-1 rounded-md text-faint opacity-60 hover:opacity-100 hover:text-primary hover:bg-surface-3 transition-all"
                            >
                              <HandCoins size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                      {linha.meses.map((c, i) => (
                        <React.Fragment key={i}>
                          <td className={`${tdValor} text-main border-l border-subtle ${destaqueMes(i)}`}><CelulaRecebido c={c} /></td>
                          <td className={`${tdValor} text-main ${destaqueMes(i)}`}><CelulaAberto c={c} /></td>
                        </React.Fragment>
                      ))}
                      <td className={`${tdValor} font-semibold text-main border-l border-subtle`}>{valorOuTraco(linha.totalRecebido)}</td>
                      <td className={`${tdValor} font-semibold text-main`}>{valorOuTraco(linha.totalAberto)}</td>
                      <td className={`${tdValor} font-semibold`} style={{ color: linha.saldoAnterior > 0 ? 'var(--danger)' : 'var(--text-main)' }}>{valorOuTraco(linha.saldoAnterior)}</td>
                    </tr>
                  ))}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {baixa && (
        <ModalBaixaCliente
          nome={baixa.linha.nome}
          parcelas={parcelasDaBaixa}
          hoje={hoje}
          onClose={() => setBaixa(null)}
          onConcluido={() => { setBaixa(null); carregarDados(); }}
        />
      )}

      <ConciliacaoOcrDrawer
        open={isOcrDrawerOpen}
        onClose={() => setIsOcrDrawerOpen(false)}
        onConcluido={carregarDados}
      />
    </div>
  );
};

export default ConciliacaoPage;
