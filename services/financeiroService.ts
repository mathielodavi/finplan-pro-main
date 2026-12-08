import { supabase } from './supabaseClient';
import { toLocalDateString } from '../utils/formatadores';
import { buscarTodos } from './paginacao';
import { ehAdvisor } from '../utils/padroesPlanejamento';

export interface Parcela {
  id: string;
  contrato_id: string;
  cliente_id: string;
  valor_previsto: number;
  valor_pago?: number;
  data_vencimento: string;
  data_pagamento?: string;
  status: 'pendente' | 'pago' | 'atrasado' | 'cancelado' | 'pausado';
  /** Seguradora/plano de origem da comissão (ex.: Azos, MAG) — hoje só preenchido para
   * recebíveis da frente "extra" conciliados via import JSON. */
  seguradora?: string | null;
  clientes?: { nome: string };
  contratos?: {
    descricao: string;
    tipo: string;
    repasse_percentual: number;
    prazo_recebimento_dias: number;
    padrao_id?: string | null;
    /** Tipo do padrão do contrato extra (ex.: Seguros), preenchido só pelo fluxo anual. */
    tipo_extra?: string | null;
  };
}

export const financeiroService = {
  /**
   * Parcelas do fluxo anual da Conciliação: vencimento no ano, pendentes de anos anteriores (saldo
   * do período anterior) e pagas no ano com vencimento fora dele (visão Caixa).
   */
  async listarFluxoAno(ano: number): Promise<Parcela[]> {
    const inicio = `${ano}-01-01`;
    const fim = `${ano}-12-31`;
    const fimPagamento = `${ano + 1}-01-01`;
    // padrao_id não tem FK: o tipo do extra (Seguros, Consultoria...) é resolvido em memória.
    const [parcelas, { data: padroes, error }] = await Promise.all([
      this.lerFluxoAno(inicio, fim, fimPagamento),
      supabase.from('padroes_contrato_extra').select('id, tipo'),
    ]);
    if (error) throw error;
    const tipoPorPadrao = new Map((padroes || []).map((p: any) => [p.id, p.tipo as string]));
    return parcelas.map(p => p.contratos
      ? { ...p, contratos: { ...p.contratos, tipo_extra: tipoPorPadrao.get(p.contratos.padrao_id || '') || null } }
      : p);
  },

  async lerFluxoAno(inicio: string, fim: string, fimPagamento: string): Promise<Parcela[]> {
    return buscarTodos<Parcela>(() => supabase
      .from('financeiro_parcelas')
      .select('*, clientes (nome), contratos (descricao, tipo, padrao_id, repasse_percentual, prazo_recebimento_dias)')
      .not('status', 'in', '("cancelado","pausado")')
      .or([
        `and(data_vencimento.gte.${inicio},data_vencimento.lte.${fim})`,
        `and(status.in.(pendente,atrasado),data_vencimento.lt.${inicio})`,
        `and(status.eq.pago,data_pagamento.gte.${inicio},data_pagamento.lt.${fimPagamento})`,
      ].join(','))
      .order('data_vencimento', { ascending: true })
      .order('id'));
  },

  async obterParcelasPorContrato(contratoId: string) {
    const { data, error } = await supabase
      .from('financeiro_parcelas')
      .select('*')
      .eq('contrato_id', contratoId)
      .order('data_vencimento', { ascending: true });

    if (error) throw error;
    return data as Parcela[];
  },

  async registrarPagamento(id: string, valor: number, data: string, seguradora?: string) {
    const payload: any = {
      valor_pago: valor,
      data_pagamento: data,
      status: 'pago'
    };
    // Só entra no payload quando informado — omitir preserva o valor já gravado (se houver)
    // em vez de apagá-lo com null a cada nova baixa que não traz seguradora.
    if (seguradora) payload.seguradora = seguradora;

    const { data: parcela, error } = await supabase
      .from('financeiro_parcelas')
      .update(payload)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    const contratoId = parcela.contrato_id;

    // Verifica se o contrato é ilimitado e precisa de extensão de parcelas
    await this.verificarExtensaoContratoIlimitado(contratoId);

    const { count } = await supabase
      .from('financeiro_parcelas')
      .select('*', { count: 'exact', head: true })
      .eq('contrato_id', contratoId)
      .in('status', ['pendente', 'atrasado']);

    if (count === 0) {
      const { data: con } = await supabase.from('contratos').select('padrao_id, tipo').eq('id', contratoId).single();
      if (con?.tipo === 'extra' && con?.padrao_id) {
        const { data: pad } = await supabase.from('padroes_contrato_extra_fases').select('id').eq('padrao_contrato_extra_id', con.padrao_id).is('mes_fim', null).maybeSingle();
        if (!pad) {
          // Apenas contratos extras com escopo fechado sem renovação automática devem ser concluídos aqui
          await supabase.from('contratos').update({ status: 'concluido' }).eq('id', contratoId);
        }
      }
    }

    return parcela;
  },

  // Cancela um recebível avulso (uma única parcela). Reversível: a parcela pode
  // voltar a 'pendente' futuramente (ver cancelarParcelasFuturas). Não mexe no contrato.
  async cancelarParcela(id: string) {
    const { error } = await supabase
      .from('financeiro_parcelas')
      .update({ status: 'cancelado' })
      .eq('id', id);

    if (error) throw error;
  },

  async verificarExtensaoContratoIlimitado(contratoId: string) {
    const { data: contrato } = await supabase
      .from('contratos')
      .select('id, cliente_id, padrao_id, status, tipo')
      .eq('id', contratoId)
      .single();

    if (!contrato || contrato.status !== 'ativo' || !contrato.padrao_id) return;
    if (contrato.tipo === 'planejamento') {
      // Advisor: renovação mensal, mantém 24 meses de recebíveis à frente.
      if (ehAdvisor(contrato)) {
        const { sincronizarAdvisor } = await import('./contratoService');
        await sincronizarAdvisor(contrato.cliente_id, { apenasAcrescentar: true });
      }
      return;
    }
    if (contrato.tipo !== 'extra') return;

    // Busca se o padrão é recorrente. Se for temporário, não estendemos parcelas.
    const { data: padrao } = await supabase
      .from('padroes_contrato_extra')
      .select('recorrente')
      .eq('id', contrato.padrao_id)
      .single();

    if (!padrao || !padrao.recorrente) return;

    // Busca se existe fase nula (ilimitada)
    const { data: faseIlimitada } = await supabase
      .from('padroes_contrato_extra_fases')
      .select('id')
      .eq('padrao_contrato_extra_id', contrato.padrao_id)
      .is('mes_fim', null)
      .maybeSingle();

    if (!faseIlimitada) return;

    // Busca todas as parcelas atuais do contrato (exceto as canceladas)
    const { data: todasParcelas } = await supabase
      .from('financeiro_parcelas')
      .select('status, data_vencimento, valor_previsto')
      .eq('contrato_id', contratoId)
      .neq('status', 'cancelado')
      .order('data_vencimento', { ascending: false });

    if (!todasParcelas || todasParcelas.length === 0) return;

    const pagas = todasParcelas.filter(p => p.status === 'pago').length;
    const pendentes = todasParcelas.filter(p => p.status === 'pendente' || p.status === 'atrasado').length;

    // GATILHO: Se o consultor pagou ao menos 12 parcelas e restam 12 ou menos para o fim do lote atual
    if (pagas >= 12 && pendentes <= 12) {
      const ultimaParcela = todasParcelas[0];
      const novas = [];
      const [year, month, day] = ultimaParcela.data_vencimento.split('-').map(Number);

      for (let i = 1; i <= 12; i++) {
        const dataVenc = new Date(year, month - 1, day, 12, 0, 0);
        dataVenc.setMonth(dataVenc.getMonth() + i);

        novas.push({
          contrato_id: contratoId,
          cliente_id: contrato.cliente_id,
          valor_previsto: ultimaParcela.valor_previsto,
          data_vencimento: toLocalDateString(dataVenc),
          status: 'pendente'
        });
      }

      await supabase.from('financeiro_parcelas').insert(novas);
    }
  },

  async cancelarParcelasFuturas(contratoId: string, dataCancelamento: string, prazoRecebimento: number, dataInadimplencia?: string | null) {
    const { data: parcelasNoBanco } = await supabase
      .from('financeiro_parcelas')
      .select('id, data_vencimento, status')
      .eq('contrato_id', contratoId);

    if (parcelasNoBanco && parcelasNoBanco.length > 0) {
      const parcelasInvalidas = parcelasNoBanco.filter(p => {
        const ano = p.data_vencimento.split('-')[0];
        return ano.length < 4 || parseInt(ano) < 1000;
      });

      if (parcelasInvalidas.length > 0) {
        throw new Error(`Não é possível cancelar: Detectamos parcelas com datas inválidas.`);
      }
    }

    // Data de corte: parcelas vencendo APÓS ela são canceladas; até ela são preservadas.
    // Regra normal: data do cancelamento + carência (prazo de recebimento).
    // Exceção: se houver inadimplência ANTERIOR ao cancelamento, o corte passa a ser a
    // própria data de inadimplência, SEM aplicar a carência.
    let dataLimiteStr: string;
    if (dataInadimplencia && dataInadimplencia < dataCancelamento) {
      dataLimiteStr = dataInadimplencia;
    } else {
      const [year, month, day] = dataCancelamento.split('-').map(Number);
      const dLimiteValida = new Date(year, month - 1, day, 12, 0, 0);
      dLimiteValida.setDate(dLimiteValida.getDate() + (prazoRecebimento || 0));
      dataLimiteStr = dLimiteValida.toISOString().split('T')[0];
    }

    const { error: errorCancel } = await supabase
      .from('financeiro_parcelas')
      .update({ status: 'cancelado' })
      .eq('contrato_id', contratoId)
      .gt('data_vencimento', dataLimiteStr)
      .neq('status', 'pago');

    if (errorCancel) throw errorCancel;

    await supabase
      .from('financeiro_parcelas')
      .update({ status: 'pendente' })
      .eq('contrato_id', contratoId)
      .lte('data_vencimento', dataLimiteStr)
      .eq('status', 'cancelado');
  },

  async sincronizarContratosPorPadrao(padraoId: string, novosDados: any) {
    const { data: contratos } = await supabase
      .from('contratos')
      .select('id')
      .eq('padrao_id', padraoId)
      .neq('status', 'cancelado')
      .neq('status', 'concluido');

    if (!contratos) return;

    for (const contrato of contratos) {
      const prazoD = novosDados.prazo_recebimento_dias || novosDados.prazo_recebimento_parcelado_dias;

      await supabase
        .from('contratos')
        .update({
          repasse_percentual: novosDados.percentual_repasse,
          prazo_recebimento_dias: prazoD,
          prazo_meses: novosDados.prazo_meses,
          valor: novosDados.valor_fixo ? novosDados.valor * (novosDados.prazo_meses || 1) : undefined
        })
        .eq('id', contrato.id);
    }
  }
};
