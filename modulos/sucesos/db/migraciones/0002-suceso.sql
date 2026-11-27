-- El suceso y lo que cuelga de él: personas (datos reservados), relojes, avisos y comunicaciones (T1-21). Traído del
-- schema.sql de la demo (SQLite) a PostgreSQL; los casos de uso que escriben son de T1-22 y siguientes.
--
-- Ubicación: ramal y km, nunca solo un texto (las coordenadas se derivan de `plataforma/red`).
--
-- Multiempresa (contrato 7.2.10.2): el suceso lleva `empresa_id`, `linea` y `ramal`, con índice, y la autorización
-- por recurso filtra por los tres. Las tablas que cuelgan de él guardan solo el id del suceso y se autorizan a través
-- de él: no repiten empresa, línea ni ramal, y una fila nunca se pasa a otro suceso.
--
-- Conservación (REQ-SUC-016; técnico 8.4.1.1, contrato 7.6.5.2 y 24.3.3): ninguna tabla admite DELETE ni TRUNCATE
-- (`sucesos.rechazar_borrado()`, migración 0001), cada fila lleva `conservar_hasta` (fin de la concesión más 10 años,
-- configurable: `dominio/conservacion.ts`) y esa fecha se puede extender pero nunca acortar.
--
-- Datos personales reservados (Ley 25.326): nombres, documentos, legajos, contactos y lesiones de conductores,
-- testigos, víctimas y personal van solo en `personas_del_suceso`, marcada `reservado` para la exportación
-- (`@crm/db`, T1-56). El suceso guarda las víctimas como cantidades.

create table sucesos (
  id text primary key check (id ~ '^suc_[0-9a-f-]{36}$'),
  -- Número visible del suceso (boletín, parte); lo asigna el alta (T1-22).
  numero text not null check (btrim(numero) <> '' and length(numero) <= 40),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km numeric(9, 3) not null check (km >= 0),
  estado text not null default 'registrado'
    check (estado in ('registrado', 'informado', 'normalizado', 'en_investigacion', 'cerrado')),
  -- Técnico 2.1.1.1 y 2.1.1.9; SO-001 III.1 y III.2 (`dominio/catalogos.ts`).
  clase text not null check (clase in ('accidente', 'incidente')),
  categoria text not null check (categoria in ('colision', 'semicolision', 'descarrilamiento', 'suicida',
    'incendio_derrame', 'danos_humanos', 'otros', 'incidencia')),
  subtipo text,
  gravedad text not null
    check (gravedad in ('accidente_grave', 'accidente_leve', 'incidente_grave', 'incidente')),
  registro text not null check (registro in ('accidentes', 'incidencias', 'sgso')),
  hora_suceso timestamptz not null,
  hora_conocimiento timestamptz not null,
  con_terceros boolean not null,
  -- SO-001 III.1.3: cantidades, nunca identidades (esas van en personas_del_suceso).
  victimas_fatales integer not null default 0 check (victimas_fatales >= 0),
  heridos_graves integer not null default 0 check (heridos_graves >= 0),
  heridos_leves integer not null default 0 check (heridos_leves >= 0),
  interrumpe boolean not null,
  -- Once datos mínimos del aviso inicial (técnico anexo 1; `dominio/avisoInicial.ts`), salvo el conductor y el jefe
  -- de tren, que son datos personales. Null mientras no se sepa.
  afecta_via_principal boolean,
  tren text,
  locomotora text,
  origen text,
  destino text,
  magnitud jsonb,
  danos_via_m numeric(9, 1) check (danos_via_m >= 0),
  clima text,
  acceso_vehicular boolean,
  otros_datos text check (length(otros_datos) <= 4000),
  -- Datos que «no aplican», cada uno con su fundamento: [{ "dato": …, "fundamento": … }].
  no_aplica jsonb not null default '[]' check (jsonb_typeof(no_aplica) = 'array'),
  -- Contrato 24.3.1: motivos de hecho relevante sugeridos y, si se descartó, el fundamento.
  motivos_de_hecho_relevante text[] not null default '{}',
  descarte_de_hecho_relevante text,
  inicio_trabajos timestamptz,
  normalizado_en timestamptz,
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint numero_unico_por_empresa unique (empresa_id, numero),
  constraint conocimiento_despues_del_suceso check (hora_conocimiento >= hora_suceso),
  constraint descarte_con_fundamento
    check (descarte_de_hecho_relevante is null or btrim(descarte_de_hecho_relevante) <> '')
);

