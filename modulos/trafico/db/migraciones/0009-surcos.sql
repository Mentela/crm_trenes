-- Los surcos y el diagrama que rige cada día (REQ-TRA-005; T2-09). Técnico 3.1 inc. 1; reglamento operativo de San Martín y
-- Urquiza, introducción inc. k.
--
--   - `surcos`: el tren planificado, con su operador y su tipo. No cambia.
--   - `versiones_de_surco` y `puntos_de_surco`: cada cambio del horario o del recorrido, entero. Una sin días es que el tren
--     deja de circular.
--   - `aprobaciones_de_surco`: el acto de la autoridad concedente, que solo lleva un horario de pasajeros.
--   - `vigencias_de_surco`: desde y hasta qué día rige cada versión. No se guarda: rige la de número más alto entre las que
--     valen y ya empezaron. Por eso no quedan huecos ni superposiciones, y una sin aprobar no toca la que rige.
--
-- Las cuatro tablas solo se agregan y se conservan todo el plazo (técnico 9.2.5), sin fecha de conservación propia. Una versión
-- y un acto se registran antes de que empiece su vigencia: así lo que regía un día que ya empezó no cambia nunca.

create function trafico.dia_argentino(instante timestamptz) returns date
language sql stable as $$ select (instante at time zone 'America/Argentina/Buenos_Aires')::date $$;

create table surcos (
  id text primary key check (id ~ '^sur_[0-9a-f-]{36}$'),
  -- El orden de carga, para el listado: el id es al azar.
  orden bigint generated always as identity unique,
  empresa_id text not null check (empresa_id <> ''),
  -- La empresa que corre el tren: un operador solo ve los suyos (contrato 7.2.10.2).
  operador_empresa_id text not null check (operador_empresa_id ~ '^[a-z0-9][a-z0-9-]*$'),
  linea text not null check (linea in ('belgrano', 'san-martin', 'urquiza')),
  tren text not null check (tren ~ '^[A-Za-z0-9]([A-Za-z0-9 ./-]{0,38}[A-Za-z0-9./-])?$'),
  tipo text not null check (tipo in ('carga', 'pasajeros', 'servicio', 'zorra', 'maquinaria')),
  creado_por text not null check (creado_por ~ '\S'),
  creado_en timestamptz not null,
  unique (id, empresa_id, operador_empresa_id, linea, tipo),
  -- Dos surcos del mismo tren serían dos diagramas a la vez: un cambio es una versión.
  constraint un_surco_por_tren unique (empresa_id, linea, operador_empresa_id, tren)
);

create index surcos_por_operador on surcos (operador_empresa_id, linea);

create table versiones_de_surco (
  id text primary key check (id ~ '^vsu_[0-9a-f-]{36}$'),
  surco_id text not null,
  -- El alcance y el tipo de su surco, siempre los mismos (clave foránea).
  empresa_id text not null,
  operador_empresa_id text not null,
  linea text not null,
  tipo text not null,
  version integer not null check (version >= 1),
  -- Los del recorrido; en una sin días, los de la versión anterior. Quien está limitado a unos ramales ve la versión solo si
  -- los tiene todos.
  ramales text[] not null check (cardinality(ramales) >= 1 and array_position(ramales, null) is null),
  vigente_desde date not null,
  -- 1 lunes a 7 domingo, como `isodow`. Nulo: deja de circular.
  dias smallint[],
  cantidad_de_puntos integer not null,
  -- Los km sin velocidad en la red que quien la registró aceptó expresamente.
  km_sin_velocidad jsonb not null check (jsonb_typeof(km_sin_velocidad) = 'array'),
  registrada_por text not null check (registrada_por ~ '\S'),
  registrada_en timestamptz not null,
  constraint alcance_de_su_surco foreign key (surco_id, empresa_id, operador_empresa_id, linea, tipo)
    references surcos (id, empresa_id, operador_empresa_id, linea, tipo),
  unique (surco_id, version),
  unique (id, empresa_id, operador_empresa_id, linea, tipo),
  unique (id, empresa_id, operador_empresa_id, linea),
  constraint dias_de_la_semana check (
    cardinality(dias) between 1 and 7 and dias <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]
    and array_position(dias, null) is null
  ),
  constraint con_recorrido_si_circula check (
    case when dias is null then cantidad_de_puntos = 0 and version > 1 else cantidad_de_puntos between 2 and 200 end
  ),
  constraint rige_desde_un_dia_que_no_empezo check (vigente_desde > trafico.dia_argentino(registrada_en))
);

