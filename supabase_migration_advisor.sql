-- Contrato Advisor: renovação mensal até o cancelamento, conciliado pelo valor mínimo.
-- O percentual sobre o patrimônio sob gestão é só controle. O meio de pagamento define o
-- recebimento: M+2 (débito ou boleto) ou M+3 (cartão), no 11º dia útil do mês.

ALTER TABLE contratos ADD COLUMN IF NOT EXISTS valor_minimo numeric;
ALTER TABLE contratos ADD COLUMN IF NOT EXISTS percentual_patrimonio numeric;
ALTER TABLE contratos ADD COLUMN IF NOT EXISTS meio_pagamento text
  CHECK (meio_pagamento IN ('debito', 'boleto', 'cartao'));
