-- Validacoes e seguranca da etapa 10
-- Execute este arquivo no SQL Editor do Supabase depois dos SQLs de equipe, historico e offline.

alter table public.empresas enable row level security;
alter table public.perfis enable row level security;
alter table public.clientes enable row level security;
alter table public.locais_entrega enable row level security;
alter table public.caminhoes enable row level security;
alter table public.pedidos enable row level security;
alter table public.agenda_entregas enable row level security;
alter table public.entregas enable row level security;
alter table public.reservatorios_entrega enable row level security;
alter table public.pagamentos enable row level security;
alter table public.recibos enable row level security;
alter table public.combustiveis enable row level security;
alter table public.despesas enable row level security;
alter table public.mensagens_modelo enable row level security;
alter table public.arquivos enable row level security;
alter table public.status_historico enable row level security;
alter table public.sync_logs enable row level security;

do $$
begin
  if to_regclass('public.audit_logs') is not null then
    execute 'alter table public.audit_logs enable row level security';
  end if;

  if to_regclass('public.caminhao_motoristas') is not null then
    execute 'alter table public.caminhao_motoristas enable row level security';
  end if;

  if to_regclass('public.supervisor_funcionarios') is not null then
    execute 'alter table public.supervisor_funcionarios enable row level security';
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'clientes_cpf_cnpj_formato_check') then
    alter table public.clientes
    add constraint clientes_cpf_cnpj_formato_check
    check (
      cpf_cnpj is null
      or regexp_replace(cpf_cnpj, '\D', '', 'g') ~ '^(\d{11}|\d{14})$'
    ) not valid;
  end if;

  if not exists (select 1 from pg_constraint where conname = 'clientes_telefone_formato_check') then
    alter table public.clientes
    add constraint clientes_telefone_formato_check
    check (
      telefone is null
      or regexp_replace(telefone, '\D', '', 'g') ~ '^(55)?\d{10,11}$'
    ) not valid;
  end if;

  if not exists (select 1 from pg_constraint where conname = 'perfis_telefone_formato_check') then
    alter table public.perfis
    add constraint perfis_telefone_formato_check
    check (
      telefone is null
      or regexp_replace(telefone, '\D', '', 'g') ~ '^(55)?\d{10,11}$'
    ) not valid;
  end if;

  if not exists (select 1 from pg_constraint where conname = 'caminhoes_placa_formato_check') then
    alter table public.caminhoes
    add constraint caminhoes_placa_formato_check
    check (
      upper(regexp_replace(placa, '[^A-Za-z0-9]', '', 'g')) ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'
    ) not valid;
  end if;
end $$;

create or replace function public.validate_company_links()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  related_empresa_id uuid;
  related_cliente_id uuid;
