-- Inventario de inicio de la red y discrepancias del informe inicial (REQ-RED-022 y REQ-RED-023).
--
-- Contrato 6.1.4 a 6.1.6, 9.6.7 y 1.1.1.78; circular 5, C125 (a) y (b): al labrar el acta de TdP se congela la red de
-- cada línea (tramos con su situación, capas de clase, velocidad, carga por eje y superestructura, PaN y OdA con su
-- calificación) con la huella SHA-256 de su contenido. Es la línea de base de los 2 primeros años: ningún cambio
-- posterior la modifica, así que la base rechaza cualquier UPDATE, DELETE o TRUNCATE, también con el rol del migrador.
--
-- Contrato 6.1.1, 6.1.3, 6.1.5 y 6.3.5; circular 2, C63; circular 5, C112: durante la transición el concesionario
-- releva la red con BCyL y la CNRT y asienta cada diferencia con lo informado (una corrección, con el valor original y
-- el nuevo) y sus observaciones de estado, con la fuente del relevamiento y quién la cargó. Registrado el cierre del
-- informe inicial de la línea, una discrepancia nueva está fuera de término: la base la rechaza (la aplicación lo
-- controla antes, con un candado por línea, y da el error con su artículo).

-- Un registro congelado no se edita: ni la aplicación ni el migrador.
create function red_ferroviaria.rechazar_edicion() returns trigger
language plpgsql as $$
begin
  raise exception using errcode = 'restrict_violation',
    message = format('red_ferroviaria.%s no admite UPDATE: el registro quedó congelado', tg_table_name),
    hint = 'Contrato 6.1.4 a 6.1.6 y 9.6.7: el inventario de inicio y el informe inicial no cambian después de labrados';
end;
$$;

comment on function red_ferroviaria.rechazar_edicion() is
  'Trigger de los registros congelados de la red ferroviaria (inventario de inicio, informe inicial): rechaza UPDATE.';

create table inventarios_de_inicio (
  id bigint generated always as identity primary key,
  -- Uno por línea: cada línea tiene su contrato y su acta de TdP.
  linea text not null unique check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  fecha_de_tdp date not null,
  acta text not null check (btrim(acta) <> ''),
  contenido jsonb not null check (jsonb_typeof(contenido) = 'object'),
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  autor text not null check (btrim(autor) <> ''),
  registrado_en timestamptz not null default now()
);

comment on table inventarios_de_inicio is
  'La red de cada línea congelada al labrar el acta de TdP, con su huella SHA-256 (REQ-RED-022; contrato 9.6.7)';

create trigger rechazar_edicion before update on inventarios_de_inicio
  for each row execute function red_ferroviaria.rechazar_edicion();
create trigger rechazar_borrado before delete on inventarios_de_inicio
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on inventarios_de_inicio
  for each statement execute function red_ferroviaria.rechazar_borrado();

create table cierres_del_informe_inicial (
  id bigint generated always as identity primary key,
  linea text not null unique check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  cerrado_el date not null,
  acta text not null check (btrim(acta) <> ''),
  autor text not null check (btrim(autor) <> ''),
  registrado_en timestamptz not null default now()
);

comment on table cierres_del_informe_inicial is
  'El cierre del informe inicial de cada línea: después, una discrepancia nueva está fuera de término (REQ-RED-023)';

create trigger rechazar_edicion before update on cierres_del_informe_inicial
  for each row execute function red_ferroviaria.rechazar_edicion();
create trigger rechazar_borrado before delete on cierres_del_informe_inicial
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on cierres_del_informe_inicial
  for each statement execute function red_ferroviaria.rechazar_borrado();

-- Cada discrepancia con su elemento de la red (por el id que comparten sus versiones; sin clave foránea, como los
-- pedidos de desafectación, para que el TRUNCATE de la tabla del elemento siga rechazado por su propio trigger) y su
-- ubicación por ramal y km el día del relevamiento.
create table discrepancias_del_informe_inicial (
  id bigint generated always as identity primary key,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  elemento_tipo text not null check (elemento_tipo in ('tramo', 'segmento-de-capa', 'paso-a-nivel', 'obra-de-arte')),
  elemento_id bigint not null,
  ramal text not null check (btrim(ramal) <> ''),
  km_desde numeric(9, 3) not null,
  km_hasta numeric(9, 3) not null,
  tipo text not null check (tipo in ('correccion', 'observacion-de-estado')),
  atributo text,
  -- El valor que vino del pliego (lo lee la aplicación de la red el día del relevamiento) y el relevado.
  valor_original jsonb,
  valor_nuevo jsonb,
  observacion text,
  relevado_el date not null,
  acta text not null check (btrim(acta) <> ''),
  fotos jsonb not null check (jsonb_typeof(fotos) = 'array'),
  autor text not null check (btrim(autor) <> ''),
  registrado_en timestamptz not null default now(),
  -- Con `coalesce`: una columna nula volvería nula la condición y un CHECK nulo pasa.
  constraint discrepancias_del_informe_inicial_forma check (coalesce(
    (tipo = 'correccion' and btrim(atributo) <> '' and valor_original is not null and valor_nuevo is not null
      and valor_nuevo <> 'null'::jsonb and valor_nuevo <> valor_original and observacion is null)
    or (tipo = 'observacion-de-estado' and btrim(observacion) <> '' and valor_original is null
      and valor_nuevo is null),
    false))
);

comment on table discrepancias_del_informe_inicial is
  'Correcciones de datos del pliego y observaciones de estado para el informe inicial (REQ-RED-023; contrato 6.1.5)';

create index discrepancias_del_informe_inicial_por_linea on discrepancias_del_informe_inicial (linea, id);

-- Contrato 6.3.5: pasada la oportunidad del informe inicial no se observa el estado de los bienes.
create function red_ferroviaria.rechazar_discrepancia_fuera_de_termino() returns trigger
language plpgsql as $$
declare
  cierre date;
begin
  select c.cerrado_el into cierre from red_ferroviaria.cierres_del_informe_inicial c where c.linea = new.linea;
  if cierre is not null then
    raise exception using errcode = 'restrict_violation',
      message = format('red_ferroviaria.discrepancias_del_informe_inicial: fuera de término, el informe inicial de %s '
                       'se cerró el %s (contrato 6.3.5)', new.linea, cierre);
  end if;
  return new;
end;
$$;

create trigger fuera_de_termino before insert on discrepancias_del_informe_inicial
  for each row execute function red_ferroviaria.rechazar_discrepancia_fuera_de_termino();
create trigger rechazar_edicion before update on discrepancias_del_informe_inicial
  for each row execute function red_ferroviaria.rechazar_edicion();
create trigger rechazar_borrado before delete on discrepancias_del_informe_inicial
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on discrepancias_del_informe_inicial
  for each statement execute function red_ferroviaria.rechazar_borrado();

-- ADR 0011: la aplicación lee y agrega; nunca edita ni borra.
select plataforma.otorgar_a_app('inventarios_de_inicio', array['select', 'insert']);
select plataforma.otorgar_a_app('cierres_del_informe_inicial', array['select', 'insert']);
select plataforma.otorgar_a_app('discrepancias_del_informe_inicial', array['select', 'insert']);
