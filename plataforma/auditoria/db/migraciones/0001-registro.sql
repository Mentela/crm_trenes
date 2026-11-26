-- Auditoría encadenada e inalterable (técnico 9.1.4 y 9.2.5; contrato 7.2.9.1; ARO art. 6: «registrada en
-- forma inviolable»). Se conserva toda la concesión + 10 años (contrato 24.3.3): la tabla se particiona por
-- mes (ADR 0002). Solo admite INSERT, y cada INSERT tiene que seguir a la cabeza de la cadena.

-- Rechaza cualquier cambio sobre la auditoría: la base es la última línea de defensa, no el código.
create function auditoria.rechazar_cambios() returns trigger
language plpgsql as $$
begin
  raise exception 'auditoria.% es inalterable: % rechazado', tg_table_name, tg_op
    using errcode = 'insufficient_privilege',
          hint = 'La auditoría solo admite INSERT (técnico 9.1.4; contrato 7.2.9.1)';
end;
$$;

create table auditoria.registro (
  secuencia bigint not null check (secuencia > 0),
  registrado_en timestamptz not null,
  actor text not null check (btrim(actor) <> ''),
  accion text not null check (btrim(accion) <> ''),
  recurso text not null check (btrim(recurso) <> ''),
  antes jsonb,
  despues jsonb,
  huella_anterior text not null check (huella_anterior ~ '^[0-9a-f]{64}$'),
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  primary key (secuencia, registrado_en)
) partition by range (registrado_en);

comment on table auditoria.registro is
  'Auditoría encadenada: huella = SHA-256(huella_anterior || JSON canónico del registro). Solo INSERT.';

create index registro_recurso on auditoria.registro (recurso, secuencia);
create index registro_actor on auditoria.registro (actor, registrado_en);

-- Red de seguridad: si el trabajo mensual no creó la partición a tiempo, el registro cae acá en lugar de
-- hacer fallar la transacción de negocio que audita.
create table auditoria.registro_fuera_de_rango partition of auditoria.registro default;

-- Cabeza de la cadena: última secuencia y huella. La toma `auditar()` con FOR UPDATE, lo que serializa a
-- los que auditan a la vez sin bifurcar la cadena; la verificación la usa para detectar una cola recortada.
create table auditoria.cabeza (
  unica boolean primary key default true check (unica),
  secuencia bigint not null check (secuencia >= 0),
  huella text not null check (huella ~ '^[0-9a-f]{64}$')
);
insert into auditoria.cabeza (secuencia, huella) values (0, repeat('0', 64));

-- Cada INSERT avanza la cabeza; si no la sigue (secuencia siguiente y huella anterior igual a la cabeza),
-- se rechaza. Así nadie inserta un registro fuera de la cadena, aunque no pase por `auditar()`.
create function auditoria.encadenar() returns trigger
language plpgsql as $$
begin
  update auditoria.cabeza
     set secuencia = new.secuencia, huella = new.huella
   where secuencia = new.secuencia - 1 and huella = new.huella_anterior;
  if not found then
    raise exception 'auditoria.registro: el registro % no sigue a la cabeza de la cadena', new.secuencia
      using errcode = 'integrity_constraint_violation';
  end if;
  return new;
end;
$$;

-- La cabeza solo se mueve desde `encadenar()` (un trigger dentro de otro), nunca con un UPDATE directo.
create function auditoria.proteger_cabeza() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and pg_trigger_depth() > 1 then
    return new;
  end if;
  raise exception 'auditoria.cabeza solo avanza al insertar en auditoria.registro: % rechazado', tg_op
    using errcode = 'insufficient_privilege';
end;
$$;

create trigger encadenar before insert on auditoria.registro
  for each row execute function auditoria.encadenar();
create trigger rechazar_cambios before update or delete on auditoria.registro
  for each row execute function auditoria.rechazar_cambios();
-- TRUNCATE no se hereda a las particiones: cada una lleva el suyo (ver crear_particiones).
create trigger rechazar_truncate before truncate on auditoria.registro
  for each statement execute function auditoria.rechazar_cambios();
create trigger rechazar_truncate before truncate on auditoria.registro_fuera_de_rango
  for each statement execute function auditoria.rechazar_cambios();

create trigger proteger before update or delete on auditoria.cabeza
  for each row execute function auditoria.proteger_cabeza();
create trigger rechazar_truncate before truncate on auditoria.cabeza
  for each statement execute function auditoria.rechazar_cambios();

-- Crea, si faltan, las particiones mensuales (meses UTC) desde el mes de `desde`. La corre un trabajo
-- programado para tenerlas por adelantado: una partición no se puede crear para un mes que ya tiene filas
-- en la partición por defecto.
create function auditoria.crear_particiones(desde date, meses integer) returns void
language plpgsql as $$
declare
  inicio date;
  nombre text;
begin
  perform pg_advisory_xact_lock(hashtext('auditoria.crear_particiones'));
  for i in 0 .. meses - 1 loop
    inicio := (date_trunc('month', desde) + make_interval(months => i))::date;
    nombre := format('registro_%s', to_char(inicio, 'YYYY_MM'));
    if to_regclass(format('auditoria.%I', nombre)) is null then
      execute format(
        'create table auditoria.%I partition of auditoria.registro for values from (%L) to (%L)',
        nombre, inicio::text || ' 00:00:00+00', (inicio + interval '1 month')::date::text || ' 00:00:00+00');
      execute format(
        'create trigger rechazar_truncate before truncate on auditoria.%I '
        'for each statement execute function auditoria.rechazar_cambios()', nombre);
    end if;
  end loop;
end;
$$;

select auditoria.crear_particiones((now() at time zone 'UTC')::date, 13);