create index versiones_de_surco_por_alcance on versiones_de_surco (empresa_id, linea, surco_id);
create index versiones_de_surco_por_operador on versiones_de_surco (operador_empresa_id, linea, surco_id);

create table puntos_de_surco (
  version_id text not null,
  empresa_id text not null,
  operador_empresa_id text not null,
  linea text not null,
  -- 1 el origen; el último es el destino.
  orden integer not null check (orden >= 1),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km numeric(9, 3) not null,
  -- Minutos desde las 00:00, hora argentina, del día en que sale el tren.
  llega_minuto integer not null check (llega_minuto >= 0),
  sale_minuto integer not null,
  primary key (version_id, orden),
  constraint alcance_de_su_version foreign key (version_id, empresa_id, operador_empresa_id, linea)
    references versiones_de_surco (id, empresa_id, operador_empresa_id, linea),
  constraint sale_despues_de_llegar check (sale_minuto >= llega_minuto)
);

create index puntos_de_surco_por_alcance on puntos_de_surco (empresa_id, linea, ramal, km);
create index puntos_de_surco_por_operador on puntos_de_surco (operador_empresa_id, linea, ramal);

create table aprobaciones_de_surco (
  version_id text primary key,
  empresa_id text not null,
  operador_empresa_id text not null,
  linea text not null,
  tipo text not null,
  acto text not null check (acto ~ '\S' and length(acto) <= 300),
  fecha_del_acto date not null,
  acuerdo_con_el_prestador text not null check (acuerdo_con_el_prestador ~ '\S' and length(acuerdo_con_el_prestador) <= 300),
  registrada_por text not null check (registrada_por ~ '\S'),
  registrada_en timestamptz not null,
  constraint aprueba_una_version foreign key (version_id, empresa_id, operador_empresa_id, linea, tipo)
    references versiones_de_surco (id, empresa_id, operador_empresa_id, linea, tipo),
  constraint solo_de_pasajeros check (tipo = 'pasajeros'),
  constraint el_acto_ya_existe check (fecha_del_acto <= trafico.dia_argentino(registrada_en))
);

-- T1-503: dos referencias a documentos, que no están para nombrar a una persona.
comment on column aprobaciones_de_surco.acto is
  'en claro: referencia de un documento; la ayuda del campo pide no escribir datos de personas (Ley 25.326)';
comment on column aprobaciones_de_surco.acuerdo_con_el_prestador is
  'en claro: referencia de un documento; la ayuda del campo pide no escribir datos de personas (Ley 25.326)';

create index aprobaciones_de_surco_por_alcance on aprobaciones_de_surco (empresa_id, linea);
create index aprobaciones_de_surco_por_operador on aprobaciones_de_surco (operador_empresa_id, linea);

-- Con los permisos de quien consulta: la vista no le da a nadie lo que no tenga sobre las tablas.
create view vigencias_de_surco with (security_invoker = true) as
  with valen as not materialized (
    select v.id, v.surco_id, v.version, v.vigente_desde
      from versiones_de_surco v
     where v.tipo <> 'pasajeros' or exists (select 1 from aprobaciones_de_surco a where a.version_id = v.id)
  ), con_su_fin as not materialized (
    select v.id as version_id, v.surco_id, v.version, v.vigente_desde as desde,
           (select min(p.vigente_desde) - 1 from valen p where p.surco_id = v.surco_id and p.version > v.version) as hasta
      from valen v
  )
  -- Una que otra posterior reemplaza antes de su primer día no llega a regir.
  select * from con_su_fin where hasta is null or hasta >= desde;
comment on view vigencias_de_surco is
  'Desde y hasta qué día rige cada versión de un surco; hasta nulo es sin fin. Las que no rigen nunca no están (T2-09)';

