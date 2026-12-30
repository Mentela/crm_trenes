-- A un sistema externo sale solo el evento que su módulo declaró externo (T1-550; contrato 7.6.5.1; técnico 9.2.1 inc. 4;
-- REQ-PLA-004). El despachador corre en otro proceso y no conoce los contratos de los módulos: `publicar` guarda acá lo que
-- dice la definición. Los eventos ya guardados quedan en `false`, no declarados: no salen. Con un valor por omisión
-- constante, PostgreSQL no reescribe ninguna fila.
alter table outbox add column externo boolean not null default false;

-- crm_app la escribe al publicar y no la lee; crm_worker la lee al despachar, al reencolar y antes de cada envío. Ninguno la
-- actualiza: el único UPDATE sobre el outbox sigue siendo el de `despachado_en`, de crm_worker (0003).
grant insert (externo) on outbox to crm_app;
grant select (externo) on outbox to crm_worker;

-- Lo guardado no se cambia, tampoco con la dueña de la tabla: declarar externo un evento vale para los que se publican
-- después.
create function rechazar_cambio_de_externo() returns trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
begin
  raise exception 'eventos.outbox.externo no se cambia en un evento ya guardado (%)', old.id
    using errcode = 'integrity_constraint_violation';
end;
$$;
revoke all on function rechazar_cambio_de_externo() from public;

create trigger externo_inalterable before update on outbox
  for each row when (old.externo is distinct from new.externo)
  execute function rechazar_cambio_de_externo();
