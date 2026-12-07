/**
 * Fluxo financeiro anual da Conciliação: uma linha por cliente em Planejamento e em Extras, com
 * Recebido e Em aberto em cada mês. Atraso é calculado pela data (vencimento antes de hoje com a
 * parcela em aberto), porque o status `atrasado` não é gravado pelo sistema.
 */

/** Competência: Recebido no mês do vencimento. Caixa: Recebido no mês em que o pagamento entrou. */
export type VisaoFluxo = 'competencia' | 'caixa';
export type GrupoFluxo = 'planejamento' | 'extra';

export interface ParcelaFluxo {
  id: string;
  cliente_id: string;
  valor_previsto: number;
  valor_pago?: number | null;
  data_vencimento: string;
  data_pagamento?: string | null;
  status: string;
  clientes?: { nome: string } | null;
  contratos?: { descricao?: string; tipo?: string; tipo_extra?: string | null; repasse_percentual?: number | null } | null;
}

export interface Liquidacao { data: string; diasAtraso: number }

export interface CelulaMes {
  recebido: number;
  emAberto: number;
  /** Parte do Em aberto já vencida. */
  vencido: number;
  /** Maior atraso, em dias, entre as parcelas vencidas em aberto do mês. */
  diasVencido: number;
  liquidacoes: Liquidacao[];
}

export interface LinhaFluxo {
  clienteId: string;
  nome: string;
  /** Tipo do extra (ex.: Seguros); vazio no planejamento. */
  subgrupo: string;
  meses: CelulaMes[];
  totalRecebido: number;
  totalAberto: number;
  saldoAnterior: number;
  /** Tem parcela em aberto já vencida, no ano ou antes dele. */
  emAtraso: boolean;
}

export interface SubgrupoFluxo {
  nome: string;
  linhas: LinhaFluxo[];
  total: LinhaFluxo;
}

export interface BlocoFluxo {
  grupo: GrupoFluxo;
  linhas: LinhaFluxo[];
  /** Extras separados por tipo; vazio no planejamento. */
  subgrupos: SubgrupoFluxo[];
  total: LinhaFluxo;
}

export interface ResumoFluxo {
  /** Líquido previsto de tudo que vence no ano, pago ou não. */
  previsto: number;
  liquidado: number;
  vencido: number;
  qtdVencidas: number;
  aVencer: number;
  saldoAnterior: number;
}

export interface OpcoesFluxo {
  ano: number;
  /** YYYY-MM-DD */
  hoje: string;
  visao: VisaoFluxo;
  termo?: string;
  soAtraso?: boolean;
}

const ABERTOS = ['pendente', 'atrasado'];
const FORA_DO_FLUXO = ['cancelado', 'pausado'];

const dia = (data?: string | null) => (data || '').slice(0, 10);
const anoDe = (data: string) => Number(data.slice(0, 4));
const mesDe = (data: string) => Number(data.slice(5, 7)) - 1;
const diasEntre = (de: string, ate: string) =>
  Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86400000);

export const grupoDaParcela = (p: ParcelaFluxo): GrupoFluxo => p.contratos?.tipo === 'planejamento' ? 'planejamento' : 'extra';
export const SEM_TIPO_EXTRA = 'Outros extras';
export const subgrupoDaParcela = (p: ParcelaFluxo) => grupoDaParcela(p) === 'extra' ? (p.contratos?.tipo_extra || SEM_TIPO_EXTRA) : '';
export const liquidoPrevisto = (p: ParcelaFluxo) => (Number(p.valor_previsto) || 0) * ((p.contratos?.repasse_percentual || 100) / 100);
export const parcelaAberta = (p: ParcelaFluxo) => ABERTOS.includes(p.status);
export const parcelaVencida = (p: ParcelaFluxo, hoje: string) => parcelaAberta(p) && dia(p.data_vencimento) < hoje;

const celulaVazia = (): CelulaMes => ({ recebido: 0, emAberto: 0, vencido: 0, diasVencido: 0, liquidacoes: [] });
const linhaVazia = (clienteId: string, nome: string, subgrupo = ''): LinhaFluxo => ({
  clienteId, nome, subgrupo, meses: Array.from({ length: 12 }, celulaVazia),
  totalRecebido: 0, totalAberto: 0, saldoAnterior: 0, emAtraso: false,
});

