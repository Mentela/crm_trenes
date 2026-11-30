-- Avisos derivados con su constancia, validación de la difusión, contactos de emergencia por jurisdicción, recursos de
-- auxilio y alertas de los relojes de 24 h del suceso (T1-27; REQ-SUC-003, REQ-SUC-006, REQ-SUC-023 y REQ-SUC-025).
--
-- - `avisos_del_suceso` (0002): el caso de uso guarda solo avisos enviados, con destinatario, canal, hora y huella
--   SHA-256 del texto (el texto no se guarda). Es inalterable: corregir es registrar otro aviso.
-- - `validaciones_de_difusion`: SO-001 IV.3.1.3 y IV.3.1.4. La validación de Seguridad Operacional de un texto (por su
--   huella) para un destino externo que no es una autoridad; el aviso a ese destino la cita y tiene que coincidir.
-- - `contactos_de_emergencia` y `recursos_de_auxilio`: técnico 8.1.7 inc. 4 y 5; SO-001 IV.3.3; SO-PE-001 V.1.1.1 y
--   V.1.3. Datos maestros de la empresa por línea y ramal (el alcance los filtra); los de emergencias llevan la
--   jurisdicción (provincia y, si hace falta, departamento y municipio) que se cruza con la de `ConsultasDeRed`.
-- - `alertas_de_reloj_del_suceso`: el aviso de las 18 h y el de vencido de cada reloj de 24 h, una sola vez por reloj y
--   estado (la tarea del worker es idempotente).

