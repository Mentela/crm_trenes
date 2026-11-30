-- Informe de investigación, medidas correctivas con eficacia y cierre del suceso (T1-30; REQ-SUC-009 y REQ-SUC-013).
--
-- - `informes_de_investigacion` (uno por suceso): las causas, las conclusiones y, si no hacen falta medidas, el
--   fundamento (técnico 8.3.3 y 8.3.4; contrato 7.6.4.2 y 7.6.4.3). Se completa mientras no está firmado; firmado guarda
--   quién, cuándo y la huella SHA-256 de lo firmado (causas, conclusiones, fundamento y el cronograma de sus medidas) y
--   ya no cambia. La base no lo deja firmar sin una causa ni sin medidas o fundamento.
-- - `medidas_del_suceso` (0003) suma el informe del que salen (las de origen «investigación», y solo ellas) y su
--   `version`. Lo que se pidió (origen, autoridad, descripción, responsable, vencimiento) no cambia; el estado solo
--   avanza (pendiente → cumplida → verificada), «cumplida» con evidencia adjunta (`evidencias_del_suceso.medida_id`) y
--   «verificada» con la evaluación de eficacia (técnico 8.3.5; contrato 7.6.4.4). Un informe firmado no suma medidas.
-- - `alertas_de_medida`: el aviso de la medida vencida sin cumplir, una sola vez por medida (la tarea del worker es
--   idempotente).
-- - `sucesos` suma la hora y el autor del cierre. Un suceso cerrado no cambia más (salvo su conservación).

