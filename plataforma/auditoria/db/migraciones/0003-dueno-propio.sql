-- La aplicación no puede tocar la auditoría (técnico 9.1.4 y 9.2.5; contrato 7.2.9.1; ARO art. 6: «registrada en
-- forma inviolable»). Tercera parte del ADR 0011 (T0-42):
--   1. las auxiliares de la huella fijan su search_path (encadenar() pasa a SECURITY DEFINER y las llama);
--   2. tomar_cabeza() SECURITY DEFINER bloquea y devuelve la cabeza: `select … for update` exige UPDATE, que la
--      aplicación ya no tiene;
--   3. encadenar() y crear_particiones() son SECURITY DEFINER (las particiones nuevas nacen de crm_auditoria);
--   4. proteger_cabeza() deja mover la cabeza solo a crm_auditoria (desde encadenar());
--   5. crm_auditoria (NOLOGIN) pasa a ser dueño del esquema, las tablas, las particiones y las funciones;
--   6. crm_app recibe solo grants explícitos: USAGE en el esquema, INSERT y SELECT en registro, EXECUTE en
--      tomar_cabeza() y crear_particiones(); nada en cabeza y ningún privilegio por defecto.
-- Los roles no se crean acá (ADR 0011: las migraciones los suponen). Corre como crm_migrador, miembro de
-- crm_auditoria, o como un superusuario.

-- 1. Con `set search_path`, quien las llame directo con otro search_path (un esquema propio delante de
-- pg_catalog) no les cambia sha256(), encode() ni ninguna otra función por una falsa.
alter function auditoria.vuelve_al_double(numeric, integer, float8) set search_path = pg_catalog, pg_temp;
alter function auditoria.numero_js(float8) set search_path = pg_catalog, pg_temp;
alter function auditoria.clave_utf16(text) set search_path = pg_catalog, pg_temp;
alter function auditoria.json_canonico(jsonb) set search_path = pg_catalog, pg_temp;
alter function auditoria.huella_de(bigint, timestamptz, text, text, text, jsonb, jsonb, text)
  set search_path = pg_catalog, pg_temp;

-- 2. Bloquea la cabeza hasta el fin de la transacción del que audita y la devuelve: dos que auditan a la vez se
-- serializan sin bifurcar la cadena, como antes con el `select … for update` de auditar().
create function auditoria.tomar_cabeza()
returns table (secuencia bigint, huella text, registrado_en timestamptz)
language sql
security definer
set search_path = pg_catalog, auditoria, pg_temp
as $$
  select c.secuencia, c.huella, c.registrado_en from auditoria.cabeza c for update;
$$;

-- 3. encadenar() mueve la cabeza como crm_auditoria: la aplicación inserta en registro sin ningún privilegio sobre
-- cabeza. Es función de trigger: quien inserta no necesita EXECUTE.
alter function auditoria.encadenar() security definer;
alter function auditoria.encadenar() set search_path = pg_catalog, auditoria, pg_temp;

