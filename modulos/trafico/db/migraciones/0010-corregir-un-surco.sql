-- Corregir un surco mal cargado (REQ-TRA-005; T2-118). Técnico 3.1 inc. 1; reglamento operativo de San Martín y Urquiza,
-- introducción inc. k. No reescribe ni borra ninguna fila.
--
--   - `surcos.reemplaza_a`: un tren mal cargado se da de alta de nuevo, con otro tipo, en lugar del anterior, que queda como
--     historia. Los surcos de un tren forman una sola fila: uno solo no reemplaza a nadie, y a cada uno lo reemplaza uno solo.
--     Son dos índices únicos, así que valen también entre dos altas simultáneas.
--   - `descartes_de_surco`: una versión de pasajeros que ya no se va a aprobar. Una sin su acto nunca rigió, así que descartarla
--     no cambia lo que regía ningún día.
--   - `motivos_de_correccion_de_surco`: por qué el tren cambió de tipo. Sacarlo de los de pasajeros lo exige: uno de otro tipo
--     circula sin el acto que lo aprueba. Es texto libre y puede nombrar a una persona: va reservado (Ley 25.326), y la auditoría
--     y el evento llevan el id de la fila.
--
-- Los controles que leen otras filas toman antes el candado del surco, el mismo que la aplicación: el segundo espera al primero y
-- lee lo que dejó.

create function trafico.candado_de_surco(surco text) returns void
language sql volatile as $$ select pg_advisory_xact_lock(hashtextextended('trafico.surco/' || surco, 0)) $$;

alter table surcos add column reemplaza_a text references surcos (id);
alter table surcos add constraint se_reemplaza_una_vez unique (reemplaza_a);
alter table surcos drop constraint un_surco_por_tren;
create unique index un_surco_por_tren on surcos (empresa_id, linea, operador_empresa_id, tren) where reemplaza_a is null;
create index surcos_por_tren on surcos (empresa_id, linea, operador_empresa_id, tren);

-- El último día en que circula un tren según sus surcos, sin contar uno; `infinity` si no tiene fin, nulo si no circula nunca.
create function trafico.tren_circula_hasta(empresa text, de_la_linea text, operador text, numero text, sin_contar text)
returns date language sql stable as $$
  select max(coalesce(g.hasta, 'infinity'))
    from trafico.surcos s
    join trafico.versiones_de_surco v on v.surco_id = s.id
    cross join lateral (select r.hasta from trafico.vigencias_de_surco r where r.version_id = v.id offset 0) g
   where s.empresa_id = empresa and s.linea = de_la_linea and s.operador_empresa_id = operador and s.tren = numero
     and s.id is distinct from sin_contar and v.dias is not null
$$;

create function trafico.surco_en_lugar_de_otro() returns trigger
language plpgsql as $$
begin
  perform trafico.candado_de_surco(new.reemplaza_a);
  if not exists (
    select 1 from trafico.surcos s
     where s.id = new.reemplaza_a and s.empresa_id = new.empresa_id and s.linea = new.linea
       and s.operador_empresa_id = new.operador_empresa_id and s.tren = new.tren and s.tipo <> new.tipo
  ) then
    raise exception 'trafico.%: solo se reemplaza el surco del mismo tren, con otro tipo', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger en_lugar_de_otro before insert on surcos
  for each row when (new.reemplaza_a is not null) execute function trafico.surco_en_lugar_de_otro();

-- El reemplazado no cambia más, y el que lo reemplaza no circula ningún día en que el otro todavía circula.
create function trafico.version_del_ultimo_surco() returns trigger
language plpgsql as $$
declare
  suyo trafico.surcos;
