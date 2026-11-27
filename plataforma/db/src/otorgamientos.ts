// Cómo un módulo le da a la aplicación lo que necesita (ADR 0011). Las tablas son de crm_migrador (o de
// crm_auditoria); crm_app solo hace DML y solo sobre lo que cada migración le otorga explícitamente:
//
//   -- modulos/<m>/db/migraciones/NNNN-….sql (corre con search_path en el esquema del módulo)
//   create table sucesos (…);
//   select plataforma.otorgar_a_app('sucesos', array['select', 'insert', 'update']);
//   select plataforma.otorgar_a_app('numero_de_suceso', array['usage']);   -- una secuencia (serial)
//   select plataforma.otorgar_ejecucion_a_app('registrar(text, int)');      -- además la quita a PUBLIC
//   select plataforma.otorgar_por_defecto_a_app(array['select']);           -- tablas que el esquema cree después
//
// Las funciones aceptan solo DML: SELECT, INSERT, UPDATE y DELETE en tablas y vistas; USAGE y SELECT en secuencias;
// EXECUTE en funciones. TRUNCATE, TRIGGER y REFERENCES nunca se otorgan, ni UPDATE o DELETE en el esquema auditoria. Cada una otorga también USAGE sobre el
// esquema del objeto. El esquema `auditoria` no puede usar privilegios por defecto: solo grants explícitos
// (precisión del ADR 0011 al aceptarlo). Corren con los derechos de quien migra (no son SECURITY DEFINER), así que
// solo otorgan sobre objetos que el migrador posee; crm_app no puede ejecutarlas.
//
// El migrador las crea en `plataforma` la primera vez; cambiarlas exige versionarlas (hoy no se recrean).

/** Firma que se busca para saber si las funciones ya están creadas. */
export const FIRMA_DE_OTORGAMIENTOS = "plataforma.otorgar_por_defecto_a_app(text[])";

export const SQL_DE_OTORGAMIENTOS = `
create function plataforma.otorgar_a_app(objeto regclass, privilegios text[]) returns void
language plpgsql set search_path = pg_catalog as $$
declare
  tipo "char";
  esquema text;
  permitidos text[];
  pedidos text[];
begin
  select c.relkind, n.nspname into tipo, esquema
    from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.oid = objeto;
  if tipo = 'S' then
    permitidos := array['usage', 'select'];
  elsif tipo in ('r', 'p', 'v', 'm', 'f') and esquema = 'auditoria' then
    -- La aplicación nunca modifica ni borra la auditoría (REQ-PLA-003; ADR 0011): solo agrega y lee.
    permitidos := array['select', 'insert'];
  elsif tipo in ('r', 'p', 'v', 'm', 'f') then
    permitidos := array['select', 'insert', 'update', 'delete'];
  else
    raise exception 'plataforma.otorgar_a_app: % no es una tabla, vista ni secuencia', objeto;
  end if;
  select array_agg(distinct lower(trim(p))) into pedidos from unnest(privilegios) p;
  if pedidos is null then
    raise exception 'plataforma.otorgar_a_app: faltan los privilegios para %', objeto;
  end if;
  if not pedidos <@ permitidos then
    raise exception 'plataforma.otorgar_a_app: % no se otorga a crm_app sobre % (solo %)',
      (select string_agg(p, ', ') from unnest(pedidos) p where not p = any(permitidos)), objeto,
      array_to_string(permitidos, ', ');
  end if;
  execute format('grant usage on schema %I to crm_app', esquema);
  execute format('grant %s on %s %s to crm_app', array_to_string(pedidos, ', '),
    case when tipo = 'S' then 'sequence' else 'table' end, objeto);
end $$;

create function plataforma.otorgar_ejecucion_a_app(funcion regprocedure) returns void
language plpgsql set search_path = pg_catalog as $$
declare
  esquema text;
begin
  select n.nspname into esquema from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.oid = funcion;
  execute format('grant usage on schema %I to crm_app', esquema);
  execute format('revoke execute on function %s from public', funcion);
  execute format('grant execute on function %s to crm_app', funcion);
end $$;

-- Sin "set search_path": lee el esquema de la migración que la llama.
create function plataforma.otorgar_por_defecto_a_app(privilegios text[]) returns void
language plpgsql as $$
declare
  esquema text := current_schema();
  pedidos text[];
begin
  if esquema = 'auditoria' then
    raise exception 'plataforma.otorgar_por_defecto_a_app: el esquema auditoria solo usa grants explícitos (ADR 0011)';
  end if;
  select array_agg(distinct lower(trim(p))) into pedidos from unnest(privilegios) p;
  if pedidos is null or not pedidos <@ array['select', 'insert', 'update', 'delete'] then
    raise exception 'plataforma.otorgar_por_defecto_a_app: solo select, insert, update o delete (pidió %)',
      coalesce(array_to_string(pedidos, ', '), 'nada');
  end if;
  execute format('grant usage on schema %I to crm_app', esquema);
  execute format('alter default privileges in schema %I grant %s on tables to crm_app', esquema,
    array_to_string(pedidos, ', '));
end $$;

revoke execute on function plataforma.otorgar_a_app(regclass, text[]) from public;
revoke execute on function plataforma.otorgar_ejecucion_a_app(regprocedure) from public;
revoke execute on function plataforma.otorgar_por_defecto_a_app(text[]) from public;
`;

/** Lo que la aplicación puede leer del registro de migraciones, si su rol ya existe (las migraciones no crean roles). */
export const SQL_DE_LECTURA_DE_MIGRACIONES = `
do $$
begin
  if exists (select from pg_roles where rolname = 'crm_app') then
    grant usage on schema plataforma to crm_app;
    grant select on plataforma.migraciones to crm_app;
  end if;
end $$;`;
