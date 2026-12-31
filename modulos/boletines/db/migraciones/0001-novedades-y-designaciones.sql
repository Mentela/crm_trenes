-- Boletines de novedades, alertas e incidentes (REQ-BOL-001; técnico 9.3.1 inc. 2; SO-001 IV.3.2.1; SO-PE-001 II-III) y
-- designaciones del reglamento operativo (ADR 0012, punto 2). T2-70.
--
-- Registra y distribuye novedades. No emite vías libres ni autoriza trenes: las tablas de los boletines de vía (RO art. 14,
-- 43 y 120) son de otra tarea (T2-72), con su propia serie.
--
-- Reglas que sostiene la base, también si el código se equivoca:
--   - El número lo pone ella: el siguiente de la línea, con la línea tomada hasta el fin de la transacción. Sin huecos ni
--     repetidos, porque un boletín no se borra y uno que se revierte libera su número.
--   - Un boletín emitido no cambia. Un suceso tiene un solo boletín de incidente, y un evento se aplica una sola vez.
--   - Nadie crea, cambia ni revoca una designación propia, y dos de la misma persona, función y línea no se superponen.

create function boletines.rechazar_borrado() returns trigger
language plpgsql as $$
begin
  raise exception 'boletines.% no admite %: los registros de boletines se conservan', tg_table_name, tg_op
    using errcode = 'insufficient_privilege',
          hint = 'Contrato 24.3.3: los registros se conservan toda la concesión';
end;
$$;

create function boletines.rechazar_cambio() returns trigger
language plpgsql as $$
begin
  raise exception 'boletines.% no admite %: un boletín emitido no se edita', tg_table_name, tg_op
    using errcode = 'insufficient_privilege',
          hint = 'Se emite otro boletín';
end;
$$;

create table boletines_de_novedades (
  id text primary key check (id ~ '^bno_[0-9a-f-]{36}$'),
  -- El orden de emisión entre líneas, para el listado. No sale en ninguna respuesta.
  orden bigint generated always as identity unique,
  -- La pone el trigger `numerar`.
  numero integer not null check (numero >= 1),
  -- La empresa del boletín: la concesionaria, o la del suceso en uno de incidente (contrato 7.2.10.2).
  empresa_id text not null check (empresa_id <> ''),
  -- Las mismas cotas que `sucesos.sucesos`: un suceso fuera de la concesión también tiene su boletín (REQ-BOL-001).
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km numeric(9, 3) not null check (km >= 0),
  tipo text not null check (tipo in ('novedad', 'alerta', 'incidente')),
  texto text not null check (texto ~ '\S' and length(texto) <= 4000),
  autor text not null check (autor ~ '^(usuario|sistema):\S'),
  emitido_en timestamptz not null,
  -- El vínculo con el suceso, y nada más de él (Ley 25.326, art. 4 inc. 1).
  suceso_id text unique,
  suceso_numero text,
  evento_id text unique,
  constraint numero_unico_por_linea unique (linea, numero),
  -- Lo que emite una persona es de la concesión (contrato 5.4.2).
  constraint de_la_concesion_si_no_es_incidente check (
    tipo = 'incidente' or (linea in ('belgrano', 'san-martin', 'urquiza') and km <= 99999)
  ),
  constraint incidente_de_un_suceso check (
    num_nonnulls(suceso_id, suceso_numero, evento_id) = case when tipo = 'incidente' then 3 else 0 end
  )
);

create index boletines_de_novedades_por_alcance on boletines_de_novedades (empresa_id, linea, ramal);

-- REQ-BOL-001: correlativo por línea. El candado va antes de leer el último número, en otra sentencia: así, en READ
-- COMMITTED, se lee lo que confirmó quien lo tenía. La aplicación toma el mismo candado, con un tope de espera.
create function boletines.numerar() returns trigger
language plpgsql as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('boletines.numeracion/' || new.linea, 0));
  select coalesce(max(b.numero), 0) + 1 into new.numero
    from boletines.boletines_de_novedades b where b.linea = new.linea;
  return new;
end;
$$;

create trigger numerar before insert on boletines_de_novedades
  for each row execute function boletines.numerar();
create trigger rechazar_cambio before update on boletines_de_novedades
  for each row execute function boletines.rechazar_cambio();
create trigger rechazar_borrado before delete on boletines_de_novedades
  for each row execute function boletines.rechazar_borrado();
create trigger rechazar_truncate before truncate on boletines_de_novedades
  for each statement execute function boletines.rechazar_borrado();