create function trafico.surco_nace_con_su_version() returns trigger
language plpgsql as $$
begin
  if not exists (select 1 from trafico.versiones_de_surco v where v.surco_id = new.id and v.version = 1) then
    raise exception 'trafico.%: el surco % no tiene su primera versión', tg_table_name, new.id
      using errcode = 'check_violation';
  end if;
  return null;
end;
$$;
create constraint trigger nace_con_su_version after insert on surcos
  deferrable initially deferred
  for each row execute function trafico.surco_nace_con_su_version();

create function trafico.version_de_surco_sigue_a_la_anterior() returns trigger
language plpgsql as $$
begin
  if new.version <> 1 + (select count(*) from trafico.versiones_de_surco v where v.surco_id = new.surco_id) then
    raise exception 'trafico.%: la versión % no sigue a la última', tg_table_name, new.version
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger sigue_a_la_anterior before insert on versiones_de_surco
  for each row execute function trafico.version_de_surco_sigue_a_la_anterior();

-- El recorrido se guarda entero, en orden y hacia adelante, y los ramales son los suyos.
create function trafico.version_de_surco_completa() returns trigger
language plpgsql as $$
declare
  puntos integer;
  seguidos boolean;
  suyos text[];
begin
  select count(*), coalesce(bool_and(p.orden = p.lugar and p.llega_minuto >= coalesce(p.salio, 0)), true),
         array_agg(distinct p.ramal)
    into puntos, seguidos, suyos
    from (select q.orden, q.ramal, q.llega_minuto, row_number() over w as lugar, lag(q.sale_minuto) over w as salio
            from trafico.puntos_de_surco q where q.version_id = new.id window w as (order by q.orden)) p;
  if puntos <> new.cantidad_de_puntos or not seguidos
     or (puntos > 0 and not (suyos <@ new.ramales and new.ramales <@ suyos)) then
    raise exception 'trafico.%: el recorrido de la versión % no está completo', tg_table_name, new.id
      using errcode = 'check_violation';
  end if;
  return null;
end;
$$;
create constraint trigger recorrido_completo after insert on versiones_de_surco
  deferrable initially deferred
  for each row execute function trafico.version_de_surco_completa();

-- Una versión ya guardada tiene todos sus puntos: no se le agrega otro.
create function trafico.punto_de_su_version() returns trigger
language plpgsql as $$
begin
  if new.orden > (select v.cantidad_de_puntos from trafico.versiones_de_surco v where v.id = new.version_id) then
    raise exception 'trafico.%: la versión % no tiene tantos puntos', tg_table_name, new.version_id
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger de_su_version before insert on puntos_de_surco
  for each row execute function trafico.punto_de_su_version();

create function trafico.aprobacion_de_surco_a_tiempo() returns trigger
language plpgsql as $$
begin
  if exists (
    select 1 from trafico.versiones_de_surco v
     where v.id = new.version_id
       and (v.vigente_desde <= trafico.dia_argentino(new.registrada_en)
            or exists (select 1 from trafico.versiones_de_surco p where p.surco_id = v.surco_id and p.version > v.version))
  ) then
    raise exception 'trafico.%: el acto se registra sobre la última versión y antes de que empiece su vigencia', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger a_tiempo before insert on aprobaciones_de_surco
  for each row execute function trafico.aprobacion_de_surco_a_tiempo();

do $$
declare
  tabla text;
begin
  foreach tabla in array array['surcos', 'versiones_de_surco', 'puntos_de_surco', 'aprobaciones_de_surco'] loop
    execute format('create trigger rechazar_cambio before update on %I for each row execute function trafico.rechazar_cambio()', tabla);
    execute format('create trigger rechazar_borrado before delete on %I for each row execute function trafico.rechazar_borrado()', tabla);
    execute format('create trigger rechazar_truncate before truncate on %I for each statement execute function trafico.rechazar_borrado()', tabla);
  end loop;
end;
$$;

-- ADR 0011: la aplicación solo agrega.
select plataforma.otorgar_a_app('surcos', array['select', 'insert']);
select plataforma.otorgar_a_app('versiones_de_surco', array['select', 'insert']);
select plataforma.otorgar_a_app('puntos_de_surco', array['select', 'insert']);
select plataforma.otorgar_a_app('aprobaciones_de_surco', array['select', 'insert']);
select plataforma.otorgar_a_app('vigencias_de_surco', array['select']);
