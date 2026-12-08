/**
 * Padrões de contrato de planejamento, fixos no código. Os três primeiros mantêm os ids que tinham
 * na tabela `padroes_contrato_planejamento`, para os contratos já cadastrados continuarem ligados.
 */
export interface PadraoPlanejamento {
  id: string;
  nome: string;
  /** Nulo = renovação mensal automática, sem fim até o cancelamento (Advisor). */
  prazo_meses: number | null;
  valor_fixo: boolean;
  valor: number;
  prazo_recebimento_vista_dias: number;
  prazo_recebimento_parcelado_dias: number;
  percentual_repasse: number;
}

export const ID_PADRAO_ADVISOR = 'a0d715e4-0c1a-4f3e-9b6a-7d1f00000004';

export const PADROES_PLANEJAMENTO: PadraoPlanejamento[] = [
  {
    id: '8eece91c-86bb-423d-9b02-6e2b125d0422', nome: 'PLANO ANUAL', prazo_meses: 12, valor_fixo: false, valor: 0,
    prazo_recebimento_vista_dias: 30, prazo_recebimento_parcelado_dias: 65, percentual_repasse: 43.4,
  },
  {
    id: 'cbe964d0-3c7f-4d5f-b7cf-a15db89303b9', nome: 'PLANO SEMESTRAL', prazo_meses: 6, valor_fixo: false, valor: 0,
    prazo_recebimento_vista_dias: 30, prazo_recebimento_parcelado_dias: 65, percentual_repasse: 43.4,
  },
  {
    id: '0f9a1e85-0e46-4fc3-91fe-dfa23d7f52de', nome: 'PLANO CONTÍNUO', prazo_meses: 12, valor_fixo: false, valor: 178.8,
    prazo_recebimento_vista_dias: 30, prazo_recebimento_parcelado_dias: 65, percentual_repasse: 43.4,
  },
  {
    id: ID_PADRAO_ADVISOR, nome: 'ADVISOR', prazo_meses: null, valor_fixo: false, valor: 0,
    prazo_recebimento_vista_dias: 60, prazo_recebimento_parcelado_dias: 60, percentual_repasse: 40,
  },
];

export const ehAdvisor = (c: { padrao_id?: string | null } | null | undefined) => c?.padrao_id === ID_PADRAO_ADVISOR;
