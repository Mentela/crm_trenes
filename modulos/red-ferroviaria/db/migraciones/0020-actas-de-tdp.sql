-- El Acta de Toma de Posesión de una línea, registrada por una persona y confirmada por otra (T1-421; REQ-RED-022;
-- PBCG 2.1.1.1; contrato 5.4.1, 5.4.2, 6.1.4 a 6.1.6 y 9.6.7; plan/decisiones.md, 2026-12-24).
--
-- Congelar la red no tiene vuelta atrás. Por eso el acta nace `pendiente`, y pendiente no congela nada ni cierra la
-- carga inicial. Otra persona la confirma, y recién ahí existe el inventario de inicio; o cualquiera la descarta con
-- motivo, y queda guardada. La base exige lo que se puede exigir acá:
--   - una sola pendiente y una sola confirmada por línea;
--   - confirma otra persona que la que registró, sin mirar mayúsculas ni espacios;
--   - se responde una sola vez y lo registrado no cambia;
--   - se confirma solo con el inventario de esa acta: misma línea, fecha, referencia y huella que la registrada;
--   - la API y el worker (crm_app y crm_worker) no congelan una línea sin un acta pendiente que haya registrado otra persona.

-- Si dos actores son la misma persona: el mismo id con otras mayúsculas u otros espacios, también los que quedan entre
-- el prefijo y el id (`usuario: Ana`), no es otra persona. Como `esLaMismaPersona` en el dominio.
create function red_ferroviaria.es_la_misma_persona(a text, b text) returns boolean
language sql immutable parallel safe as $$
  select lower(regexp_replace(a, '\s', '', 'g')) = lower(regexp_replace(b, '\s', '', 'g'))
$$;

create table actas_de_tdp (
  id bigint generated always as identity primary key,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  -- Las del acta, las mismas que lleva el inventario inicial de bienes de la línea.
  fecha_del_acta date not null,
  referencia_del_acta text not null check (btrim(referencia_del_acta) <> '' and length(referencia_del_acta) <= 300),
  -- El PDF del acta firmada en el almacén (COMPLIANCE): la fila nombra la versión exacta y su SHA-256.
  archivo_clave text not null unique check (btrim(archivo_clave) <> ''),
  archivo_version text not null check (btrim(archivo_version) <> ''),
  archivo_huella text not null check (archivo_huella ~ '^[0-9a-f]{64}$'),
  archivo_tamano bigint not null check (archivo_tamano > 0),
  -- La red de la línea al registrar: la huella de lo que se va a congelar, y la de lo demás que regía ese día.
  huella_del_inventario text not null check (huella_del_inventario ~ '^[0-9a-f]{64}$'),
  huella_del_resto text not null check (huella_del_resto ~ '^[0-9a-f]{64}$'),
  registrada_por text not null check (btrim(registrada_por) <> ''),
  registrada_en timestamptz not null default now(),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'confirmada', 'descartada')),
  respondida_por text check (btrim(respondida_por) <> ''),
  respondida_en timestamptz,
  motivo_del_descarte text check (btrim(motivo_del_descarte) <> '' and length(motivo_del_descarte) <= 1000),
  -- El inventario que congeló. Lo comprueba `se_responde`, más exigente que una clave foránea; un inventario no se borra.
  inventario_id bigint,
  constraint actas_de_tdp_respuesta_completa check (
    num_nulls(respondida_por, respondida_en) = case when estado = 'pendiente' then 2 else 0 end
    and (motivo_del_descarte is not null) = (estado = 'descartada')
    and (inventario_id is not null) = (estado = 'confirmada')
  ),
  -- Separación de funciones.
  constraint actas_de_tdp_confirma_otra_persona check (
    estado <> 'confirmada' or not red_ferroviaria.es_la_misma_persona(respondida_por, registrada_por)
  )
);

comment on table actas_de_tdp is
  'Actas de Toma de Posesión registradas por una persona; al confirmarla otra se congela la red de la línea (REQ-RED-022)';