begin
  perform trafico.candado_de_surco(new.surco_id);
  if exists (select 1 from trafico.surcos r where r.reemplaza_a = new.surco_id) then
    raise exception 'trafico.%: el surco % ya tiene otro en su lugar', tg_table_name, new.surco_id
      using errcode = 'check_violation';
  end if;
  select * into suyo from trafico.surcos s where s.id = new.surco_id;
  if suyo.reemplaza_a is not null and new.dias is not null
     and trafico.tren_circula_hasta(suyo.empresa_id, suyo.linea, suyo.operador_empresa_id, suyo.tren, suyo.id)
         >= new.vigente_desde then
    raise exception 'trafico.%: ese día el tren todavía circula con el surco anterior', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger del_ultimo_surco before insert on versiones_de_surco
  for each row execute function trafico.version_del_ultimo_surco();

-- Quién lo escribió y cuándo son los de su surco.
create table motivos_de_correccion_de_surco (
  id text primary key check (id ~ '^mcs_[0-9a-f-]{36}$'),
  surco_id text not null unique,
  empresa_id text not null,
  operador_empresa_id text not null,
  linea text not null,
  tipo text not null,
  motivo text not null check (motivo ~ '\S' and length(motivo) <= 1000),
  constraint alcance_de_su_surco foreign key (surco_id, empresa_id, operador_empresa_id, linea, tipo)
    references surcos (id, empresa_id, operador_empresa_id, linea, tipo)
);
comment on column motivos_de_correccion_de_surco.motivo is
  'reservado: texto libre, puede nombrar a una persona (Ley 25.326). Lo lee solo la concesionaria';
create index motivos_de_correccion_por_alcance on motivos_de_correccion_de_surco (empresa_id, linea);
create index motivos_de_correccion_por_operador on motivos_de_correccion_de_surco (operador_empresa_id, linea);

create function trafico.motivo_de_un_surco_corregido() returns trigger
language plpgsql as $$
begin
  if not exists (select 1 from trafico.surcos s where s.id = new.surco_id and s.reemplaza_a is not null) then
    raise exception 'trafico.%: el surco % no está en lugar de otro', tg_table_name, new.surco_id
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger de_un_surco_corregido before insert on motivos_de_correccion_de_surco
  for each row execute function trafico.motivo_de_un_surco_corregido();

create function trafico.deja_de_ser_de_pasajeros_con_motivo() returns trigger
language plpgsql as $$
begin
  if exists (select 1 from trafico.surcos s where s.id = new.reemplaza_a and s.tipo = 'pasajeros')
     and not exists (select 1 from trafico.motivos_de_correccion_de_surco m where m.surco_id = new.id) then
    raise exception 'trafico.%: el surco % reemplaza a uno de pasajeros y no dice por qué', tg_table_name, new.id
      using errcode = 'check_violation';
  end if;
  return null;
end;
$$;
create constraint trigger deja_de_ser_de_pasajeros_con_motivo after insert on surcos
  deferrable initially deferred
  for each row when (new.reemplaza_a is not null) execute function trafico.deja_de_ser_de_pasajeros_con_motivo();

create table descartes_de_surco (
  version_id text primary key,
  empresa_id text not null,
  operador_empresa_id text not null,
  linea text not null,
  tipo text not null,
  motivo text not null check (motivo in ('rechazada', 'cargada-por-error', 'sin-acto-a-tiempo')),
  registrado_por text not null check (registrado_por ~ '\S'),
  registrado_en timestamptz not null,
  constraint descarta_una_version foreign key (version_id, empresa_id, operador_empresa_id, linea, tipo)
    references versiones_de_surco (id, empresa_id, operador_empresa_id, linea, tipo),
  constraint solo_de_pasajeros check (tipo = 'pasajeros')
);
create index descartes_de_surco_por_alcance on descartes_de_surco (empresa_id, linea);
create index descartes_de_surco_por_operador on descartes_de_surco (operador_empresa_id, linea);

create function trafico.descarte_de_surco_sin_aprobar() returns trigger
language plpgsql as $$
declare
  suya trafico.versiones_de_surco;