const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Monta os blocos de Planejamento e Extras e o resumo dos KPIs. O resumo ignora busca e filtro. */
export const montarFluxo = (parcelas: ParcelaFluxo[], opcoes: OpcoesFluxo): { blocos: BlocoFluxo[]; resumo: ResumoFluxo } => {
  const { ano, hoje, visao } = opcoes;
  const linhas = new Map<string, LinhaFluxo>();
  const resumo: ResumoFluxo = { previsto: 0, liquidado: 0, vencido: 0, qtdVencidas: 0, aVencer: 0, saldoAnterior: 0 };

  parcelas.forEach(p => {
    if (FORA_DO_FLUXO.includes(p.status)) return;
    const vencimento = dia(p.data_vencimento);
    const pagamento = dia(p.data_pagamento);
    const grupo = grupoDaParcela(p);
    const subgrupo = subgrupoDaParcela(p);
    const chave = `${grupo}:${subgrupo}:${p.cliente_id}`;
    const linha = () => {
      if (!linhas.has(chave)) linhas.set(chave, linhaVazia(p.cliente_id, p.clientes?.nome || 'Cliente não identificado', subgrupo));
      return linhas.get(chave)!;
    };
    const venceNoAno = anoDe(vencimento) === ano;
    if (venceNoAno) resumo.previsto += liquidoPrevisto(p);

    if (p.status === 'pago') {
      const dataMes = visao === 'caixa' ? (pagamento || vencimento) : vencimento;
      if (anoDe(dataMes) !== ano) return;
      const valor = Number(p.valor_pago) || 0;
      const celula = linha().meses[mesDe(dataMes)];
      celula.recebido += valor;
      if (pagamento) celula.liquidacoes.push({ data: pagamento, diasAtraso: Math.max(0, diasEntre(vencimento, pagamento)) });
      linha().totalRecebido += valor;
      resumo.liquidado += valor;
      return;
    }

    if (!parcelaAberta(p)) return;
    const valor = liquidoPrevisto(p);
    const vencida = vencimento < hoje;
    if (anoDe(vencimento) < ano) {
      linha().saldoAnterior += valor;
      resumo.saldoAnterior += valor;
      if (vencida) linha().emAtraso = true;
      return;
    }
    if (!venceNoAno) return;
    const celula = linha().meses[mesDe(vencimento)];
    celula.emAberto += valor;
    linha().totalAberto += valor;
    if (vencida) {
      celula.vencido += valor;
      celula.diasVencido = Math.max(celula.diasVencido, diasEntre(vencimento, hoje));
      linha().emAtraso = true;
      resumo.vencido += valor;
      resumo.qtdVencidas += 1;
    } else {
      resumo.aVencer += valor;
    }
  });

  const alvo = normalizar((opcoes.termo || '').trim());
  const somar = (lista: LinhaFluxo[], nome: string) => {
    const total = linhaVazia('', nome);
    lista.forEach(l => {
      l.meses.forEach((c, i) => {
        total.meses[i].recebido += c.recebido;
        total.meses[i].emAberto += c.emAberto;
        total.meses[i].vencido += c.vencido;
      });
      total.totalRecebido += l.totalRecebido;
      total.totalAberto += l.totalAberto;
      total.saldoAnterior += l.saldoAnterior;
      total.emAtraso = total.emAtraso || l.emAtraso;
    });
    return total;
  };

  const blocos = (['planejamento', 'extra'] as GrupoFluxo[]).map(grupo => {
    const doGrupo = Array.from(linhas.entries())
      .filter(([chave]) => chave.startsWith(`${grupo}:`))
      .map(([, l]) => l)
      .filter(l => !alvo || normalizar(l.nome).includes(alvo))
      .filter(l => !opcoes.soAtraso || l.emAtraso)
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

    const nomesSub = Array.from(new Set(doGrupo.map(l => l.subgrupo).filter(Boolean)))
      .sort((a, b) => a === SEM_TIPO_EXTRA ? 1 : b === SEM_TIPO_EXTRA ? -1 : a.localeCompare(b, 'pt-BR'));
    const subgrupos = nomesSub.map(nome => {
      const doSub = doGrupo.filter(l => l.subgrupo === nome);
      return { nome, linhas: doSub, total: somar(doSub, nome) };
    });
    return { grupo, linhas: doGrupo, subgrupos, total: somar(doGrupo, grupo === 'planejamento' ? 'Planejamento' : 'Extras') };
  });

  return { blocos, resumo };
};

export const diasEntreDatas = diasEntre;
