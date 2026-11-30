-- Inicio de los trabajos de restitución y normalización del tramo (T1-28; REQ-SUC-004, REQ-SUC-005 y REQ-SUC-033).
--
-- - El inicio de los trabajos se guarda en `sucesos.inicio_trabajos` (0002) y cumple el reloj `restitucion` (técnico
--   8.3.1; contrato 7.6.4.5).
-- - `normalizaciones_del_suceso`: una por suceso. Guarda la hora real en que se restableció la circulación (cumple el
--   reloj objetivo `restablecimiento`; contrato 7.6.4.1, técnico 24.3.3) y, si el suceso interrumpió la circulación,
--   el inicio y el fin reales de la interrupción con su duración en minutos, que se suma por ramal (el del suceso).
-- - Anexo IV 5.2 y técnico 8.1.7 inc. 2: un suceso con daños en la vía no se normaliza sin el número del boletín de
--   precaución de velocidad (dato: los boletines son de BOL en la etapa 2) o la constancia fundada de que no hace falta.
--   La base lo exige también, como respaldo del caso de uso.
-- - Inalterable: lo que constata la normalización no se modifica (solo se extiende `conservar_hasta`).

create table normalizaciones_del_suceso (
  id text primary key check (id ~ '^nor_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  normalizado_en timestamptz not null,
  interrupcion_desde timestamptz,
  interrupcion_hasta timestamptz,
  duracion_minutos integer generated always as (
    floor(extract(epoch from (interrupcion_hasta - interrupcion_desde)) / 60)::integer) stored,
  danos_en_la_via boolean not null,
  boletin_de_precaucion text check (boletin_de_precaucion is null
    or (btrim(boletin_de_precaucion) <> '' and length(boletin_de_precaucion) <= 60)),
  fundamento_sin_precaucion text check (fundamento_sin_precaucion is null
    or (btrim(fundamento_sin_precaucion) <> '' and length(fundamento_sin_precaucion) <= 4000)),
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  constraint una_normalizacion_por_suceso unique (suceso_id),
  constraint interrupcion_completa check ((interrupcion_desde is null) = (interrupcion_hasta is null)),
  constraint interrupcion_ordenada check (interrupcion_hasta is null or interrupcion_hasta >= interrupcion_desde),
  constraint interrupcion_hasta_la_normalizacion
    check (interrupcion_hasta is null or interrupcion_hasta = normalizado_en),
  -- Anexo IV 5.2: con daños en la vía, el boletín o la constancia fundada; nunca los dos.
  constraint precaucion_resuelta
    check (not danos_en_la_via or boletin_de_precaucion is not null or fundamento_sin_precaucion is not null),
  constraint boletin_o_constancia check (boletin_de_precaucion is null or fundamento_sin_precaucion is null)
);

create index normalizaciones_del_suceso_por_hora on normalizaciones_del_suceso (normalizado_en);

create trigger rechazar_borrado before delete on normalizaciones_del_suceso
  for each row execute function sucesos.rechazar_borrado();
create trigger rechazar_truncate before truncate on normalizaciones_del_suceso
  for each statement execute function sucesos.rechazar_borrado();
create trigger conservacion_no_se_acorta before update of conservar_hasta on normalizaciones_del_suceso
  for each row execute function sucesos.conservacion_no_se_acorta();
create trigger suceso_inmutable before update of suceso_id on normalizaciones_del_suceso
  for each row execute function sucesos.suceso_inmutable();
create trigger rechazar_cambio before update on normalizaciones_del_suceso
  for each row execute function sucesos.rechazar_cambio();

select plataforma.otorgar_a_app('normalizaciones_del_suceso', array['select', 'insert', 'update']);
