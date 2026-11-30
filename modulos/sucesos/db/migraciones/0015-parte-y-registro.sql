-- Parte diario de novedades y registro semestral de accidentes e incidencias: lo que se remite a la CNRT y las alertas
-- de lo que falta remitir (T1-36; REQ-SUC-014 y REQ-SUC-018). El contenido del parte y del registro no se guarda: lo
-- arma la consulta a un día o a una fecha de corte (`src/aplicacion/parteYRegistro.ts`). La plantilla, la emisión y el
-- envío con constancia son de T1-72.
--
-- - `envios_a_la_cnrt`: que el parte de un día o el registro de un semestre se remitió, por empresa y línea, con la
--   hora del envío. Lo escribe el envío con constancia (T1-72), que suma acá la constancia y la huella del archivo;
--   desde T1-36 lo leen la alerta del día sin parte (SO-PE-001 V.1.5 y V.1.12) y el reloj de remisión del registro
--   (técnico 8.4.1; contrato 7.6.5.1). Inalterable: un reenvío es otra fila.
-- - `alertas_de_remision`: el aviso de un parte sin enviar o de un registro por vencer o vencido, una sola vez por
--   empresa, línea, documento, período y estado (las tareas del worker son idempotentes). Inalterable.

create table envios_a_la_cnrt (
  id text primary key check (id ~ '^env_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  tipo text not null check (tipo in ('parte_diario', 'registro_semestral')),
  -- El día del parte (`AAAA-MM-DD`) o el número del semestre de la concesión, contado desde la TdP.
  periodo text not null,
  enviado_en timestamptz not null,
  registrado_por text not null check (btrim(registrado_por) <> ''),
  registrado_en timestamptz not null default now(),
  conservar_hasta date not null,
  constraint periodo_del_tipo check (
    (tipo = 'parte_diario' and periodo ~ '^\d{4}-\d{2}-\d{2}$')
    or (tipo = 'registro_semestral' and periodo ~ '^[1-9][0-9]{0,2}$'))
);

create index envios_a_la_cnrt_por_periodo on envios_a_la_cnrt (empresa_id, linea, tipo, periodo);

create table alertas_de_remision (
  id text primary key check (id ~ '^alr_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  tipo text not null check (tipo in ('parte_diario', 'registro_semestral')),
  periodo text not null,
  estado text not null check (estado in ('sin_enviar', 'por_vencer', 'vencido')),
  -- Último instante para remitirlo (fin del día siguiente al del parte; fecha de remisión del registro).
  vence timestamptz not null,
  avisado_en timestamptz not null,
  conservar_hasta date not null,
  constraint una_alerta_de_remision unique (empresa_id, linea, tipo, periodo, estado),
  constraint estado_del_tipo check (
    (tipo = 'parte_diario' and estado = 'sin_enviar' and periodo ~ '^\d{4}-\d{2}-\d{2}$')
    or (tipo = 'registro_semestral' and estado in ('por_vencer', 'vencido') and periodo ~ '^[1-9][0-9]{0,2}$'))
);

do $$
declare
  tabla text;
begin
  foreach tabla in array array['envios_a_la_cnrt', 'alertas_de_remision'] loop
    execute format('create trigger rechazar_borrado before delete on sucesos.%I
      for each row execute function sucesos.rechazar_borrado()', tabla);
    execute format('create trigger rechazar_truncate before truncate on sucesos.%I
      for each statement execute function sucesos.rechazar_borrado()', tabla);
    execute format('create trigger conservacion_no_se_acorta before update of conservar_hasta on sucesos.%I
      for each row execute function sucesos.conservacion_no_se_acorta()', tabla);
    execute format('create trigger rechazar_cambio before update on sucesos.%I
      for each row execute function sucesos.rechazar_cambio()', tabla);
    perform plataforma.otorgar_a_app(format('sucesos.%I', tabla)::regclass, array['select', 'insert', 'update']);
  end loop;
end;
$$;
