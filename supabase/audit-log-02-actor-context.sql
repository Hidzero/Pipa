-- Auditoria - Parte 2
-- Execute no SQL Editor depois de supabase/audit-log.sql.
-- Melhora a identificacao de quem alterou registros, inclusive quando a acao vem de Edge Function/service role.

create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  old_json jsonb;
  new_json jsonb;
  merged_json jsonb;
  changed text[];
  row_empresa_id uuid;
  row_record_id uuid;
  actor uuid;
begin
  if tg_op = 'INSERT' then
    old_json := null;
    new_json := to_jsonb(new);
    changed := array(
      select key
      from jsonb_object_keys(new_json - 'created_at' - 'updated_at') as fields(key)
      order by key
    );
  elsif tg_op = 'UPDATE' then
    old_json := to_jsonb(old);
    new_json := to_jsonb(new);
    merged_json := (old_json || new_json) - 'updated_at';

    changed := array(
      select key
      from jsonb_object_keys(merged_json) as fields(key)
      where (old_json -> key) is distinct from (new_json -> key)
      order by key
    );

    if coalesce(array_length(changed, 1), 0) = 0 then
      return new;
    end if;
  else
    return null;
  end if;

  row_empresa_id := coalesce(
    nullif(new_json ->> 'empresa_id', '')::uuid,
    nullif(old_json ->> 'empresa_id', '')::uuid
  );

  row_record_id := coalesce(
    nullif(new_json ->> 'id', '')::uuid,
    nullif(old_json ->> 'id', '')::uuid
  );

  actor := coalesce(
    auth.uid(),
    nullif(new_json ->> 'updated_by', '')::uuid,
    nullif(new_json ->> 'created_by', '')::uuid,
    nullif(new_json ->> 'criado_por', '')::uuid,
    nullif(new_json ->> 'cancelado_por', '')::uuid,
    nullif(old_json ->> 'updated_by', '')::uuid,
    nullif(old_json ->> 'created_by', '')::uuid,
    nullif(old_json ->> 'criado_por', '')::uuid,
    nullif(old_json ->> 'cancelado_por', '')::uuid
  );

  insert into public.audit_logs (
    empresa_id,
    actor_id,
    table_name,
    record_id,
    action,
    changed_fields,
    old_data,
    new_data
  )
  values (
    row_empresa_id,
    actor,
    tg_table_name,
    row_record_id,
    lower(tg_op),
    coalesce(changed, '{}'),
    old_json,
    new_json
  );

  return new;
end;
$$;

drop trigger if exists audit_log_trigger on public.status_historico;
create trigger audit_log_trigger
after insert or update on public.status_historico
for each row execute function public.audit_row_change();