create table validaciones_de_difusion (
  id text primary key check (id ~ '^vdi_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  destino text not null check (destino ~ '^[a-z][a-z_]*$'),
  -- SHA-256 del texto validado: el aviso tiene que llevar exactamente ese texto.
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  validado_por text not null check (btrim(validado_por) <> ''),
  validado_en timestamptz not null default now(),
  conservar_hasta date not null,
  constraint validacion_del_suceso unique (id, suceso_id)
);

create index validaciones_de_difusion_por_suceso on validaciones_de_difusion (suceso_id);

-- Si el destino exige validación, el aviso la cita (del mismo suceso). La constancia (destinatario, canal, hora y
-- huella) la exige el caso de uso: la tabla de 0002 admite el aviso todavía no enviado.
alter table avisos_del_suceso
  add column validacion_id text,
  add constraint validacion_del_mismo_suceso foreign key (validacion_id, suceso_id)
    references validaciones_de_difusion (id, suceso_id);

create table contactos_de_emergencia (
  id text primary key check (id ~ '^cem_[0-9a-f-]{36}$'),
  empresa_id text not null check (btrim(empresa_id) <> ''),
  linea text not null check (btrim(linea) <> ''),
  ramal text not null check (btrim(ramal) <> ''),
  tipo text not null check (tipo in ('policia', 'bomberos', 'emergencias_medicas', 'defensa_civil',
    'centro_de_control', 'guardia_legal')),
  -- El servicio u oficina (comisaría, cuartel, guardia): un contacto institucional, nunca el de una persona.
  denominacion text not null check (btrim(denominacion) <> '' and length(denominacion) <= 200),
  telefono text not null check (btrim(telefono) <> '' and length(telefono) <= 60),
  canal_alternativo text check (canal_alternativo is null or length(canal_alternativo) <= 200),
  -- Código ISO 3166-2 de la provincia (el de red ferroviaria); departamento y municipio, si el contacto es de uno solo.
  provincia text check (provincia ~ '^AR-[A-Z]$'),
  departamento text check (departamento is null or btrim(departamento) <> ''),
  municipio text check (municipio is null or btrim(municipio) <> ''),
  activo boolean not null default true,
  version integer not null default 1,
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  -- Los servicios de emergencias son de una jurisdicción; el centro de control y la guardia legal, del ramal.
  constraint emergencias_con_jurisdiccion check (
    tipo in ('centro_de_control', 'guardia_legal') or provincia is not null),
  constraint jurisdiccion_solo_de_emergencias check (
    tipo not in ('centro_de_control', 'guardia_legal') or (provincia is null and departamento is null
      and municipio is null))
);

create index contactos_de_emergencia_por_alcance on contactos_de_emergencia (empresa_id, linea, ramal);

create table recursos_de_auxilio (
  id text primary key check (id ~ '^rau_[0-9a-f-]{36}$'),
  empresa_id text not null check (btrim(empresa_id) <> ''),
  linea text not null check (btrim(linea) <> ''),
  ramal text not null check (btrim(ramal) <> ''),
  tipo text not null check (tipo in ('grua', 'equipo_de_rescate', 'brigada', 'comunicaciones', 'senalamiento',
    'vehiculo', 'otro')),
  descripcion text not null check (btrim(descripcion) <> '' and length(descripcion) <= 400),
  -- Dónde está el recurso: su base (estación, depósito, patio) y el km de esa base sobre el ramal.
  base text not null check (btrim(base) <> '' and length(base) <= 200),
  base_km numeric(10, 3) not null check (base_km >= 0),
  estado text not null check (estado in ('disponible', 'en_uso', 'fuera_de_servicio')),
  version integer not null default 1,
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create index recursos_de_auxilio_por_alcance on recursos_de_auxilio (empresa_id, linea, ramal);

create table alertas_de_reloj_del_suceso (
  id text primary key check (id ~ '^arl_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  reloj_id text not null references relojes_del_suceso (id),
  estado text not null check (estado in ('por_vencer', 'vencido')),
  avisado_en timestamptz not null default now(),
  conservar_hasta date not null,
  constraint una_alerta_por_estado unique (reloj_id, estado)
);

create index relojes_del_suceso_de_24_horas on relojes_del_suceso (vence)
  where cumplido_en is null and descartado_en is null
    and tipo in ('restitucion', 'restablecimiento', 'hecho_relevante');

do $$
declare
  tabla text;
begin
  foreach tabla in array array['validaciones_de_difusion', 'contactos_de_emergencia', 'recursos_de_auxilio',
      'alertas_de_reloj_del_suceso'] loop
    execute format('create trigger rechazar_borrado before delete on sucesos.%I
      for each row execute function sucesos.rechazar_borrado()', tabla);
    execute format('create trigger rechazar_truncate before truncate on sucesos.%I
      for each statement execute function sucesos.rechazar_borrado()', tabla);
    execute format('create trigger conservacion_no_se_acorta before update of conservar_hasta on sucesos.%I
      for each row execute function sucesos.conservacion_no_se_acorta()', tabla);
    perform plataforma.otorgar_a_app(format('sucesos.%I', tabla)::regclass, array['select', 'insert', 'update']);
  end loop;
  -- Lo que constata (la validación y la alerta) no se modifica.
  foreach tabla in array array['validaciones_de_difusion', 'alertas_de_reloj_del_suceso'] loop
    execute format('create trigger rechazar_cambio before update on sucesos.%I
      for each row execute function sucesos.rechazar_cambio()', tabla);
  end loop;
  -- El aviso enviado tampoco. Se llama así para dispararse después de `conservacion_no_se_acorta` y
  -- `suceso_inmutable` (los triggers corren por orden alfabético), que dan el motivo más preciso.
  execute 'create trigger valor_enviado_inalterable before update on sucesos.avisos_del_suceso
    for each row execute function sucesos.rechazar_cambio()';
  -- Los datos maestros se editan, pero nunca cambian de empresa (contrato 7.2.10.2).
  foreach tabla in array array['contactos_de_emergencia', 'recursos_de_auxilio'] loop
    execute format('create trigger empresa_inmutable before update of empresa_id on sucesos.%I
      for each row execute function sucesos.empresa_inmutable()', tabla);
  end loop;
end;
$$;
