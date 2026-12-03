-- La aplicación solo asegura las particiones siguientes, sin elegir desde cuándo ni cuántas (T1-94; técnico
-- 9.1.4; contrato 7.2.9.1 y 24.3.3; ADR 0002 y 0011; pendiente de la revisión de la PR #64):
--   1. asegurar_particiones_siguientes(), sin parámetros, SECURITY DEFINER de crm_auditoria con search_path fijo:
--      crea, si faltan, las particiones del mes actual de la base (UTC) y de los 12 siguientes, como 0001.
--   2. crm_app la ejecuta y pierde EXECUTE sobre crear_particiones(date, integer), que sigue siendo del dueño
--      (migraciones y tests). Con crear_particiones al alcance, llamadas repetidas con fechas lejanas acumulaban
--      particiones vacías que la aplicación no puede borrar y que encarecen la planificación sobre registro.

-- 1. La hora la pone la base (now(), no la del llamador). 13 meses es lo que deja creado 0001-registro.sql.
create function auditoria.asegurar_particiones_siguientes() returns text[]
language sql
volatile
security definer
set search_path = pg_catalog, auditoria, pg_temp
as $$
  select auditoria.crear_particiones((now() at time zone 'UTC')::date, 13);
$$;
alter function auditoria.asegurar_particiones_siguientes() owner to crm_auditoria;

-- 2. Grants explícitos (ADR 0011): otorgar_ejecucion_a_app también le quita EXECUTE a PUBLIC.
select plataforma.otorgar_ejecucion_a_app('auditoria.asegurar_particiones_siguientes()');
revoke execute on function auditoria.crear_particiones(date, integer) from crm_app;