begin
  if tg_table_name = 'locais_entrega' then
    select c.empresa_id into related_empresa_id
    from public.clientes c
    where c.id = new.cliente_id;

    if related_empresa_id is distinct from new.empresa_id then
      raise exception 'Local de entrega deve pertencer a mesma empresa do cliente.';
    end if;
  elsif tg_table_name = 'caminhoes' then
    if new.motorista_responsavel_id is not null then
      select p.empresa_id into related_empresa_id
      from public.perfis p
      where p.id = new.motorista_responsavel_id;

      if related_empresa_id is distinct from new.empresa_id then
        raise exception 'Motorista responsavel deve pertencer a mesma empresa do caminhao.';
      end if;
    end if;
  elsif tg_table_name = 'pedidos' then
    select c.empresa_id into related_empresa_id
    from public.clientes c
    where c.id = new.cliente_id;

    if related_empresa_id is distinct from new.empresa_id then
      raise exception 'Pedido deve pertencer a mesma empresa do cliente.';
    end if;

    select l.empresa_id, l.cliente_id into related_empresa_id, related_cliente_id
    from public.locais_entrega l
    where l.id = new.local_entrega_id;

    if related_empresa_id is distinct from new.empresa_id or related_cliente_id is distinct from new.cliente_id then
      raise exception 'Local de entrega deve pertencer ao cliente e a empresa do pedido.';
    end if;
  elsif tg_table_name = 'agenda_entregas' then
    select p.empresa_id into related_empresa_id
    from public.pedidos p
    where p.id = new.pedido_id;

    if related_empresa_id is distinct from new.empresa_id then
      raise exception 'Agendamento deve pertencer a mesma empresa do pedido.';
    end if;

    if new.motorista_id is not null then
      select p.empresa_id into related_empresa_id
      from public.perfis p
      where p.id = new.motorista_id;

      if related_empresa_id is distinct from new.empresa_id then
        raise exception 'Motorista deve pertencer a mesma empresa do agendamento.';
      end if;
    end if;

    if new.caminhao_id is not null then
      select c.empresa_id into related_empresa_id
      from public.caminhoes c
      where c.id = new.caminhao_id;

      if related_empresa_id is distinct from new.empresa_id then
        raise exception 'Caminhao deve pertencer a mesma empresa do agendamento.';
      end if;
    end if;
  elsif tg_table_name = 'entregas' then
    select p.empresa_id, p.cliente_id into related_empresa_id, related_cliente_id
    from public.pedidos p
    where p.id = new.pedido_id;

    if related_empresa_id is distinct from new.empresa_id or related_cliente_id is distinct from new.cliente_id then
      raise exception 'Entrega deve pertencer a mesma empresa e cliente do pedido.';
    end if;

    select l.empresa_id, l.cliente_id into related_empresa_id, related_cliente_id
    from public.locais_entrega l
    where l.id = new.local_entrega_id;

    if related_empresa_id is distinct from new.empresa_id or related_cliente_id is distinct from new.cliente_id then
      raise exception 'Local de entrega deve pertencer a mesma empresa e cliente da entrega.';
    end if;

    if new.agenda_id is not null then
      select a.empresa_id into related_empresa_id
      from public.agenda_entregas a
      where a.id = new.agenda_id;

      if related_empresa_id is distinct from new.empresa_id then
        raise exception 'Agenda deve pertencer a mesma empresa da entrega.';
      end if;
    end if;

    if new.motorista_id is not null then
      select p.empresa_id into related_empresa_id
      from public.perfis p
      where p.id = new.motorista_id;

      if related_empresa_id is distinct from new.empresa_id then
        raise exception 'Motorista deve pertencer a mesma empresa da entrega.';
      end if;
    end if;

    if new.caminhao_id is not null then
      select c.empresa_id into related_empresa_id
      from public.caminhoes c
      where c.id = new.caminhao_id;

      if related_empresa_id is distinct from new.empresa_id then
        raise exception 'Caminhao deve pertencer a mesma empresa da entrega.';
      end if;
    end if;
  elsif tg_table_name = 'reservatorios_entrega' then
    select e.empresa_id into related_empresa_id
    from public.entregas e
    where e.id = new.entrega_id;

    if related_empresa_id is distinct from new.empresa_id then
      raise exception 'Reservatorio deve pertencer a mesma empresa da entrega.';
    end if;
  elsif tg_table_name = 'pagamentos' then
    select c.empresa_id into related_empresa_id
    from public.clientes c
    where c.id = new.cliente_id;

    if related_empresa_id is distinct from new.empresa_id then
      raise exception 'Pagamento deve pertencer a mesma empresa do cliente.';
    end if;

    if new.pedido_id is not null then
      select p.empresa_id, p.cliente_id into related_empresa_id, related_cliente_id
      from public.pedidos p
      where p.id = new.pedido_id;

      if related_empresa_id is distinct from new.empresa_id or related_cliente_id is distinct from new.cliente_id then
        raise exception 'Pedido do pagamento deve pertencer a mesma empresa e cliente.';
      end if;
    end if;

    if new.entrega_id is not null then
      select e.empresa_id, e.cliente_id into related_empresa_id, related_cliente_id
      from public.entregas e
      where e.id = new.entrega_id;

      if related_empresa_id is distinct from new.empresa_id or related_cliente_id is distinct from new.cliente_id then
        raise exception 'Entrega do pagamento deve pertencer a mesma empresa e cliente.';
      end if;
    end if;
  elsif tg_table_name = 'recibos' then
    select e.empresa_id into related_empresa_id
    from public.entregas e
    where e.id = new.entrega_id;

    if related_empresa_id is distinct from new.empresa_id then
      raise exception 'Recibo deve pertencer a mesma empresa da entrega.';
    end if;

    if new.pagamento_id is not null then
      select p.empresa_id into related_empresa_id
      from public.pagamentos p
      where p.id = new.pagamento_id;

      if related_empresa_id is distinct from new.empresa_id then
        raise exception 'Pagamento do recibo deve pertencer a mesma empresa.';
      end if;
    end if;
  elsif tg_table_name = 'combustiveis' then
    select c.empresa_id into related_empresa_id
    from public.caminhoes c
    where c.id = new.caminhao_id;

    if related_empresa_id is distinct from new.empresa_id then
      raise exception 'Abastecimento deve pertencer a mesma empresa do caminhao.';
    end if;
  elsif tg_table_name = 'despesas' then
    if new.caminhao_id is not null then
      select c.empresa_id into related_empresa_id
      from public.caminhoes c
      where c.id = new.caminhao_id;

      if related_empresa_id is distinct from new.empresa_id then
        raise exception 'Despesa deve pertencer a mesma empresa do caminhao.';
      end if;
    end if;
  elsif tg_table_name = 'caminhao_motoristas' then
    select c.empresa_id into related_empresa_id
    from public.caminhoes c
    where c.id = new.caminhao_id;

    if related_empresa_id is distinct from new.empresa_id then
      raise exception 'Vinculo deve pertencer a mesma empresa do caminhao.';
    end if;

    select p.empresa_id into related_empresa_id
    from public.perfis p
    where p.id = new.motorista_id;

    if related_empresa_id is distinct from new.empresa_id then
      raise exception 'Motorista deve pertencer a mesma empresa do vinculo.';
    end if;
  elsif tg_table_name = 'supervisor_funcionarios' then
    select p.empresa_id into related_empresa_id
    from public.perfis p
    where p.id = new.supervisor_id;

    if related_empresa_id is distinct from new.empresa_id then
      raise exception 'Supervisor deve pertencer a mesma empresa do vinculo.';
    end if;

    select p.empresa_id into related_empresa_id
    from public.perfis p
    where p.id = new.funcionario_id;

    if related_empresa_id is distinct from new.empresa_id then
      raise exception 'Funcionario deve pertencer a mesma empresa do vinculo.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists validate_company_links on public.locais_entrega;
