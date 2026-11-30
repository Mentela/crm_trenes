-- Daños de terceros con los costos de la planilla /04 y la reconstrucción; arrollamientos (T1-31; REQ-SUC-026 y
-- REQ-SUC-027). Reglas en `src/dominio/danos.ts`.
--
-- - `danos_de_terceros` (uno por suceso; contrato 9.3.3 a 9.3.5): la descripción, el estado de la reconstrucción
--   (pendiente → en curso → cerrada, solo avanza, cada paso con su hora una sola vez) y la firma de la planilla
--   SO-PE-001/04 (inicio y fin de los trabajos, quién, cuándo y la huella SHA-256 de lo firmado). Firmada no cambia; la
--   reconstrucción se cierra solo con la planilla firmada y algún bien afectado.
-- - `bienes_afectados_del_dano`: cada bien, con su tipo y su ubicación por ramal y km. Inalterables; no se suman con la
--   reconstrucción cerrada.
-- - `costos_del_dano`: los renglones de la planilla /04 por área, con cantidad, unidad, precio unitario y total al
--   centavo (la base comprueba la cuenta). Inalterables; no se suman con la planilla firmada.
-- - `arrollamientos_del_suceso` (uno por suceso; CCT LF art. 34): la colisión con persona con el conductor identificado
--   por legajo, que abre su seguimiento en personal. Apunta a la fila del conductor en `personas_del_suceso` (el legajo
--   es reservado y no se copia). Inalterable.

