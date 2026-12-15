-- La estadística de convenios y el estado de situación, reproducibles al corte (T1-141; REQ-SUC-028, REQ-SUC-029 y
-- REQ-SUC-034). Reglas en `src/aplicacion/convenios.ts` y `src/aplicacion/tablero.ts`.
--
-- - `datos_del_vinculo` (inalterable, se agrega): lo que la estadística por convenio suma del suceso (empresa, línea,
--   ramal, clase, gravedad, hora del suceso y víctimas), tal como estaba al vincularlo y después de cada edición del
--   suceso vinculado que lo cambia, con la hora de la aplicación en `registrado_en`. La estadística a un corte usa la
--   última foto registrada hasta el corte: una edición posterior no la cambia, una anterior sí cuenta. Se rellena con
--   una foto por vínculo existente, con los datos del suceso de hoy y la hora del vínculo.
-- - `relojes_del_suceso` suma la hora de carga del cumplimiento y del descarte (`cumplimiento_registrado_en`,
--   `descarte_registrado_en`), que pone la base al pasar de nulo a un valor (con el mismo reloj que `registrado_en`):
--   `cumplido_en` y `descartado_en` son la hora del hecho, que puede ser anterior a cuando se cargó. El estado de
--   situación a un corte solo cuenta lo cargado hasta el corte. Las filas existentes toman `actualizado_en`.

create table datos_del_vinculo (
  id text primary key check (id ~ '^dvc_[0-9a-f-]{36}$'),
  -- A igual hora de registro, la última foto es la de secuencia mayor.
  secuencia bigint generated always as identity,
  vinculo_id text not null,
  suceso_id text not null references sucesos (id),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  clase text not null check (clase in ('accidente', 'incidente')),
  gravedad text not null
    check (gravedad in ('accidente_grave', 'accidente_leve', 'incidente_grave', 'incidente')),
  hora_suceso timestamptz not null,
  victimas_fatales integer not null check (victimas_fatales >= 0),
  heridos_graves integer not null check (heridos_graves >= 0),
  heridos_leves integer not null check (heridos_leves >= 0),
  conservar_hasta date not null,
  registrado_en timestamptz not null default now(),
  constraint datos_del_vinculo_del_suceso foreign key (vinculo_id, suceso_id)
    references vinculos_con_convenio (id, suceso_id),
  constraint secuencia_unica unique (secuencia)
);

create index datos_del_vinculo_por_vinculo on datos_del_vinculo (vinculo_id, registrado_en desc, secuencia desc);

insert into datos_del_vinculo (id, vinculo_id, suceso_id, empresa_id, linea, ramal, clase, gravedad, hora_suceso,
    victimas_fatales, heridos_graves, heridos_leves, conservar_hasta, registrado_en)
  select 'dvc_' || gen_random_uuid(), v.id, v.suceso_id, s.empresa_id, s.linea, s.ramal, s.clase, s.gravedad,
      s.hora_suceso, s.victimas_fatales, s.heridos_graves, s.heridos_leves, v.conservar_hasta, v.registrado_en
    from vinculos_con_convenio v
    join sucesos s on s.id = v.suceso_id
    order by v.registrado_en, v.id;

do $$
begin
  execute 'create trigger rechazar_borrado before delete on sucesos.datos_del_vinculo
    for each row execute function sucesos.rechazar_borrado()';
  execute 'create trigger rechazar_truncate before truncate on sucesos.datos_del_vinculo
    for each statement execute function sucesos.rechazar_borrado()';
  execute 'create trigger conservacion_no_se_acorta before update of conservar_hasta on sucesos.datos_del_vinculo
    for each row execute function sucesos.conservacion_no_se_acorta()';
  execute 'create trigger suceso_inmutable before update of suceso_id on sucesos.datos_del_vinculo
    for each row execute function sucesos.suceso_inmutable()';
  execute 'create trigger valor_inalterable before update on sucesos.datos_del_vinculo
    for each row execute function sucesos.rechazar_cambio()';
  perform plataforma.otorgar_a_app('sucesos.datos_del_vinculo'::regclass, array['select', 'insert', 'update']);
end;
$$;

alter table relojes_del_suceso
  add column cumplimiento_registrado_en timestamptz,
  add column descarte_registrado_en timestamptz;

update relojes_del_suceso set cumplimiento_registrado_en = actualizado_en where cumplido_en is not null;
update relojes_del_suceso set descarte_registrado_en = actualizado_en where descartado_en is not null;

alter table relojes_del_suceso
  add constraint cumplimiento_con_hora_de_carga
    check ((cumplido_en is null) = (cumplimiento_registrado_en is null)),
  add constraint descarte_con_hora_de_carga
    check ((descartado_en is null) = (descarte_registrado_en is null));

-- REQ-SUC-034: la hora de carga la pone la base, no quien escribe, y una vez puesta no cambia.
create function sucesos.hora_de_carga_del_reloj() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' or old.cumplido_en is null then
    new.cumplimiento_registrado_en := case when new.cumplido_en is null then null else now() end;
  else
    new.cumplimiento_registrado_en := old.cumplimiento_registrado_en;
  end if;
  if tg_op = 'INSERT' or old.descartado_en is null then
    new.descarte_registrado_en := case when new.descartado_en is null then null else now() end;
  else
    new.descarte_registrado_en := old.descarte_registrado_en;
  end if;
  return new;
end;
$$;

create trigger hora_de_carga_del_reloj before insert or update on relojes_del_suceso
  for each row execute function sucesos.hora_de_carga_del_reloj();
