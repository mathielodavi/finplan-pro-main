/**
 * Regras do contrato Advisor: renovação mensal até o cancelamento, recebimento da competência M no
 * 11º dia útil de M+2 (débito ou boleto) ou M+3 (cartão), e nenhuma competência enquanto o cliente
 * tiver outro contrato de planejamento vigente.
 */

export type MeioPagamento = 'debito' | 'boleto' | 'cartao';

export const MEIOS_PAGAMENTO: { id: MeioPagamento; label: string }[] = [
  { id: 'debito', label: 'Débito' },
  { id: 'boleto', label: 'Boleto' },
  { id: 'cartao', label: 'Cartão' },
];

export const REPASSE_ADVISOR = 40;
export const DIA_UTIL_CORTE = 11;
export const HORIZONTE_MESES = 24;

export const mesesAteRecebimento = (meio?: string | null) => (meio === 'cartao' ? 3 : 2);

const iso = (ano: number, mes: number, dia: number) =>
  `${ano}-${String(mes + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher), como data UTC. */
const pascoa = (ano: number): Date => {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31) - 1, dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(ano, mes, dia));
};

const cacheFeriados = new Map<number, Set<string>>();

/** Feriados bancários nacionais do ano, em YYYY-MM-DD. */
export const feriadosBancarios = (ano: number): Set<string> => {
  if (cacheFeriados.has(ano)) return cacheFeriados.get(ano)!;
  const fixos: [number, number][] = [[0, 1], [3, 21], [4, 1], [8, 7], [9, 12], [10, 2], [10, 15], [10, 20], [11, 25]];
  const p = pascoa(ano);
  const relativo = (dias: number) => {
    const d = new Date(p.getTime() + dias * 86400000);
    return iso(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  };
  const datas = new Set<string>([
    ...fixos.map(([m, d]) => iso(ano, m, d)),
    relativo(-48), relativo(-47), // Carnaval (segunda e terça)
    relativo(-2), // Sexta-feira Santa
    relativo(60), // Corpus Christi
  ]);
  cacheFeriados.set(ano, datas);
  return datas;
};

/** N-ésimo dia útil do mês (mes de 0 a 11), descontando fins de semana e feriados bancários. */
export const diaUtil = (ano: number, mes: number, n: number): string => {
  const feriados = feriadosBancarios(ano);
  let contagem = 0;
  for (let dia = 1; dia <= 31; dia++) {
    const d = new Date(Date.UTC(ano, mes, dia));
    if (d.getUTCMonth() !== mes) break;
    const semana = d.getUTCDay();
    const data = iso(ano, mes, dia);
    if (semana === 0 || semana === 6 || feriados.has(data)) continue;
    contagem++;
    if (contagem === n) return data;
  }
  // Mês com menos de n dias úteis (não ocorre para n = 11): usa o último dia do mês.
  return iso(ano, mes, new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate());
};

/** Período em que outro contrato de planejamento estava vigente: [inicio, fim). */
export interface Cobertura { inicio: string; fim: string | null }

export interface CompetenciaAdvisor {
  /** YYYY-MM-01 */
  competencia: string;
  vencimento: string;
}

export interface EntradaAdvisor {
  dataInicio: string;
  /** Data do cancelamento: a competência desse mês ainda é devida; as seguintes não. */
  dataFim?: string | null;
  meio?: string | null;
  coberturas: Cobertura[];
  /** YYYY-MM-DD; o horizonte vai até HORIZONTE_MESES meses depois deste mês. */
  hoje: string;
}

// O mês em que o planejamento começa já é dele, mesmo que comece no meio do mês.
const coberta = (competencia: string, coberturas: Cobertura[]) =>
  coberturas.some(c => `${c.inicio.slice(0, 7)}-01` <= competencia && (!c.fim || competencia < c.fim));

export const competenciasAdvisor = (e: EntradaAdvisor): CompetenciaAdvisor[] => {
  const [anoIni, mesIni] = e.dataInicio.split('-').map(Number);
  const [anoHoje, mesHoje] = e.hoje.split('-').map(Number);
  const limite = (anoHoje * 12 + (mesHoje - 1)) + HORIZONTE_MESES;
  const fim = e.dataFim ? (() => { const [a, m] = e.dataFim!.split('-').map(Number); return a * 12 + (m - 1); })() : Infinity;
  const atraso = mesesAteRecebimento(e.meio);
  const lista: CompetenciaAdvisor[] = [];

  for (let idx = anoIni * 12 + (mesIni - 1); idx <= Math.min(limite, fim); idx++) {
    const ano = Math.floor(idx / 12), mes = idx % 12;
    const competencia = iso(ano, mes, 1);
    if (coberta(competencia, e.coberturas)) continue;
    const idxReceb = idx + atraso;
    lista.push({ competencia, vencimento: diaUtil(Math.floor(idxReceb / 12), idxReceb % 12, DIA_UTIL_CORTE) });
  }
  return lista;
};

/** Fim efetivo de um contrato de planejamento comum: data_fim, ou início + duração. */
export const fimDoPlanejamento = (c: { data_inicio: string; data_fim?: string | null; prazo_meses?: number | null }): string | null => {
  if (c.data_fim) return c.data_fim;
  if (!c.prazo_meses) return null;
  const [a, m, d] = c.data_inicio.split('-').map(Number);
  const idx = a * 12 + (m - 1) + c.prazo_meses;
  return iso(Math.floor(idx / 12), idx % 12, d);
};