-- Las particiones las crea crm_auditoria, así nacen con su dueño aunque las pida la aplicación (el trabajo del
-- worker corre como crm_app). Al quedar al alcance de la aplicación con los permisos del dueño, `meses` se acota
-- y `desde` tiene que ser finita y desde el año 1:
-- cada partición toma un AccessExclusiveLock sobre registro y miles agotarían la tabla de bloqueos del servidor
-- (revisión de la PR #64). El tope va fuera del bloque de excepción, que solo cubre la creación de cada mes.
create or replace function auditoria.crear_particiones(desde date, meses integer) returns text[]
language plpgsql as $$
declare
  inicio date;
  nombre text;
  fallidas text[] := '{}';
begin
  if meses is null or meses not between 1 and 24 then
    raise exception 'auditoria.crear_particiones: meses tiene que estar entre 1 y 24'
      using errcode = 'invalid_parameter_value';
  end if;
  -- to_char(…, 'YYYY_MM') no distingue los años antes de Cristo: una fecha BC ocuparía el nombre del mes real.
  if desde is null or not isfinite(desde) or desde < '0001-01-01'::date then
    raise exception 'auditoria.crear_particiones: desde tiene que ser una fecha finita desde el año 1'
      using errcode = 'invalid_parameter_value';
  end if;
  perform pg_advisory_xact_lock(hashtext('auditoria.crear_particiones'));
  for i in 0 .. meses - 1 loop
    inicio := (date_trunc('month', desde) + make_interval(months => i))::date;
    nombre := format('registro_%s', to_char(inicio, 'YYYY_MM'));
    if to_regclass(format('auditoria.%I', nombre)) is null then
      begin
        execute format(
          'create table auditoria.%I partition of auditoria.registro for values from (%L) to (%L)',
          nombre, inicio::text || ' 00:00:00+00', (inicio + interval '1 month')::date::text || ' 00:00:00+00');
        execute format(
          'create trigger rechazar_truncate before truncate on auditoria.%I '
          'for each statement execute function auditoria.rechazar_cambios()', nombre);
      exception when others then
        fallidas := fallidas || nombre;
        raise warning 'auditoria.crear_particiones: no se pudo crear auditoria.%: % (%)', nombre, sqlerrm, sqlstate
          using hint = 'Si ya hay filas de ese mes en auditoria.registro_fuera_de_rango, el mes queda en la '
                       'partición por defecto; la cadena no se pierde ni se altera.';
      end;
    end if;
  end loop;
  return fallidas;
end;
$$;
alter function auditoria.crear_particiones(date, integer) security definer;
alter function auditoria.crear_particiones(date, integer) set search_path = pg_catalog, auditoria, pg_temp;

-- 4. La garantía real que anticipaba T0-36: la cabeza solo la mueve crm_auditoria, y solo desde encadenar() (el
-- UPDATE anidado con la marca de esta transacción y esta cabeza). Un rol con UPDATE sobre cabeza que fije la
-- marca a mano sigue rechazado. No es SECURITY DEFINER: tiene que ver el current_user de quien hace el UPDATE.
create or replace function auditoria.proteger_cabeza() returns trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
begin
  if tg_op = 'UPDATE'
     and current_user = 'crm_auditoria'
     and pg_trigger_depth() > 1
     and current_setting('auditoria.marca_de_encadenar', true)
         = format('%s/%s/%s', pg_current_xact_id(), new.secuencia, new.huella) then
    return new;
  end if;
  raise exception 'auditoria.cabeza solo avanza al insertar en auditoria.registro: % rechazado', tg_op
    using errcode = 'insufficient_privilege';
end;
$$;

-- 5. Dueño propio. Las particiones y los índices no heredan el dueño de la tabla madre: se recorren todas las
-- relaciones del esquema (los índices siguen solos a su tabla) y todas las funciones.
alter schema auditoria owner to crm_auditoria;
do $$
declare
  objeto record;
begin
  for objeto in
    select c.oid::regclass as relacion from pg_class c
     where c.relnamespace = 'auditoria'::regnamespace and c.relkind in ('r', 'p')
  loop
    execute format('alter table %s owner to crm_auditoria', objeto.relacion);
  end loop;
  for objeto in
    select p.oid::regprocedure as funcion from pg_proc p where p.pronamespace = 'auditoria'::regnamespace
  loop
    execute format('alter function %s owner to crm_auditoria', objeto.funcion);
  end loop;
end $$;

-- 6. Grants explícitos, nunca por defecto (precisión del ADR 0011). PostgreSQL da EXECUTE a PUBLIC en toda
-- función nueva: se quita en todas las del esquema (auxiliares y de trigger incluidas; las de trigger no lo
-- necesitan) y crm_app recibe solo las dos que usa.
revoke execute on all functions in schema auditoria from public;
select plataforma.otorgar_a_app('auditoria.registro', array['insert', 'select']);
select plataforma.otorgar_ejecucion_a_app('auditoria.tomar_cabeza()');
select plataforma.otorgar_ejecucion_a_app('auditoria.crear_particiones(date, integer)');
revoke execute on function auditoria.encadenar() from public;
revoke all on table auditoria.cabeza from crm_app;
