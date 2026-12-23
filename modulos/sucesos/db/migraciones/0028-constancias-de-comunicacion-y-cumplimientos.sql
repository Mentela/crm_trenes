-- Constancias de las comunicaciones y cumplimientos del reloj (T1-172; REQ-SUC-006, REQ-SUC-026 y REQ-SUC-028;
-- contrato 24.3.1). Reglas en `src/dominio/comunicaciones.ts`; casos de uso en `src/aplicacion/comunicaciones.ts`.
--
-- - `constancias_de_comunicacion` (inalterable, se agrega): la evidencia del suceso con su huella (T1-29) que prueba el
--   envío a un destino (el acuse del destinatario o el comprobante del canal), en el envío o después. Las claves
--   foráneas compuestas exigen que la comunicación y la evidencia sean del mismo suceso que la constancia.
-- - `cumplimientos_de_reloj` (inalterable, se agrega): cada vez que una comunicación cumple el reloj, o una constancia
--   cargada después lo mueve a la hora del envío, una fila con la hora y el motivo. El reloj guarda el vigente; el
--   anterior queda acá y en la auditoría.
-- - La autoría de lo comunicado (`registrado_por`, `registrado_en`) tampoco cambia.

alter table comunicaciones_del_suceso add constraint comunicacion_del_suceso unique (id, suceso_id);
alter table evidencias_del_suceso add constraint evidencia_del_suceso unique (id, suceso_id);
alter table relojes_del_suceso add constraint reloj_del_suceso unique (id, suceso_id);

create table constancias_de_comunicacion (
  id text primary key check (id ~ '^cdc_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  comunicacion_id text not null,
  evidencia_id text not null,
  -- En el registro del envío o después, como operación propia.
  momento text not null check (momento in ('envio', 'posterior')),
  asociada_por text not null check (btrim(asociada_por) <> ''),
  asociada_en timestamptz not null,
  conservar_hasta date not null,
  constraint constancia_de_la_comunicacion foreign key (comunicacion_id, suceso_id)
    references comunicaciones_del_suceso (id, suceso_id),
  constraint constancia_con_evidencia_del_suceso foreign key (evidencia_id, suceso_id)
    references evidencias_del_suceso (id, suceso_id),
  constraint una_vez_cada_evidencia unique (comunicacion_id, evidencia_id)
);

create index constancias_de_comunicacion_por_suceso on constancias_de_comunicacion (suceso_id);

create table cumplimientos_de_reloj (
  id text primary key check (id ~ '^cdr_[0-9a-f-]{36}$'),
  -- A igual hora de registro, el vigente es el de secuencia mayor.
  secuencia bigint generated always as identity,
  suceso_id text not null references sucesos (id),
  reloj_id text not null,
  cumplido_en timestamptz not null,
  motivo text not null check (motivo in ('envio', 'envio_retroactivo_sin_constancia', 'constancia_asociada')),
  comunicacion_tipo text not null check (comunicacion_tipo ~ '^[a-z][a-z_]*$'),
  registrado_por text not null check (btrim(registrado_por) <> ''),
  registrado_en timestamptz not null,
  conservar_hasta date not null,
  constraint cumplimiento_del_reloj foreign key (reloj_id, suceso_id) references relojes_del_suceso (id, suceso_id),
  constraint cumplimiento_secuencia_unica unique (secuencia)
);

create index cumplimientos_de_reloj_por_reloj on cumplimientos_de_reloj (reloj_id, secuencia);

do $$
declare
  tabla text;
begin
  foreach tabla in array array['constancias_de_comunicacion', 'cumplimientos_de_reloj'] loop
    execute format('create trigger rechazar_borrado before delete on sucesos.%I
      for each row execute function sucesos.rechazar_borrado()', tabla);
    execute format('create trigger rechazar_truncate before truncate on sucesos.%I
      for each statement execute function sucesos.rechazar_borrado()', tabla);
    execute format('create trigger conservacion_no_se_acorta before update of conservar_hasta on sucesos.%I
      for each row execute function sucesos.conservacion_no_se_acorta()', tabla);
    execute format('create trigger suceso_inmutable before update of suceso_id on sucesos.%I
      for each row execute function sucesos.suceso_inmutable()', tabla);
    execute format('create trigger valor_inalterable before update on sucesos.%I
      for each row execute function sucesos.rechazar_cambio()', tabla);
    perform plataforma.otorgar_a_app(format('sucesos.%I', tabla)::regclass, array['select', 'insert', 'update']);
  end loop;
end;
$$;

-- Lo enviado no cambia, ni quién ni cuándo lo registró: la hora del registro decide si un envío retroactivo cumplió
-- el reloj en plazo (contrato 24.3.1).
create or replace function sucesos.comunicacion_inmutable() returns trigger
language plpgsql as $$
begin
  if (new.tipo, new.destinatario, new.canal, new.asunto, new.texto, new.huella, new.destino, new.papel,
        new.registrado_por, new.registrado_en)
      is distinct from (old.tipo, old.destinatario, old.canal, old.asunto, old.texto, old.huella, old.destino,
        old.papel, old.registrado_por, old.registrado_en)
    or (old.enviada_en is not null and new.enviada_en is distinct from old.enviada_en)
    or (old.constancia is not null and new.constancia is distinct from old.constancia) then
    raise exception 'sucesos.%: lo comunicado no cambia; corregí con otra comunicación', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
