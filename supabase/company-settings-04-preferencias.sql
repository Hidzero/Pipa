-- Configuracoes da empresa - Parte 4
-- Execute no SQL Editor depois de company-settings-01-empresa.sql, company-settings-02-storage.sql e company-settings-03-politicas-mensagens.sql.

alter table public.empresas
add column if not exists formas_pagamento_ativas public.forma_pagamento[] not null default array[
  'dinheiro',
  'pix',
  'cartao_credito',
  'cartao_debito',
  'boleto',
  'transferencia',
  'outro'
]::public.forma_pagamento[],
add column if not exists preferencias jsonb not null default '{
  "exigir_foto_entrega": false,
  "exigir_assinatura_entrega": false,
  "permitir_entrega_parcial": true,
  "alerta_atraso_minutos": 15,
  "intervalo_agendamento_minutos": 60,
  "baixar_recibo_automaticamente": true
}'::jsonb;

update public.empresas
set
  formas_pagamento_ativas = coalesce(
    nullif(formas_pagamento_ativas, array[]::public.forma_pagamento[]),
    array[
      'dinheiro',
      'pix',
      'cartao_credito',
      'cartao_debito',
      'boleto',
      'transferencia',
      'outro'
    ]::public.forma_pagamento[]
  ),
  preferencias = '{
    "exigir_foto_entrega": false,
    "exigir_assinatura_entrega": false,
    "permitir_entrega_parcial": true,
    "alerta_atraso_minutos": 15,
    "intervalo_agendamento_minutos": 60,
    "baixar_recibo_automaticamente": true
  }'::jsonb || coalesce(preferencias, '{}'::jsonb)
where formas_pagamento_ativas is null
   or formas_pagamento_ativas = array[]::public.forma_pagamento[]
   or preferencias is null;

insert into public.mensagens_modelo (empresa_id, tipo, titulo, texto)
select e.id, 'contato', 'Contato inicial', 'Ola, {cliente}. Tudo bem? Aqui e da {empresa}.'
from public.empresas e
on conflict (empresa_id, tipo) do nothing;
