-- El nombre de una estación mal cargada se puede volver a usar (T1-528; REQ-RED-012; contrato 5.4.2 y 9.6.7; ADR 0009 §1).
-- Una estación que se cargó por error se da de baja en `modulos/red-ferroviaria`, y este esquema no lo sabe. Quien la vuelve
-- a cargar bien libera antes su nombre con `liberarNombreDeEstacion` de `src/escritura.ts`, que exige el motivo y audita.
--
-- La estación sigue guardada con el nombre y el km con que estaba: solo se marca que su nombre ya no ocupa el lugar. Dos que
-- valen no pueden llamarse igual en un ramal: lo impide el índice único, que mira solo las que no están marcadas.
--
-- No cambia ninguna fila: la columna nace en `false` por omisión, sin reescribir la tabla, y ningún nombre queda libre.
alter table estaciones add column nombre_liberado boolean not null default false;

comment on column estaciones.nombre_liberado is
  'La estación se cargó mal y su nombre lo puede usar otra del ramal: ya no cuenta. El motivo y quién, en la auditoría (T1-528)';

create unique index estaciones_nombre_que_vale on estaciones (ramal, nombre) where not nombre_liberado;
alter table estaciones drop constraint estaciones_ramal_nombre_key;

-- Liberar el nombre no tiene vuelta atrás ni sirve para cambiarlo, y ninguna estación nace liberada: el INSERT de crm_app
-- sobre esta tabla es de la tabla entera (0004) y alcanza a la columna nueva.
create function cuidar_nombre_liberado() returns trigger
language plpgsql
set search_path = red, public
as $$
begin
  if tg_op = 'INSERT' then
    raise exception using errcode = 'check_violation',
      message = 'red.estaciones: una estación se carga con su nombre en uso; se libera después';
  end if;
  if (old.nombre_liberado and not new.nombre_liberado) or new.nombre is distinct from old.nombre then
    raise exception using errcode = 'restrict_violation',
      message = format('red.estaciones: la estación %s conserva su nombre y no lo vuelve a ocupar', old.id);
  end if;
  return new;
end;
$$;

create trigger nace_ocupando_su_nombre before insert on estaciones
  for each row when (new.nombre_liberado) execute function cuidar_nombre_liberado();
create trigger nombre_liberado before update of nombre, nombre_liberado on estaciones
  for each row when (old.nombre_liberado or new.nombre_liberado) execute function cuidar_nombre_liberado();

-- UPDATE solo de esa columna, por el mismo criterio que la 0005. Quién puede liberar un nombre, y que la estación esté dada
-- de baja, lo controla el caso de uso.
grant update (nombre_liberado) on estaciones to crm_app;
