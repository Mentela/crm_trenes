-- Adelantar el fin de una asignación de responsable y anular la que se cargó por error (T1-422; REQ-RED-006 y REQ-RED-033;
-- contrato 5.4.2, 7.2.10.2, 21.1 y 21.2).
--
-- El fin de una asignación solo se adelanta, y el que tenía queda escrito acá con el cambio (motivo y autor) que lo
-- adelantó. Alargarla es otra asignación: la base lo rechaza, como antes.
--
-- Una asignación cargada por error nunca rigió: no alcanza con ponerle `vigente_hasta`. Como un límite mal cargado (0026),
-- queda marcada con el cambio que la anuló. No se borra ni se pisa, ninguna lectura la cuenta a ninguna fecha y sus km
-- quedan libres. La marca se pone una sola vez y no se saca.
--
-- No toca ninguna fila. La exclusión se reemplaza por la misma sin contar lo anulado.

create table fines_adelantados_de_responsables (
  id bigint generated always as identity primary key,
  responsable_id bigint not null,
  fin_anterior date not null,
  fin date not null,
  cambio_id bigint not null,
  registrado_en timestamptz not null default now(),
  constraint fines_adelantados_de_responsables_adelanta check (fin < fin_anterior),
  constraint fines_adelantados_de_responsables_una_vez unique (responsable_id, fin_anterior)
);

comment on table fines_adelantados_de_responsables is
  'El fin que tenía una asignación de responsable cada vez que se adelantó, con el cambio que lo respalda (T1-422)';

alter table responsables add column anulada_cambio_id bigint;
comment on column responsables.anulada_cambio_id is
  'El cambio que anuló la asignación porque se cargó por error; null si vale. Anulada no cuenta a ninguna fecha (T1-422)';

alter table responsables drop constraint responsables_sin_superponer;
alter table responsables add constraint responsables_sin_superponer exclude using gist (
  ramal with =,
  funcion with =,
  numrange(least(km_desde, km_hasta), greatest(km_desde, km_hasta), '[)') with &&,
  daterange(vigente_desde, vigente_hasta) with &&
) where (anulada_cambio_id is null);

create function red_ferroviaria.fin_adelantado_valido() returns trigger
language plpgsql as $$
begin
  if not exists (
    select 1 from red_ferroviaria.responsables r
      join red_ferroviaria.cambios c on c.id = new.cambio_id and c.tipo = 'baja-de-responsable'
       and c.recurso = 'ramal/' || r.ramal and c.vigente_desde = new.fin and c.fundamento is not null
     where r.id = new.responsable_id and r.vigente_hasta = new.fin_anterior and r.vigente_desde < new.fin
       and r.anulada_cambio_id is null
  ) then
    raise exception using errcode = 'check_violation', constraint = 'fin_adelantado_sin_motivo',
      message = format('red_ferroviaria.fines_adelantados_de_responsables: adelantar el fin de la asignación %s necesita el fin que tenía y su motivo',
                       new.responsable_id);
  end if;
  return new;
end;
$$;

create trigger adelanto_valido before insert on fines_adelantados_de_responsables
  for each row execute function red_ferroviaria.fin_adelantado_valido();
create trigger rechazar_borrado before delete on fines_adelantados_de_responsables
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on fines_adelantados_de_responsables
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on fines_adelantados_de_responsables
  for each row execute function red_ferroviaria.proteger_historia('pisar');

create function red_ferroviaria.cambiar_fin_de_responsable() returns trigger
language plpgsql as $$
begin
  if old.anulada_cambio_id is null and (old.vigente_hasta is null or exists (
    select 1 from red_ferroviaria.fines_adelantados_de_responsables f
     where f.responsable_id = old.id and f.fin_anterior = old.vigente_hasta and f.fin = new.vigente_hasta
  )) then
    return new;
  end if;
  raise exception using errcode = 'restrict_violation',
    message = format('red_ferroviaria.responsables: la asignación %s está anulada o ya tiene su baja (%s), que solo se adelanta con su motivo',
                     old.id, old.vigente_hasta);
end;
$$;

drop trigger baja on responsables;
create trigger baja before update of vigente_hasta on responsables
  for each row execute function red_ferroviaria.cambiar_fin_de_responsable();

create function red_ferroviaria.anular_responsable() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    raise exception using errcode = 'check_violation', constraint = 'responsable_nuevo_anulado',
      message = 'red_ferroviaria.responsables: una asignación no nace anulada';
  end if;
  if old.anulada_cambio_id is not null or new.anulada_cambio_id is null then
    raise exception using errcode = 'restrict_violation',
      message = format('red_ferroviaria.responsables: la asignación %s se anula una sola vez', old.id);
  end if;
  if not exists (
    select 1 from red_ferroviaria.cambios c
     where c.id = new.anulada_cambio_id and c.tipo = 'anulacion-de-responsable' and c.recurso = 'responsable/' || new.id
       and c.fundamento is not null
  ) then
    raise exception using errcode = 'check_violation', constraint = 'anulacion_de_responsable_sin_motivo',
      message = format('red_ferroviaria.responsables: anular la asignación %s necesita su motivo', old.id);
  end if;
  return new;
end;
$$;

create trigger anular before update of anulada_cambio_id on responsables
  for each row execute function red_ferroviaria.anular_responsable();
create trigger nace_vigente before insert on responsables
  for each row when (new.anulada_cambio_id is not null) execute function red_ferroviaria.anular_responsable();

-- ADR 0011: la aplicación lee y agrega; nunca borra ni cambia. En `responsables` ya podía actualizar (0006).
select plataforma.otorgar_a_app('fines_adelantados_de_responsables', array['select', 'insert']);