create index sucesos_por_alcance on sucesos (empresa_id, linea, ramal);
create index sucesos_por_ubicacion on sucesos (ramal, km);
create index sucesos_por_hora on sucesos (empresa_id, hora_suceso desc);

-- Datos personales reservados del suceso (Ley 25.326): conductor, jefe de tren, testigos, víctimas y personal.
create table personas_del_suceso (
  id text primary key check (id ~ '^per_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  rol text not null check (rol in ('conductor', 'jefe_tren', 'testigo', 'victima', 'personal')),
  nombre text check (length(nombre) <= 200),
  documento text check (length(documento) <= 40),
  legajo text check (length(legajo) <= 40),
  contacto text check (length(contacto) <= 400),
  lesiones text check (length(lesiones) <= 4000),
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint identifica_a_alguien check (coalesce(nombre, documento, legajo) is not null)
);

comment on table personas_del_suceso is
  'reservado: datos personales de conductores, testigos, víctimas y personal del suceso (Ley 25.326). Solo los lee una consulta auditada (T1-86).';

create index personas_del_suceso_por_suceso on personas_del_suceso (suceso_id);

-- Relojes del suceso (`dominio/relojes.ts`): el inicio y el vencimiento que se contaron, para el tablero y las
-- alertas. `clave` es el id del reloj dentro del suceso (el tipo, o el tipo y el pedido o la demanda).
create table relojes_del_suceso (
  id text primary key check (id ~ '^rel_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  clave text not null check (btrim(clave) <> ''),
  tipo text not null check (tipo in ('restitucion', 'restablecimiento', 'hecho_relevante', 'expediente',
    'pedido_de_informe', 'demanda', 'aseguradora', 'fuerza_mayor_notificacion', 'fuerza_mayor_informe')),
  inicio timestamptz not null,
  vence timestamptz not null,
  cumplido_en timestamptz,
  descartado_en timestamptz,
  fundamento_del_descarte text,
  conservar_hasta date not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint reloj_unico_por_suceso unique (suceso_id, clave),
  constraint vence_despues_del_inicio check (vence >= inicio),
  -- Contrato 24.3.1: descartar un reloj (el del hecho relevante) exige fundamento.
  constraint descarte_con_fundamento
    check (descartado_en is null or btrim(coalesce(fundamento_del_descarte, '')) <> '')
);

create index relojes_del_suceso_por_vencimiento on relojes_del_suceso (vence)
  where cumplido_en is null and descartado_en is null;

-- Avisos que deriva el suceso (`dominio/derivacion.ts`; SO-PE-001 V.2) y su constancia: destinatario, canal, hora y
-- huella SHA-256 del texto.
create table avisos_del_suceso (
  id text primary key check (id ~ '^avi_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  tipo text not null check (tipo in ('derivacion', 'interrupcion', 'hecho_relevante', 'seguro', 'arrollamiento',
    'informe_pasajeros')),
  destino text not null check (destino ~ '^[a-z][a-z_]*$'),
  motivo text not null check (btrim(motivo) <> ''),
  norma text not null check (btrim(norma) <> ''),
  obligatorio boolean not null,
  jurisdiccion text,
  destinatario text,
  canal text,
  enviado_en timestamptz,
  huella text check (huella ~ '^[0-9a-f]{64}$'),
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create index avisos_del_suceso_por_suceso on avisos_del_suceso (suceso_id);

-- Comunicaciones con constancia (hecho relevante, arrollamiento, informe a pasajeros y las presentaciones de T1-73 y
-- T1-74): lo que se envió queda como se envió; solo se completan la hora de envío y la constancia de recepción.
create table comunicaciones_del_suceso (
  id text primary key check (id ~ '^com_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  tipo text not null check (tipo in ('hecho_relevante', 'arrollamiento', 'informe_pasajeros', 'informe_conjunto',
    'fuerza_mayor_notificacion', 'fuerza_mayor_informe', 'aseguradora')),
  destinatario text not null check (btrim(destinatario) <> ''),
  canal text not null check (btrim(canal) <> ''),
  asunto text not null check (btrim(asunto) <> '' and length(asunto) <= 400),
  texto text not null check (btrim(texto) <> ''),
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  enviada_en timestamptz,
  constancia text,
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create index comunicaciones_del_suceso_por_suceso on comunicaciones_del_suceso (suceso_id);

-- La empresa de un suceso no cambia nunca (contrato 7.2.10.2).
create function sucesos.empresa_inmutable() returns trigger
language plpgsql as $$
begin
  if new.empresa_id is distinct from old.empresa_id then
    raise exception 'sucesos.%: la empresa de un registro no cambia', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

-- Lo que cuelga de un suceso se autoriza a través de él: nunca se pasa a otro.
create function sucesos.suceso_inmutable() returns trigger
language plpgsql as $$
begin
  if new.suceso_id is distinct from old.suceso_id then
    raise exception 'sucesos.%: un registro no cambia de suceso', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

-- Contrato 24.3.3: la conservación se puede extender (una ley con plazo mayor), nunca acortar.
create function sucesos.conservacion_no_se_acorta() returns trigger
language plpgsql as $$
begin
  if new.conservar_hasta < old.conservar_hasta then
    raise exception 'sucesos.%: la fecha de conservación no se acorta (% → %)', tg_table_name,
        old.conservar_hasta, new.conservar_hasta
      using errcode = 'insufficient_privilege',
            hint = 'Contrato 24.3.3: se conserva durante la concesión y no menos de 10 años desde su terminación';
  end if;
  return new;
end;
$$;

-- Una comunicación es la constancia de lo enviado: su contenido no cambia, y la hora de envío y la constancia se
-- completan una sola vez.
create function sucesos.comunicacion_inmutable() returns trigger
language plpgsql as $$
begin
  if (new.tipo, new.destinatario, new.canal, new.asunto, new.texto, new.huella)
      is distinct from (old.tipo, old.destinatario, old.canal, old.asunto, old.texto, old.huella)
    or (old.enviada_en is not null and new.enviada_en is distinct from old.enviada_en)
    or (old.constancia is not null and new.constancia is distinct from old.constancia) then
    raise exception 'sucesos.%: lo comunicado no cambia; corregí con otra comunicación', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

do $$
declare
  tabla text;
begin
  foreach tabla in array array['sucesos', 'personas_del_suceso', 'relojes_del_suceso', 'avisos_del_suceso',
      'comunicaciones_del_suceso'] loop
    execute format('create trigger rechazar_borrado before delete on sucesos.%I
      for each row execute function sucesos.rechazar_borrado()', tabla);
    execute format('create trigger rechazar_truncate before truncate on sucesos.%I
      for each statement execute function sucesos.rechazar_borrado()', tabla);
    execute format('create trigger conservacion_no_se_acorta before update of conservar_hasta on sucesos.%I
      for each row execute function sucesos.conservacion_no_se_acorta()', tabla);
    if tabla = 'sucesos' then
      execute 'create trigger empresa_inmutable before update of empresa_id on sucesos.sucesos
        for each row execute function sucesos.empresa_inmutable()';
    else
      execute format('create trigger suceso_inmutable before update of suceso_id on sucesos.%I
        for each row execute function sucesos.suceso_inmutable()', tabla);
    end if;
  end loop;
end;
$$;

create trigger comunicacion_inmutable before update on comunicaciones_del_suceso
  for each row execute function sucesos.comunicacion_inmutable();

-- La aplicación (crm_app, ADR 0011) lee, agrega y edita; nunca borra. La lectura de personas_del_suceso pasa por el
-- caso de uso auditado de T1-86.
select plataforma.otorgar_a_app('sucesos', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('personas_del_suceso', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('relojes_del_suceso', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('avisos_del_suceso', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('comunicaciones_del_suceso', array['select', 'insert', 'update']);