begin
  select * into suya from trafico.versiones_de_surco v where v.id = new.version_id;
  perform trafico.candado_de_surco(suya.surco_id);
  if exists (select 1 from trafico.surcos r where r.reemplaza_a = suya.surco_id) then
    raise exception 'trafico.%: el surco % ya tiene otro en su lugar', tg_table_name, suya.surco_id
      using errcode = 'check_violation';
  end if;
  if new.motivo = 'sin-acto-a-tiempo' and suya.vigente_desde > trafico.dia_argentino(new.registrado_en) then
    raise exception 'trafico.%: la vigencia de la versión % todavía no empezó', tg_table_name, new.version_id
      using errcode = 'check_violation';
  end if;
  if exists (select 1 from trafico.aprobaciones_de_surco a where a.version_id = new.version_id) then
    raise exception 'trafico.%: la versión % ya tiene su acto', tg_table_name, new.version_id
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger sin_aprobar before insert on descartes_de_surco
  for each row execute function trafico.descarte_de_surco_sin_aprobar();

-- La de 0009, que ahora no cuenta las versiones descartadas, no admite el acto de una de ellas ni el de un surco reemplazado, y
-- toma el candado.
create or replace function trafico.aprobacion_de_surco_a_tiempo() returns trigger
language plpgsql as $$
declare
  suya trafico.versiones_de_surco;
begin
  select * into suya from trafico.versiones_de_surco v where v.id = new.version_id;
  perform trafico.candado_de_surco(suya.surco_id);
  if suya.vigente_desde <= trafico.dia_argentino(new.registrada_en)
     or exists (select 1 from trafico.descartes_de_surco d where d.version_id = suya.id)
     or exists (select 1 from trafico.surcos r where r.reemplaza_a = suya.surco_id)
     or exists (
       select 1 from trafico.versiones_de_surco p
        where p.surco_id = suya.surco_id and p.version > suya.version
          and not exists (select 1 from trafico.descartes_de_surco d where d.version_id = p.id)
     ) then
    raise exception 'trafico.%: el acto se registra sobre la última versión y antes de que empiece su vigencia', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- Que un cambio llegue antes de su primer día se mira contra la hora con que se registra: esa hora es la de la base, con cinco
-- minutos de tolerancia por la diferencia entre los relojes y la espera de los candados. El argumento es la columna.
create function trafico.a_la_hora_de_la_base() returns trigger
language plpgsql as $$
begin
  if abs(extract(epoch from (to_jsonb(new) ->> tg_argv[0])::timestamptz - clock_timestamp())) > 300 then
    raise exception 'trafico.%: la hora de registro no es la de la base', tg_table_name
      using errcode = 'check_violation', constraint = 'a_la_hora_de_la_base';
  end if;
  return new;
end;
$$;
create trigger a_la_hora_de_la_base before insert on surcos
  for each row execute function trafico.a_la_hora_de_la_base('creado_en');
create trigger a_la_hora_de_la_base before insert on versiones_de_surco
  for each row execute function trafico.a_la_hora_de_la_base('registrada_en');
create trigger a_la_hora_de_la_base before insert on aprobaciones_de_surco
  for each row execute function trafico.a_la_hora_de_la_base('registrada_en');
create trigger a_la_hora_de_la_base before insert on descartes_de_surco
  for each row execute function trafico.a_la_hora_de_la_base('registrado_en');

do $$
declare
  tabla text;
begin
  foreach tabla in array array['descartes_de_surco', 'motivos_de_correccion_de_surco'] loop
    execute format('create trigger rechazar_cambio before update on %I for each row execute function trafico.rechazar_cambio()', tabla);
    execute format('create trigger rechazar_borrado before delete on %I for each row execute function trafico.rechazar_borrado()', tabla);
    execute format('create trigger rechazar_truncate before truncate on %I for each statement execute function trafico.rechazar_borrado()', tabla);
  end loop;
end;
$$;

-- ADR 0011: la aplicación solo agrega.
select plataforma.otorgar_a_app('descartes_de_surco', array['select', 'insert']);
select plataforma.otorgar_a_app('motivos_de_correccion_de_surco', array['select', 'insert']);