create table informes_de_investigacion (
  id text primary key check (id ~ '^inv_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  -- Las causas, cada una un texto: [«Riel fisurado», …].
  causas jsonb not null default '[]' check (jsonb_typeof(causas) = 'array'),
  conclusiones text check (length(conclusiones) <= 8000),
  fundamento_sin_medidas text check (fundamento_sin_medidas is null
    or (btrim(fundamento_sin_medidas) <> '' and length(fundamento_sin_medidas) <= 4000)),
  version integer not null default 1 check (version >= 1),
  firmado_por text check (btrim(firmado_por) <> ''),
  firmado_en timestamptz,
  huella text check (huella ~ '^[0-9a-f]{64}$'),
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint un_informe_por_suceso unique (suceso_id),
  constraint informe_del_suceso unique (id, suceso_id),
  constraint firma_completa
    check ((firmado_por is null) = (firmado_en is null) and (firmado_en is null) = (huella is null)),
  -- REQ-SUC-009: el informe firmado nombra al menos una causa.
  constraint firmado_con_causa check (firmado_en is null or jsonb_array_length(causas) > 0)
);

alter table medidas_del_suceso
  add column informe_id text,
  add column version integer not null default 1 check (version >= 1),
  add constraint medida_del_informe foreign key (informe_id, suceso_id)
    references informes_de_investigacion (id, suceso_id),
  -- Técnico 8.3.4: las medidas de la investigación propia son el cronograma de su informe (el caso de uso no registra
  -- una sin él); las de la CNRT, la JST u otra autoridad no cuelgan de él.
  add constraint informe_solo_de_la_investigacion check (informe_id is null or origen = 'investigacion'),
  add constraint autoridad_solo_si_otra check (origen = 'otra_autoridad' or autoridad is null),
  add constraint verificada_despues_de_cumplida check (verificada_en is null or verificada_en >= cumplida_en);

create index medidas_del_suceso_por_informe on medidas_del_suceso (informe_id) where informe_id is not null;

create table alertas_de_medida (
  id text primary key check (id ~ '^alm_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  medida_id text not null,
  avisado_en timestamptz not null default now(),
  conservar_hasta date not null,
  constraint alerta_de_la_medida foreign key (medida_id, suceso_id) references medidas_del_suceso (id, suceso_id),
  constraint una_alerta_por_medida unique (medida_id)
);

alter table sucesos
  add column cerrado_en timestamptz,
  add column cerrado_por text check (btrim(cerrado_por) <> ''),
  add constraint cerrado_con_hora
    check ((estado = 'cerrado') = (cerrado_en is not null) and (cerrado_en is null) = (cerrado_por is null));

-- REQ-SUC-009: un informe firmado no cambia; firmarlo exige causas y medidas o el fundamento de por qué no hacen falta.
create function sucesos.informe_de_investigacion_firmado() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and old.firmado_en is not null
      and (to_jsonb(new) - 'conservar_hasta') is distinct from (to_jsonb(old) - 'conservar_hasta') then
    raise exception 'sucesos.%: el informe de investigación está firmado y no se modifica', tg_table_name
      using errcode = 'insufficient_privilege',
            hint = 'Técnico 8.3.4: lo firmado se conserva como se firmó';
  end if;
  if new.firmado_en is not null and (tg_op = 'INSERT' or old.firmado_en is null)
      and new.fundamento_sin_medidas is null
      and not exists (select 1 from sucesos.medidas_del_suceso m where m.informe_id = new.id) then
    raise exception 'sucesos.%: el informe se firma con medidas correctivas o con el fundamento de que no hacen falta',
        tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger informe_de_investigacion_firmado before insert or update on informes_de_investigacion
  for each row execute function sucesos.informe_de_investigacion_firmado();

-- REQ-SUC-013: lo pedido en la medida no cambia, el estado solo avanza y cada paso queda con su hora una sola vez;
-- «cumplida» exige evidencia adjunta. Una medida de la investigación no se suma a un informe ya firmado.
create function sucesos.medida_avanza() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.informe_id is not null and exists (
        select 1 from sucesos.informes_de_investigacion i where i.id = new.informe_id and i.firmado_en is not null) then
      raise exception 'sucesos.%: el informe de investigación ya está firmado y no suma medidas', tg_table_name
        using errcode = 'insufficient_privilege';
    end if;
    if new.estado <> 'pendiente' then
      raise exception 'sucesos.%: una medida nace pendiente', tg_table_name using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if (new.origen, new.autoridad, new.descripcion, new.responsable, new.vence, new.informe_id, new.registrado_por,
        new.registrado_en)
      is distinct from (old.origen, old.autoridad, old.descripcion, old.responsable, old.vence, old.informe_id,
        old.registrado_por, old.registrado_en)
    or (old.cumplida_en is not null and new.cumplida_en is distinct from old.cumplida_en)
    or (old.verificada_en is not null and new.verificada_en is distinct from old.verificada_en)
    or (old.evaluacion_de_eficacia is not null and new.evaluacion_de_eficacia is distinct from old.evaluacion_de_eficacia)
    or (old.estado = 'cumplida' and new.estado = 'pendiente')
    or (old.estado = 'verificada' and new.estado <> 'verificada') then
    raise exception 'sucesos.%: lo pedido en la medida no cambia y su estado solo avanza', tg_table_name
      using errcode = 'insufficient_privilege',
            hint = 'Técnico 8.3.5: una medida que no resultó eficaz no se reescribe; se registra otra';
  end if;
  if new.estado <> 'pendiente' and old.estado = 'pendiente' and not exists (
      select 1 from sucesos.evidencias_del_suceso e where e.medida_id = new.id) then
    raise exception 'sucesos.%: la medida no pasa a cumplida sin evidencia adjunta', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger medida_avanza before insert or update on medidas_del_suceso
  for each row execute function sucesos.medida_avanza();

-- Técnico 8.3: un suceso cerrado no cambia más; solo se extiende su conservación.
create function sucesos.suceso_cerrado_inmutable() returns trigger
language plpgsql as $$
begin
  if old.estado = 'cerrado'
      and (to_jsonb(new) - 'conservar_hasta') is distinct from (to_jsonb(old) - 'conservar_hasta') then
    raise exception 'sucesos.%: el suceso está cerrado y no se modifica', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger suceso_cerrado_inmutable before update on sucesos
  for each row execute function sucesos.suceso_cerrado_inmutable();

do $$
declare
  tabla text;
begin
  foreach tabla in array array['informes_de_investigacion', 'alertas_de_medida'] loop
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
end;
$$;

create trigger rechazar_cambio before update on alertas_de_medida
  for each row execute function sucesos.rechazar_cambio();