create unique index actas_de_tdp_una_pendiente on actas_de_tdp (linea) where estado = 'pendiente';
create unique index actas_de_tdp_una_confirmada on actas_de_tdp (linea) where estado = 'confirmada';
create index actas_de_tdp_por_linea on actas_de_tdp (linea, id);

create function red_ferroviaria.acta_de_tdp_nace_pendiente() returns trigger
language plpgsql as $$
begin
  if new.estado <> 'pendiente' then
    raise exception using errcode = 'check_violation',
      message = 'red_ferroviaria.actas_de_tdp: un acta nace pendiente; la confirma otra persona';
  end if;
  return new;
end;
$$;

create trigger nace_pendiente before insert on actas_de_tdp
  for each row execute function red_ferroviaria.acta_de_tdp_nace_pendiente();

-- El único cambio de un acta es su respuesta, una sola vez.
create function red_ferroviaria.acta_de_tdp_se_responde() returns trigger
language plpgsql as $$
begin
  if old.estado <> 'pendiente' or new.estado = 'pendiente'
     or (new.id, new.linea, new.fecha_del_acta, new.referencia_del_acta, new.archivo_clave, new.archivo_version,
         new.archivo_huella, new.archivo_tamano, new.huella_del_inventario, new.huella_del_resto, new.registrada_por,
         new.registrada_en)
        is distinct from
        (old.id, old.linea, old.fecha_del_acta, old.referencia_del_acta, old.archivo_clave, old.archivo_version,
         old.archivo_huella, old.archivo_tamano, old.huella_del_inventario, old.huella_del_resto, old.registrada_por,
         old.registrada_en) then
    raise exception using errcode = 'restrict_violation',
      message = 'red_ferroviaria.actas_de_tdp: un acta solo se confirma o se descarta, una vez';
  end if;
  if new.estado = 'confirmada' and not exists (
    select 1 from red_ferroviaria.inventarios_de_inicio i
     where i.id = new.inventario_id and i.linea = new.linea and i.fecha_de_tdp = new.fecha_del_acta
       and i.acta = new.referencia_del_acta and i.huella = new.huella_del_inventario
  ) then
    raise exception using errcode = 'check_violation',
      message = 'red_ferroviaria.actas_de_tdp: se confirma con el inventario de inicio de esa acta y de esa red';
  end if;
  return new;
end;
$$;

create trigger se_responde before update on actas_de_tdp
  for each row execute function red_ferroviaria.acta_de_tdp_se_responde();
create trigger rechazar_borrado before delete on actas_de_tdp
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on actas_de_tdp
  for each statement execute function red_ferroviaria.rechazar_borrado();

-- Congelar también lo controla la base, para todo rol que no sea el dueño de la tabla: alcanza a la API (crm_app) y al
-- worker (crm_worker, que hereda de crm_app con otro `current_user`; ADR 0011 y 0018). El dueño queda para migraciones y
-- pruebas. Mira `current_user`, así que no es SECURITY DEFINER.
create function red_ferroviaria.congela_con_acta_de_otra_persona() returns trigger
language plpgsql as $$
begin
  if not pg_has_role(current_user, (select relowner from pg_class where oid = tg_relid), 'USAGE') and not exists (
    select 1 from red_ferroviaria.actas_de_tdp a
     where a.linea = new.linea and a.estado = 'pendiente' and a.fecha_del_acta = new.fecha_de_tdp
       and a.referencia_del_acta = new.acta and a.huella_del_inventario = new.huella
       and not red_ferroviaria.es_la_misma_persona(a.registrada_por, new.autor)
  ) then
    raise exception using errcode = 'insufficient_privilege',
      message = format('red_ferroviaria.inventarios_de_inicio: la red de %s se congela con un acta pendiente que haya '
                       'registrado otra persona', new.linea);
  end if;
  return new;
end;
$$;

create trigger congela_con_acta_de_otra_persona before insert on inventarios_de_inicio
  for each row execute function red_ferroviaria.congela_con_acta_de_otra_persona();

-- ADR 0011: la aplicación registra y responde (el trigger acota el cambio); nunca borra.
select plataforma.otorgar_a_app('actas_de_tdp', array['select', 'insert', 'update']);
