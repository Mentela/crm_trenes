-- Residuos y materiales hasta su disposición final (REQ-AMB-011; técnico 21.4.1 y 21.4.2, 25.2.10.17, 25.3.14 y
-- 25.3.26.1) y gestión social: reuniones, convenios y permisos de paso con su documento, y reclamos de la comunidad con
-- su respuesta (REQ-AMB-012; contrato 19.1.1, 19.3.1 y 19.6.8; normas de desempeño de la IFC, 1.1.1.151). Más los avisos
-- del reclamo sin respuesta que deja la tarea programada `ambiente.reclamo-sin-respuesta`; el vencimiento de los
-- convenios y permisos de paso lo avisa `ambiente.vencimiento-de-documentos` en `avisos_vencimiento`.
--
-- Multiempresa (contrato 7.2.10.2): cada registro lleva `empresa_id`, `linea` y `ramal`, con índice; la empresa no
-- cambia nunca. Conservación (REQ-AMB-021, contrato 24.3.3): ni DELETE ni TRUNCATE, y `conservar_hasta`.

-- Catálogo de tipos de residuo con su marca de peligroso. Un tipo nuevo se agrega con una migración; cada retiro guarda
-- la marca del momento. Qué tipos son peligrosos es lectura propia del pliego, que no cita la ley de residuos peligrosos
-- (Interpretación: validar con el asesor).
create table tipos_residuo (
  codigo text primary key check (codigo ~ '^[a-z][a-z_]*$'),
  nombre text not null check (btrim(nombre) <> ''),
  peligroso boolean not null,
  -- El orden en que se muestra.
  orden integer not null check (orden >= 0)
);

insert into tipos_residuo (codigo, nombre, peligroso, orden) values
  ('chatarra', 'Chatarra', false, 0),
  ('postes_en_desuso', 'Postes en desuso', false, 1),
  ('durmientes_de_hormigon', 'Durmientes de hormigón', false, 2),
  ('durmientes_de_madera_tratada', 'Durmientes de madera tratada', true, 3),
  ('residuos_de_soldadura', 'Residuos de soldadura', true, 4),
  ('derivados_del_petroleo', 'Derivados del petróleo (aceites, combustibles, grasas)', true, 5),
  ('suelo_contaminado', 'Suelo contaminado', true, 6),
  ('escombros_de_demolicion', 'Escombros de demolición', false, 7),
  ('restos_de_desbosque', 'Restos de desbosque y limpieza', false, 8),
  ('otros_peligrosos', 'Otros residuos peligrosos', true, 9),
  ('otros_no_peligrosos', 'Otros residuos no peligrosos', false, 10);