-- Con qué se compara a una persona en todo el módulo: su id sin mayúsculas. La misma regla que `esLaMismaPersona` en el
-- dominio; `pg_c_utf8` no depende de la configuración regional de la base.
create function boletines.clave_de_persona(usuario_id text) returns text
language sql immutable parallel safe as $$
  select lower(usuario_id collate pg_c_utf8)
$$;

create table designaciones (
  id text primary key check (id ~ '^dsg_[0-9a-f-]{36}$'),
  orden bigint generated always as identity unique,
  empresa_id text not null check (btrim(empresa_id) <> ''),
  linea text not null check (linea in ('belgrano', 'san-martin', 'urquiza')),
  funcion text not null check (
    funcion in ('operador_de_control', 'funcionario_facultado', 'agente_de_via_y_obras', 'seguridad_operacional')
  ),
  usuario_id text not null check (usuario_id ~ '^\S+$'),
  -- Días de la Argentina, los dos incluidos. Sin fin, hasta que se revoca.
  vigente_desde date not null,
  vigente_hasta date check (vigente_hasta >= vigente_desde),
  designado_por text not null check (designado_por ~ '^usuario:\S'),
  designado_en timestamptz not null,
  -- Quien hizo el último cambio: el alta, un cambio de vigencia o la revocación.
  actualizada_por text not null check (actualizada_por ~ '^usuario:\S'),
  actualizada_en timestamptz not null,
  revocada_en timestamptz,
  version integer not null default 1 check (version >= 1),
  -- ADR 0012: nadie crea, cambia ni revoca una designación propia.
  constraint no_es_propia check (
    boletines.clave_de_persona('usuario:' || usuario_id)
      not in (boletines.clave_de_persona(designado_por), boletines.clave_de_persona(actualizada_por))
  )
);

create index designaciones_por_alcance on designaciones (empresa_id, linea);
create index designaciones_por_persona on designaciones (boletines.clave_de_persona(usuario_id), funcion, linea);

-- Un cambio es de la vigencia o la revocación, y de a una versión. Una revocada no cambia más.
create function boletines.designacion_cambia_solo_su_vigencia() returns trigger
language plpgsql as $$
declare
  cambian constant text[] := array['vigente_desde', 'vigente_hasta', 'actualizada_por', 'actualizada_en', 'revocada_en', 'version'];
begin
  if old.revocada_en is not null or new.version <> old.version + 1
     or to_jsonb(new) - cambian is distinct from to_jsonb(old) - cambian then
    raise exception 'boletines.%: de una designación cambian solo su vigencia o su revocación', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

-- Dos designaciones simultáneas no se pisan: la segunda espera a la primera y la ve confirmada.
create function boletines.designacion_sin_superponer() returns trigger
language plpgsql as $$
begin
  if new.revocada_en is not null then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(
    'boletines.designacion/' || new.empresa_id || '/' || new.linea || '/' || new.funcion || '/'
      || boletines.clave_de_persona(new.usuario_id), 0));
  if exists (
    select 1 from boletines.designaciones d
     where d.id <> new.id and d.revocada_en is null
       and (d.empresa_id, d.linea, d.funcion) = (new.empresa_id, new.linea, new.funcion)
       and boletines.clave_de_persona(d.usuario_id) = boletines.clave_de_persona(new.usuario_id)
       and daterange(d.vigente_desde, d.vigente_hasta, '[]') && daterange(new.vigente_desde, new.vigente_hasta, '[]')
  ) then
    raise exception 'boletines.%: la persona ya tiene esa función en esos días', tg_table_name
      using errcode = 'exclusion_violation';
  end if;
  return new;
end;
$$;

create trigger cambia_solo_su_vigencia before update on designaciones
  for each row execute function boletines.designacion_cambia_solo_su_vigencia();
create trigger sin_superponer before insert or update on designaciones
  for each row execute function boletines.designacion_sin_superponer();
create trigger rechazar_borrado before delete on designaciones
  for each row execute function boletines.rechazar_borrado();
create trigger rechazar_truncate before truncate on designaciones
  for each statement execute function boletines.rechazar_borrado();

-- Ley 25.326: no salen en una exportación sin datos reservados (`@crm/db`, comentario `reservado`).
comment on column boletines_de_novedades.texto is
  'reservado: texto libre, puede nombrar a una persona (Ley 25.326)';
comment on column designaciones.usuario_id is
  'reservado: identifica a la persona designada (Ley 25.326)';

-- ADR 0011: la aplicación emite y lee; de una designación cambia lo que los triggers dejan.
select plataforma.otorgar_a_app('boletines_de_novedades', array['select', 'insert']);
select plataforma.otorgar_a_app('designaciones', array['select', 'insert', 'update']);
