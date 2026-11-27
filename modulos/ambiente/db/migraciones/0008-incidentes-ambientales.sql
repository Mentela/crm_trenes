-- Incidentes ambientales que nacen de los sucesos (REQ-AMB-010; técnico 2.1.1.1 inc. 5; SO-001 III.1.3; Disposiciones de
-- Seguridad Operativa X.3.5; contrato 8.9.3 inc. 7): un incendio, un derrame o un daño ambiental registrado en sucesos
-- abre uno, con la evaluación del impacto, las medidas de contención con su evidencia, el aviso del derrame a Seguridad
-- del Trabajo y el cierre con evidencia o fundamento.
--
-- Multiempresa (contrato 7.2.10.2): cada registro lleva `empresa_id` (el incidente, también `linea` y `ramal`), con
-- índice; la empresa no cambia nunca. La empresa, la línea y el ramal salen del evento del suceso. Conservación
-- (REQ-AMB-021, contrato 24.3.3): ni DELETE ni TRUNCATE, y `conservar_hasta`.

create table incidentes_ambientales (
  id text primary key check (id ~ '^iam_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km numeric(9, 3) not null check (km >= 0),
  -- Un incidente por suceso: el handler es idempotente aunque el evento llegue dos veces o lleguen el alta y sus cambios.
  -- Sin clave foránea: el suceso es de otro esquema (ADR 0001).
  suceso_id text not null unique check (btrim(suceso_id) <> ''),
  suceso_numero text not null check (btrim(suceso_numero) <> ''),
  hora_suceso timestamptz not null,
  -- Por qué se abrió: solo crecen (un origen nunca se pierde).
  origenes text[] not null check (
    cardinality(origenes) >= 1
    and origenes <@ array['incendio', 'derrame', 'dano_ambiental', 'incendio_o_derrame']
  ),
  estado text not null default 'abierto' check (estado in ('abierto', 'cerrado')),
  -- La evaluación del impacto: completa o ausente.
  impacto_magnitud text check (impacto_magnitud in ('baja', 'media', 'alta')),
  impacto_componentes text[] check (
    impacto_componentes <@ array['suelo', 'agua', 'aire', 'flora_y_fauna', 'comunidad', 'patrimonio']
  ),
  impacto_descripcion text check (
    impacto_descripcion is null or (btrim(impacto_descripcion) <> '' and length(impacto_descripcion) <= 4000)
  ),
  evaluado_por text,
  evaluado_en timestamptz,
  -- El cierre: quién, cuándo y, sin medidas, el fundamento de que no hacían falta.
  fundamento_cierre text check (
    fundamento_cierre is null or (btrim(fundamento_cierre) <> '' and length(fundamento_cierre) <= 4000)
  ),
  cerrado_por text,
  cerrado_en timestamptz,
  -- Hora del último evento del suceso que se aplicó: uno más viejo que llega tarde no pisa la ubicación.
  suceso_actualizado_en timestamptz not null,
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  abierto_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint evaluacion_completa check (
    (impacto_magnitud is null) = (impacto_componentes is null)
    and (impacto_magnitud is null) = (impacto_descripcion is null)
    and (impacto_magnitud is null) = (evaluado_por is null)
    and (impacto_magnitud is null) = (evaluado_en is null)
    and (impacto_componentes is null or cardinality(impacto_componentes) >= 1)
  ),
  constraint cierre_completo check (
    (estado = 'cerrado') = (cerrado_en is not null)
    and (cerrado_en is null) = (cerrado_por is null)
    and (estado = 'cerrado' or fundamento_cierre is null)
  )
);

create index incidentes_ambientales_por_alcance on incidentes_ambientales (empresa_id, linea, ramal);
create index incidentes_ambientales_abiertos on incidentes_ambientales (estado) where estado = 'abierto';

-- Medidas de contención: lo que se hizo, quién y cuándo, con su evidencia.
create table medidas_contencion (
  id text primary key check (id ~ '^mco_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  incidente_id text not null references incidentes_ambientales (id),
  descripcion text not null check (btrim(descripcion) <> '' and length(descripcion) <= 4000),
  responsable text not null check (btrim(responsable) <> '' and length(responsable) <= 200),
  aplicada_el date not null,
  registrada_por text not null,
  conservar_hasta date not null,
  registrada_en timestamptz not null default now()
);

create index medidas_contencion_por_empresa on medidas_contencion (empresa_id);
create index medidas_contencion_por_incidente on medidas_contencion (incidente_id, registrada_en);

create table evidencias_medida_contencion (
  id text primary key check (id ~ '^emc_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  medida_id text not null references medidas_contencion (id),
  orden integer not null check (orden >= 0),
  descripcion text check (descripcion is null or length(descripcion) <= 4000),
  clave text not null,
  version_archivo text not null,
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  tipo text not null,
  tamano bigint not null check (tamano > 0),
  conservar_hasta date not null,
  subida_en timestamptz not null default now()
);

create index evidencias_medida_contencion_por_empresa on evidencias_medida_contencion (empresa_id);
create index evidencias_medida_contencion_por_medida on evidencias_medida_contencion (medida_id, orden);

-- Disposiciones de Seguridad Operativa X.3.5: el aviso del derrame a Seguridad del Trabajo, uno por incidente, con su
-- hora y su constancia (y, si lo hay, el documento que la respalda, con su huella).
create table avisos_seguridad_trabajo (
  id text primary key check (id ~ '^ast_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  incidente_id text not null unique references incidentes_ambientales (id),
  avisado_en timestamptz not null,
  destinatario text not null check (btrim(destinatario) <> '' and length(destinatario) <= 200),
  medio text not null check (medio in ('telefono', 'correo', 'radio', 'nota', 'presencial')),
  constancia text not null check (btrim(constancia) <> '' and length(constancia) <= 1000),
  documento_clave text,
  documento_version text,
  documento_huella text check (documento_huella ~ '^[0-9a-f]{64}$'),
  documento_tipo text,
  documento_tamano bigint check (documento_tamano > 0),
  registrado_por text not null,
  conservar_hasta date not null,
  registrado_en timestamptz not null default now(),
  constraint documento_completo check (
    (documento_clave is null) = (documento_version is null)
    and (documento_clave is null) = (documento_huella is null)
    and (documento_clave is null) = (documento_tipo is null)
    and (documento_clave is null) = (documento_tamano is null)
  )
);

create index avisos_seguridad_trabajo_por_empresa on avisos_seguridad_trabajo (empresa_id);

-- REQ-AMB-010: lo que vino del suceso no cambia salvo la ubicación, los orígenes solo crecen, lo cerrado no cambia, y no
-- hay «cerrado» sin la evaluación, sin la evidencia de cada medida o el fundamento de que no hacían falta, ni (con
-- derrame) sin el aviso a Seguridad del Trabajo.
create function ambiente.incidente_ambiental_con_respaldo() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    if old.estado = 'cerrado' then
      raise exception 'ambiente.%: un incidente ambiental cerrado no cambia', tg_table_name
        using errcode = 'insufficient_privilege',
              hint = 'Cerrado con su evidencia o su fundamento (REQ-AMB-010)';
    end if;
    if (new.suceso_id, new.suceso_numero, new.hora_suceso, new.abierto_en)
       is distinct from (old.suceso_id, old.suceso_numero, old.hora_suceso, old.abierto_en) then
      raise exception 'ambiente.%: lo que vino del suceso no cambia', tg_table_name
        using errcode = 'insufficient_privilege';
    end if;
    if not (old.origenes <@ new.origenes) then
      raise exception 'ambiente.%: un origen del incidente no se pierde', tg_table_name
        using errcode = 'insufficient_privilege';
    end if;
  end if;
  if new.estado = 'cerrado' then
    if new.impacto_magnitud is null then
      raise exception 'ambiente.%: no se cierra sin la evaluación del impacto', tg_table_name
        using errcode = 'check_violation';
    end if;
    if exists (
         select 1 from ambiente.medidas_contencion m
          where m.incidente_id = new.id
            and not exists (select 1 from ambiente.evidencias_medida_contencion e where e.medida_id = m.id)) then
      raise exception 'ambiente.%: no se cierra con una medida sin evidencia', tg_table_name
        using errcode = 'check_violation';
    end if;
    if new.fundamento_cierre is null
       and not exists (select 1 from ambiente.medidas_contencion m where m.incidente_id = new.id) then
      raise exception 'ambiente.%: no se cierra sin medidas ni el fundamento de que no hacían falta', tg_table_name
        using errcode = 'check_violation';
    end if;
    if 'derrame' = any(new.origenes)
       and not exists (select 1 from ambiente.avisos_seguridad_trabajo a where a.incidente_id = new.id) then
      raise exception 'ambiente.%: un derrame no se cierra sin el aviso a Seguridad del Trabajo', tg_table_name
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

create trigger rechazar_borrado before delete on incidentes_ambientales
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on incidentes_ambientales
  for each statement execute function ambiente.rechazar_borrado();
create trigger empresa_inmutable before update on incidentes_ambientales
  for each row execute function ambiente.empresa_inmutable();
create trigger incidente_ambiental_con_respaldo before insert or update on incidentes_ambientales
  for each row execute function ambiente.incidente_ambiental_con_respaldo();

create trigger rechazar_borrado before delete on medidas_contencion
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on medidas_contencion
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on medidas_contencion
  for each row execute function ambiente.rechazar_modificacion();

create trigger rechazar_borrado before delete on evidencias_medida_contencion
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on evidencias_medida_contencion
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on evidencias_medida_contencion
  for each row execute function ambiente.rechazar_modificacion();

create trigger rechazar_borrado before delete on avisos_seguridad_trabajo
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on avisos_seguridad_trabajo
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on avisos_seguridad_trabajo
  for each row execute function ambiente.rechazar_modificacion();

-- La aplicación (crm_app, ADR 0011) lee, agrega y edita incidentes; las medidas, su evidencia y los avisos solo se leen y
-- se agregan.
select plataforma.otorgar_a_app('incidentes_ambientales', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('medidas_contencion', array['select', 'insert']);
select plataforma.otorgar_a_app('evidencias_medida_contencion', array['select', 'insert']);
select plataforma.otorgar_a_app('avisos_seguridad_trabajo', array['select', 'insert']);
