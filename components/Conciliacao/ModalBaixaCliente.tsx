import React, { useMemo, useState } from 'react';
import { CheckSquare, Square } from 'lucide-react';
import Modal from '../Modal';
import Button from '../UI/Button';
import InputMoeda from '../UI/InputMoeda';
import { Parcela, financeiroService } from '../../services/financeiroService';
import { diasEntreDatas, liquidoPrevisto, parcelaVencida } from '../../utils/fluxoConciliacao';
import { formatarData, formatarMoeda } from '../../utils/formatadores';
import { toast } from '../../utils/toast';

interface Props {
  nome: string;
  /** Parcelas em aberto do cliente no grupo, já ordenadas por vencimento. */
  parcelas: Parcela[];
  hoje: string;
  onClose: () => void;
  onConcluido: () => void;
}

/** Baixa das parcelas em aberto de um cliente, aberta pelo botão ao lado do nome no fluxo. */
const ModalBaixaCliente: React.FC<Props> = ({ nome, parcelas, hoje, onClose, onConcluido }) => {
  const [selecionadas, setSelecionadas] = useState<string[]>(() => parcelas.filter(p => parcelaVencida(p, hoje)).map(p => p.id));
  const [valores, setValores] = useState<Record<string, number>>(() => Object.fromEntries(parcelas.map(p => [p.id, liquidoPrevisto(p)])));
  const [datas, setDatas] = useState<Record<string, string>>(() => Object.fromEntries(parcelas.map(p => [p.id, hoje])));
  const [processando, setProcessando] = useState(false);

  const total = useMemo(() => selecionadas.reduce((acc, id) => acc + (valores[id] || 0), 0), [selecionadas, valores]);
  const alternar = (id: string) => setSelecionadas(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  const todas = parcelas.length > 0 && selecionadas.length === parcelas.length;

  const baixar = async () => {
    if (selecionadas.length === 0) return;
    setProcessando(true);
    try {
      // Em sequência: cada baixa pode concluir ou estender o contrato da parcela.
      for (const id of selecionadas) {
        await financeiroService.registrarPagamento(id, valores[id] || 0, datas[id] || hoje);
      }
      toast.success(`${selecionadas.length} parcela(s) baixada(s).`);
      onConcluido();
    } catch (err: any) {
      toast.error(`Erro ao baixar: ${err?.message || 'tente novamente.'}`);
      setProcessando(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={() => !processando && onClose()}
      title={`Baixar recebimentos · ${nome}`}
      subtitle={`${parcelas.length} parcela(s) em aberto`}
      size="xl"
    >
      {parcelas.length === 0 ? (
        <p className="py-8 text-center text-[12px] font-medium text-faint">Nenhuma parcela em aberto.</p>
      ) : (
        <div className="space-y-4">
          <div className="border border-subtle rounded-lg overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-2 border-b border-subtle">
                  <th className="px-3 py-2 w-10">
                    <button type="button" onClick={() => setSelecionadas(todas ? [] : parcelas.map(p => p.id))} className={todas ? 'text-primary' : 'text-faint hover:text-primary'}>
                      {todas ? <CheckSquare size={15} /> : <Square size={15} />}
                    </button>
                  </th>
                  {['Acordo', 'Vencimento', 'Líquido previsto', 'Líquido recebido', 'Recebimento'].map((t, i) => (
                    <th key={t} className={`px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-faint whitespace-nowrap ${i === 2 ? 'text-right' : ''}`}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {parcelas.map(p => {
                  const marcada = selecionadas.includes(p.id);
                  const vencida = parcelaVencida(p, hoje);
                  return (
                    <tr key={p.id} className={marcada ? 'bg-primary/5' : ''}>
                      <td className="px-3 py-2">
                        <button type="button" onClick={() => alternar(p.id)} className={marcada ? 'text-primary' : 'text-faint hover:text-primary'}>
                          {marcada ? <CheckSquare size={15} /> : <Square size={15} />}
                        </button>
                      </td>
                      <td className="px-3 py-2 text-[12px] font-medium text-main max-w-[220px] truncate">{p.contratos?.descricao || '—'}</td>
                      <td className="px-3 py-2 text-[12px] whitespace-nowrap">
                        <span className="font-medium" style={{ color: vencida ? 'var(--danger)' : 'var(--text-muted)' }}>{formatarData(p.data_vencimento)}</span>
                        {vencida && <span className="block text-[10px] font-semibold" style={{ color: 'var(--danger)' }}>{diasEntreDatas(p.data_vencimento.slice(0, 10), hoje)} dias em atraso</span>}
                      </td>
                      <td className="px-3 py-2 text-[12px] font-semibold text-main text-right whitespace-nowrap">{formatarMoeda(liquidoPrevisto(p))}</td>
                      <td className="px-3 py-2 min-w-[130px]">
                        <InputMoeda value={valores[p.id] || 0} onChange={v => setValores(prev => ({ ...prev, [p.id]: v }))} className="text-right" />
                      </td>
                      <td className="px-3 py-2 min-w-[140px]">
                        <input
                          type="date"
                          value={datas[p.id] || ''}
                          onChange={e => setDatas(prev => ({ ...prev, [p.id]: e.target.value }))}
                          className="w-full px-2 h-9 bg-surface-2 border border-subtle rounded-[8px] font-bold text-[11px] text-main outline-none focus:border-primary"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between gap-3">
            <span className="text-[13px] text-muted">
              {selecionadas.length} selecionada(s) · <span className="font-bold text-primary">{formatarMoeda(total)}</span>
            </span>
            <Button onClick={baixar} isLoading={processando} disabled={selecionadas.length === 0}>Baixar selecionadas</Button>
          </div>
        </div>
      )}
    </Modal>
  );
};

export default ModalBaixaCliente;