create table danos_de_terceros (
  id text primary key check (id ~ '^dan_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  descripcion text not null check (btrim(descripcion) <> '' and length(descripcion) <= 4000),
  reconstruccion text not null default 'pendiente' check (reconstruccion in ('pendiente', 'en_curso', 'cerrada')),
  reconstruccion_iniciada_en timestamptz,
  reconstruccion_cerrada_en timestamptz,
  planilla_inicio timestamptz,
  planilla_fin timestamptz,
  firmado_por text check (btrim(firmado_por) <> ''),
  firmado_en timestamptz,
  huella text check (huella ~ '^[0-9a-f]{64}$'),
  version integer not null default 1 check (version >= 1),
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint un_dano_por_suceso unique (suceso_id),
  constraint dano_del_suceso unique (id, suceso_id),
  constraint planilla_firmada_completa check (
    (firmado_por is null) = (firmado_en is null) and (firmado_en is null) = (huella is null)
    and (firmado_en is null) = (planilla_inicio is null) and (planilla_inicio is null) = (planilla_fin is null)),
  constraint planilla_en_orden check (planilla_fin >= planilla_inicio),
  constraint reconstruccion_con_horas check (
    (reconstruccion = 'pendiente') = (reconstruccion_iniciada_en is null)
    and (reconstruccion = 'cerrada') = (reconstruccion_cerrada_en is not null)),
  constraint reconstruccion_en_orden check (reconstruccion_cerrada_en >= reconstruccion_iniciada_en),
  -- Contrato 9.3.3 y SO-PE-001/04: la reconstrucción se cierra con los costos cuantificados.
  constraint cerrada_con_planilla check (reconstruccion <> 'cerrada' or firmado_en is not null)
);

create table bienes_afectados_del_dano (
  id text primary key check (id ~ '^bie_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  dano_id text not null,
  tipo text not null check (tipo in ('via', 'obra_de_arte', 'senalamiento', 'paso_a_nivel', 'comunicaciones',
    'edificio', 'cerco', 'material_rodante', 'otro')),
  descripcion text not null check (btrim(descripcion) <> '' and length(descripcion) <= 2000),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km numeric(9, 3) not null check (km >= 0),
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  constraint bien_del_dano foreign key (dano_id, suceso_id) references danos_de_terceros (id, suceso_id)
);

create index bienes_afectados_por_dano on bienes_afectados_del_dano (dano_id);

create table costos_del_dano (
  id text primary key check (id ~ '^cos_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  dano_id text not null,
  area text not null
    check (area in ('infraestructura', 'transporte_y_up', 'material_rodante', 'personal', 'costos_indirectos')),
  rubro text not null check (btrim(rubro) <> '' and length(rubro) <= 200),
  cantidad numeric(12, 3) not null check (cantidad > 0),
  unidad text not null check (btrim(unidad) <> '' and length(unidad) <= 40),
  precio_unitario numeric(14, 2) not null check (precio_unitario >= 0),
  -- Al centavo: la cuenta la hace el caso de uso en enteros y la base la comprueba.
  total numeric(16, 2) not null,
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  constraint costo_del_dano foreign key (dano_id, suceso_id) references danos_de_terceros (id, suceso_id),
  constraint total_al_centavo check (total = round(cantidad * precio_unitario, 2))
);

create index costos_del_dano_por_dano on costos_del_dano (dano_id);

create table arrollamientos_del_suceso (
  id text primary key check (id ~ '^arr_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  -- La fila del conductor en `personas_del_suceso` (reservada): el historial por trabajador se arma por su legajo.
  persona_id text not null references personas_del_suceso (id),
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  constraint un_arrollamiento_por_suceso unique (suceso_id)
);

create index arrollamientos_por_persona on arrollamientos_del_suceso (persona_id);
-- El historial por trabajador busca las filas del conductor por legajo.
create index personas_del_suceso_conductor_por_legajo on personas_del_suceso (legajo) where rol = 'conductor';

-- REQ-SUC-027: la planilla firmada no cambia; la reconstrucción solo avanza y cada paso queda con su hora una vez.
create function sucesos.dano_de_terceros_avanza() returns trigger
language plpgsql as $$
begin
  if (new.descripcion, new.registrado_por, new.registrado_en) is distinct from
        (old.descripcion, old.registrado_por, old.registrado_en)
    or (old.firmado_en is not null and (new.firmado_por, new.firmado_en, new.huella, new.planilla_inicio,
        new.planilla_fin) is distinct from (old.firmado_por, old.firmado_en, old.huella, old.planilla_inicio,
        old.planilla_fin))
    or (old.reconstruccion_iniciada_en is not null
        and new.reconstruccion_iniciada_en is distinct from old.reconstruccion_iniciada_en)
    or (old.reconstruccion = 'cerrada'
        and (to_jsonb(new) - 'conservar_hasta') is distinct from (to_jsonb(old) - 'conservar_hasta'))
    or (old.reconstruccion = 'en_curso' and new.reconstruccion = 'pendiente') then
    raise exception 'sucesos.%: la planilla firmada no cambia y la reconstrucción solo avanza', tg_table_name
      using errcode = 'insufficient_privilege',
            hint = 'Contrato 9.3.3 y SO-PE-001/04: lo firmado se conserva como se firmó';
  end if;
  return new;
end;
$$;

create trigger dano_de_terceros_avanza before update on danos_de_terceros
  for each row execute function sucesos.dano_de_terceros_avanza();

-- Un costo no se suma a una planilla firmada; un bien no se suma a una reconstrucción cerrada.
create function sucesos.renglon_del_dano_abierto() returns trigger
language plpgsql as $$
begin
  if tg_table_name = 'costos_del_dano' and exists (
      select 1 from sucesos.danos_de_terceros d where d.id = new.dano_id and d.firmado_en is not null) then
    raise exception 'sucesos.%: la planilla /04 ya está firmada y no suma costos', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  if tg_table_name = 'bienes_afectados_del_dano' and exists (
      select 1 from sucesos.danos_de_terceros d where d.id = new.dano_id and d.reconstruccion = 'cerrada') then
    raise exception 'sucesos.%: la reconstrucción está cerrada y no suma bienes', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger renglon_del_dano_abierto before insert on costos_del_dano
  for each row execute function sucesos.renglon_del_dano_abierto();
create trigger renglon_del_dano_abierto before insert on bienes_afectados_del_dano
  for each row execute function sucesos.renglon_del_dano_abierto();

-- La reconstrucción no se cierra sin bienes afectados (la planilla firmada la exige el check).
create function sucesos.reconstruccion_con_bienes() returns trigger
language plpgsql as $$
begin
  if new.reconstruccion = 'cerrada' and old.reconstruccion <> 'cerrada' and not exists (
      select 1 from sucesos.bienes_afectados_del_dano b where b.dano_id = new.id) then
    raise exception 'sucesos.%: la reconstrucción no se cierra sin los bienes afectados', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger reconstruccion_con_bienes before update on danos_de_terceros
  for each row execute function sucesos.reconstruccion_con_bienes();

do $$
declare
  tabla text;
begin
  foreach tabla in array array['danos_de_terceros', 'bienes_afectados_del_dano', 'costos_del_dano',
      'arrollamientos_del_suceso'] loop
    execute format('create trigger rechazar_borrado before delete on sucesos.%I
      for each row execute function sucesos.rechazar_borrado()', tabla);
    execute format('create trigger rechazar_truncate before truncate on sucesos.%I
      for each statement execute function sucesos.rechazar_borrado()', tabla);
    execute format('create trigger conservacion_no_se_acorta before update of conservar_hasta on sucesos.%I
      for each row execute function sucesos.conservacion_no_se_acorta()', tabla);
    execute format('create trigger suceso_inmutable before update of suceso_id on sucesos.%I
      for each row execute function sucesos.suceso_inmutable()', tabla);
    perform plataforma.otorgar_a_app(format('sucesos.%I', tabla)::regclass, array['select', 'insert', 'update']);
  end loop;
  -- Bienes, costos y arrollamientos: inalterables salvo extender la conservación.
  foreach tabla in array array['bienes_afectados_del_dano', 'costos_del_dano', 'arrollamientos_del_suceso'] loop
    execute format('create trigger valor_inalterable before update on sucesos.%I
      for each row execute function sucesos.rechazar_cambio()', tabla);
  end loop;
end;
$$;
