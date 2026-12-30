-- Avisos para quien opera el sistema (ADR 0024 y sus enmiendas; Ley 25.326, art. 9; T1-570). El primero que los usa es el
-- worker, cuando no puede borrar un resto de una exportación, que puede tener los datos reservados de toda la concesión.
do $$
begin
  if not exists (select from pg_roles where rolname = 'crm_worker') then
    raise exception 'Falta el rol crm_worker (ADR 0018): lo crea quien administra la base antes de migrar';
  end if;
end $$;

create table avisos (
  id text primary key,
  -- La lista cerrada de tipos está en el código (src/avisos.ts): sumar uno no lleva una migración.
  tipo text not null check (tipo ~ '^[a-z][a-z0-9-]{0,79}$'),
  -- Id propio de cada disco, no el nombre de la máquina, que se puede repetir por error (ADR 0024, enmienda 2).
  disco text not null check (disco ~ '^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$'),
  maquina text not null check (length(maquina) between 1 and 255),
  -- El tope es el de una entrada del índice de abajo.
  ruta text not null check (octet_length(ruta) between 1 and 2000),
  -- Un código del sistema, nunca el mensaje del error, que puede citar un dato de una persona (Ley 25.326, art. 4).
  codigo text not null check (codigo ~ '^[A-Z0-9][A-Z0-9_]{1,39}$'),
  desde timestamptz not null,
  ultima_revision timestamptz not null check (ultima_revision >= desde),
  resuelto_en timestamptz check (resuelto_en >= desde),
  -- `ya-no-esta` lo pone el sistema; los otros, una persona, por una máquina dada de baja (ADR 0024, punto 6).
  resolucion text check (resolucion in ('ya-no-esta', 'carpeta-borrada-a-mano', 'volumen-destruido')),
  cerrado_por text check (cerrado_por <> ''),
  check ((resuelto_en is null) = (resolucion is null)),
  check ((cerrado_por is not null) = coalesce(resolucion <> 'ya-no-esta', false))
);

-- ADR 0024, punto 3 y enmienda 2: uno abierto por problema, y el problema es de un disco.
create unique index avisos_abierto_por_problema on avisos (tipo, disco, ruta) where resuelto_en is null;

-- ADR 0024, punto 8: la máquina y la ruta no salen en la entrega final (técnico 9.2.6), ni con los datos reservados. No
-- son una clave, pero esa es la única marca que las deja afuera en los dos casos, como el secreto de los webhooks
-- (plataforma/db/src/exportacion.ts): `reservado` las sacaría en la entrega con los reservados.
comment on column avisos.maquina is 'credencial: dónde puede haber datos personales en claro; no se exporta nunca (ADR 0024)';
comment on column avisos.ruta is 'credencial: dónde puede haber datos personales en claro; no se exporta nunca (ADR 0024)';

-- Lo que un permiso por columna no puede decir: crm_app cierra solo a nombre de una persona y crm_worker solo sin ella
-- (ADR 0024, punto 9; crm_worker hereda de crm_app el permiso de escribir `cerrado_por`, ADR 0018), y un aviso resuelto no
-- se reabre ni cambia de quién lo cerró.
create function controlar_cierre_de_aviso() returns trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
begin
  if old.resuelto_en is not null then
    raise exception 'operacion.avisos: el aviso % ya está resuelto y no cambia', old.id
      using errcode = 'integrity_constraint_violation';
  end if;
  if new.resuelto_en is not null
     and ((current_user = 'crm_app' and new.cerrado_por is null)
          or (current_user = 'crm_worker' and new.cerrado_por is not null)) then
    raise exception 'operacion.avisos: % no puede cerrar así el aviso %', current_user, old.id
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
revoke all on function controlar_cierre_de_aviso() from public;

create trigger cierre_controlado before update on avisos
  for each row execute function controlar_cierre_de_aviso();

-- Permisos (ADR 0011 y 0018; ADR 0024, punto 9). crm_app lee y escribe solo el cierre a mano. crm_worker hereda eso y
-- además abre y actualiza la última revisión. Nadie borra. `otorgar_a_app` da también USAGE sobre el esquema.
select plataforma.otorgar_a_app('avisos', array['select']);
grant update (resuelto_en, resolucion, cerrado_por) on avisos to crm_app;
grant insert (id, tipo, disco, maquina, ruta, codigo, desde, ultima_revision) on avisos to crm_worker;
grant update (ultima_revision) on avisos to crm_worker;