create table retiros_residuos (
  id text primary key check (id ~ '^rre_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km numeric(9, 3) not null check (km >= 0),
  -- La obra o actividad que generó el residuo.
  obra text not null check (btrim(obra) <> '' and length(obra) <= 200),
  tipo text not null references tipos_residuo (codigo),
  -- La marca de peligroso del catálogo al registrar el retiro.
  peligroso boolean not null,
  cantidad numeric(14, 3) not null check (cantidad > 0),
  unidad text not null check (unidad in ('kg', 't', 'm3', 'l', 'unidad')),
  retirado_el date not null,
  transportista text not null check (btrim(transportista) <> '' and length(transportista) <= 200),
  destino text not null check (btrim(destino) <> '' and length(destino) <= 200),
  manifiesto text check (manifiesto is null or (btrim(manifiesto) <> '' and length(manifiesto) <= 100)),
  estado text not null default 'abierto' check (estado in ('abierto', 'cerrado')),
  -- La disposición final: solo la tiene un retiro cerrado, y siempre completa.
  dispuesto_el date,
  cerrado_por text,
  cerrado_en timestamptz,
  -- El certificado de disposición final, con su huella: obligatorio para cerrar un retiro peligroso.
  certificado_clave text,
  certificado_version text,
  certificado_huella text check (certificado_huella ~ '^[0-9a-f]{64}$'),
  certificado_tipo text,
  certificado_tamano bigint check (certificado_tamano > 0),
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint cierre_completo check (
    (estado = 'cerrado') = (dispuesto_el is not null)
    and (dispuesto_el is null) = (cerrado_por is null)
    and (dispuesto_el is null) = (cerrado_en is null)
    and (dispuesto_el is null or dispuesto_el >= retirado_el)
  ),
  constraint certificado_completo check (
    (certificado_clave is null) = (certificado_version is null)
    and (certificado_clave is null) = (certificado_huella is null)
    and (certificado_clave is null) = (certificado_tipo is null)
    and (certificado_clave is null) = (certificado_tamano is null)
    and (certificado_clave is null or estado = 'cerrado')
  ),
  -- Técnico 21.4.2 y 25.3.14: un retiro de residuo peligroso no se cierra sin el certificado de disposición final.
  constraint peligroso_cerrado_con_certificado check (
    estado = 'abierto' or not peligroso or certificado_huella is not null
  )
);

create index retiros_residuos_por_alcance on retiros_residuos (empresa_id, linea, ramal);
create index retiros_residuos_por_fecha on retiros_residuos (empresa_id, retirado_el);
create index retiros_residuos_por_tipo on retiros_residuos (tipo);

-- Reuniones, convenios y permisos de paso (contrato 19.6.8), con su documento con huella.
create table registros_sociales (
  id text primary key check (id ~ '^rgs_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km numeric(9, 3) not null check (km >= 0),
  clase text not null check (clase in ('reunion', 'convenio', 'permiso_de_paso')),
  fecha date not null,
  partes text[] not null check (cardinality(partes) between 1 and 30),
  asunto text not null check (btrim(asunto) <> '' and length(asunto) <= 4000),
  -- Solo un convenio o un permiso de paso vence, después de su firma.
  vence_el date,
  aviso_dias_antes integer not null check (aviso_dias_antes between 0 and 365),
  documento_clase text not null check (documento_clase in ('acta', 'minuta', 'convenio', 'permiso')),
  documento_clave text not null,
  documento_version text not null,
  documento_huella text not null check (documento_huella ~ '^[0-9a-f]{64}$'),
  documento_tipo text not null,
  documento_tamano bigint not null check (documento_tamano > 0),
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint vence_solo_convenio_o_permiso check (vence_el is null or clase <> 'reunion'),
  constraint vence_despues_de_la_firma check (vence_el is null or vence_el > fecha),
  constraint documento_de_la_clase check (
    (clase = 'reunion' and documento_clase in ('acta', 'minuta'))
    or (clase = 'convenio' and documento_clase = 'convenio')
    or (clase = 'permiso_de_paso' and documento_clase in ('permiso', 'convenio'))
  )
);

create index registros_sociales_por_alcance on registros_sociales (empresa_id, linea, ramal);
create index registros_sociales_por_vencimiento on registros_sociales (vence_el) where vence_el is not null;

-- Reclamos de la comunidad: el plazo de respuesta queda fijado al recibirlo (el configurado en ese momento).
create table reclamos_comunidad (
  id text primary key check (id ~ '^rcl_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km numeric(9, 3) not null check (km >= 0),
  recibido_el date not null,
  reclamante text not null check (btrim(reclamante) <> '' and length(reclamante) <= 200),
  contacto text check (contacto is null or (btrim(contacto) <> '' and length(contacto) <= 200)),
  canal text not null check (canal in ('presencial', 'telefono', 'correo', 'nota', 'redes_sociales', 'otro')),
  descripcion text not null check (btrim(descripcion) <> '' and length(descripcion) <= 4000),
  plazo_dias integer not null check (plazo_dias between 1 and 365),
  responder_antes_del date not null,
  estado text not null default 'recibido' check (estado in ('recibido', 'en_tratamiento', 'respondido', 'cerrado')),
  -- La respuesta fechada: solo la tiene un reclamo respondido o cerrado, y siempre completa.
  respuesta text check (respuesta is null or (btrim(respuesta) <> '' and length(respuesta) <= 4000)),
  respondido_el date,
  respondido_por text,
  respondido_en timestamptz,
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint plazo_desde_la_recepcion check (responder_antes_del = recibido_el + plazo_dias),
  constraint respuesta_completa check (
    (estado in ('respondido', 'cerrado')) = (respuesta is not null)
    and (respuesta is null) = (respondido_el is null)
    and (respuesta is null) = (respondido_por is null)
    and (respuesta is null) = (respondido_en is null)
    and (respondido_el is null or respondido_el >= recibido_el)
  )
);

create index reclamos_comunidad_por_alcance on reclamos_comunidad (empresa_id, linea, ramal);
create index reclamos_comunidad_sin_respuesta on reclamos_comunidad (responder_antes_del)
  where estado in ('recibido', 'en_tratamiento');

-- Un aviso por reclamo y plazo: la tarea es idempotente aunque corra muchas veces.
create table avisos_reclamo (
  id text primary key check (id ~ '^arc_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null,
  ramal text not null,
  reclamo_id text not null references reclamos_comunidad (id),
  responder_antes_del date not null,
  avisado_en timestamptz not null default now(),
  conservar_hasta date not null,
  constraint un_aviso_por_reclamo_y_plazo unique (reclamo_id, responder_antes_del)
);

create index avisos_reclamo_por_alcance on avisos_reclamo (empresa_id, linea, ramal);

-- El vencimiento de los convenios y permisos de paso se avisa con los demás documentos (REQ-AMB-012).
alter table avisos_vencimiento drop constraint avisos_vencimiento_clase_check;
alter table avisos_vencimiento add constraint avisos_vencimiento_clase_check
  check (clase in ('licencia', 'documento_legajo', 'registro_social'));

-- Lo dispuesto no cambia: un retiro cerrado queda como se cerró. Su tipo, su marca de peligroso y su certificado solo
-- cambian mientras está abierto (el certificado, solo al cerrarlo).
create function ambiente.retiro_cerrado_inmutable() returns trigger
language plpgsql as $$
begin
  if old.estado = 'cerrado' and to_jsonb(new) is distinct from to_jsonb(old) then
    raise exception 'ambiente.%: un retiro con disposición final no cambia', tg_table_name
      using errcode = 'insufficient_privilege',
            hint = 'Cerrado con su disposición final (técnico 21.4.2)';
  end if;
  return new;
end;
$$;

-- La clase de un registro social no cambia: una reunión no se convierte en convenio.
create function ambiente.clase_social_inmutable() returns trigger
language plpgsql as $$
begin
  if new.clase is distinct from old.clase or new.documento_clase is distinct from old.documento_clase then
    raise exception 'ambiente.%: la clase de un registro social no cambia', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

-- La recepción, el plazo y la respuesta de un reclamo no se corrigen, y lo cerrado no vuelve.
create function ambiente.reclamo_inmutable() returns trigger
language plpgsql as $$
begin
  if (new.recibido_el, new.plazo_dias, new.responder_antes_del) is distinct from
     (old.recibido_el, old.plazo_dias, old.responder_antes_del)
     or (old.respuesta is not null and (new.respuesta, new.respondido_el, new.respondido_por, new.respondido_en)
         is distinct from (old.respuesta, old.respondido_el, old.respondido_por, old.respondido_en))
     or (old.estado = 'cerrado' and to_jsonb(new) is distinct from to_jsonb(old)) then
    raise exception 'ambiente.%: la recepción, el plazo y la respuesta de un reclamo no cambian', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger rechazar_borrado before delete on tipos_residuo
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on tipos_residuo
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on tipos_residuo
  for each row execute function ambiente.rechazar_modificacion();

create trigger rechazar_borrado before delete on retiros_residuos
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on retiros_residuos
  for each statement execute function ambiente.rechazar_borrado();
create trigger empresa_inmutable before update on retiros_residuos
  for each row execute function ambiente.empresa_inmutable();
create trigger retiro_cerrado_inmutable before update on retiros_residuos
  for each row execute function ambiente.retiro_cerrado_inmutable();

create trigger rechazar_borrado before delete on registros_sociales
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on registros_sociales
  for each statement execute function ambiente.rechazar_borrado();
create trigger empresa_inmutable before update on registros_sociales
  for each row execute function ambiente.empresa_inmutable();
create trigger documento_inmutable before update on registros_sociales
  for each row execute function ambiente.documento_inmutable();
create trigger clase_social_inmutable before update on registros_sociales
  for each row execute function ambiente.clase_social_inmutable();

create trigger rechazar_borrado before delete on reclamos_comunidad
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on reclamos_comunidad
  for each statement execute function ambiente.rechazar_borrado();
create trigger empresa_inmutable before update on reclamos_comunidad
  for each row execute function ambiente.empresa_inmutable();
create trigger reclamo_inmutable before update on reclamos_comunidad
  for each row execute function ambiente.reclamo_inmutable();

create trigger rechazar_borrado before delete on avisos_reclamo
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on avisos_reclamo
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on avisos_reclamo
  for each row execute function ambiente.rechazar_modificacion();

-- La aplicación (crm_app, ADR 0011) lee el catálogo; lee, agrega y edita retiros, registros sociales y reclamos; los
-- avisos solo se leen y se agregan.
select plataforma.otorgar_a_app('tipos_residuo', array['select']);
select plataforma.otorgar_a_app('retiros_residuos', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('registros_sociales', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('reclamos_comunidad', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('avisos_reclamo', array['select', 'insert']);