create trigger validate_company_links
before insert or update on public.locais_entrega
for each row execute function public.validate_company_links();

drop trigger if exists validate_company_links on public.caminhoes;
create trigger validate_company_links
before insert or update on public.caminhoes
for each row execute function public.validate_company_links();

drop trigger if exists validate_company_links on public.pedidos;
create trigger validate_company_links
before insert or update on public.pedidos
for each row execute function public.validate_company_links();

drop trigger if exists validate_company_links on public.agenda_entregas;
create trigger validate_company_links
before insert or update on public.agenda_entregas
for each row execute function public.validate_company_links();

drop trigger if exists validate_company_links on public.entregas;
create trigger validate_company_links
before insert or update on public.entregas
for each row execute function public.validate_company_links();

drop trigger if exists validate_company_links on public.reservatorios_entrega;
create trigger validate_company_links
before insert or update on public.reservatorios_entrega
for each row execute function public.validate_company_links();

drop trigger if exists validate_company_links on public.pagamentos;
create trigger validate_company_links
before insert or update on public.pagamentos
for each row execute function public.validate_company_links();

drop trigger if exists validate_company_links on public.recibos;
create trigger validate_company_links
before insert or update on public.recibos
for each row execute function public.validate_company_links();

drop trigger if exists validate_company_links on public.combustiveis;
create trigger validate_company_links
before insert or update on public.combustiveis
for each row execute function public.validate_company_links();

drop trigger if exists validate_company_links on public.despesas;
create trigger validate_company_links
before insert or update on public.despesas
for each row execute function public.validate_company_links();

do $$
begin
  if to_regclass('public.caminhao_motoristas') is not null then
    execute 'drop trigger if exists validate_company_links on public.caminhao_motoristas';
    execute 'create trigger validate_company_links before insert or update on public.caminhao_motoristas for each row execute function public.validate_company_links()';
  end if;

  if to_regclass('public.supervisor_funcionarios') is not null then
    execute 'drop trigger if exists validate_company_links on public.supervisor_funcionarios';
    execute 'create trigger validate_company_links before insert or update on public.supervisor_funcionarios for each row execute function public.validate_company_links()';
  end if;
end $$;
