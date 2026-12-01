-- Campos fijos de un paso a nivel que quedaron «sin dato» y se completan una sola vez (REQ-RED-013, T1-100).
--
-- El anexo 1 de cada línea no imprime todo lo que el requisito pide de un PaN (Urquiza no dice si es vehicular o
-- peatonal ni su carácter; San Martín no trae la provincia): esos campos quedan «sin dato» con el texto del anexo y
-- salen en el listado para relevar. Lo que se releva se completa **una sola vez**, con su fundamento: un valor ya
-- cargado no se pisa (contrato 24.3.3). Cada completado queda en `datos_fijos_completados_de_pasos` (solo se agrega,
-- uno por PaN y campo) y la columna de `pasos_a_nivel` pasa de `null` a ese valor, sin la clave en `sin_dato`. La fila
-- del anexo (`texto` y `datos`) no cambia: con ella se sigue reconociendo la misma fila en otra carga.

create table datos_fijos_completados_de_pasos (
  id bigint generated always as identity primary key,
  paso_a_nivel_id bigint not null,
  campo text not null check (campo in ('denominacion', 'provincia', 'tipo', 'caracter')),
  valor text not null check (btrim(valor) <> ''),
  -- Lo que imprimió el anexo en ese campo (vacío si no imprimió nada).
  texto_del_anexo text not null,
  fundamento text not null check (btrim(fundamento) <> ''),
  actor text not null check (btrim(actor) <> ''),
  registrado_en timestamptz not null default now(),
  -- Una sola vez por PaN y campo.
  constraint datos_fijos_completados_de_pasos_unico unique (paso_a_nivel_id, campo)
);

comment on table datos_fijos_completados_de_pasos is
  'Campos fijos de un PaN que el anexo no traía, completados una sola vez con su fundamento (REQ-RED-013)';

create trigger rechazar_borrado before delete on datos_fijos_completados_de_pasos
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on datos_fijos_completados_de_pasos
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on datos_fijos_completados_de_pasos
  for each row execute function red_ferroviaria.proteger_historia('pisar');

-- La fila del anexo sigue sin pisarse. Los cuatro campos fijos y `sin_dato` solo cambian para completar lo que estaba
-- en `null`, con su completado registrado: lo controla `completar_dato_fijo_de_paso()`.
drop trigger pisar on pasos_a_nivel;
create trigger pisar before update of id, linea, ramal, km, archivo, pagina, fila, texto, datos, importacion_id,
    registrado_en on pasos_a_nivel
  for each row execute function red_ferroviaria.proteger_historia('pisar');

create function red_ferroviaria.completar_dato_fijo_de_paso() returns trigger
language plpgsql as $$
declare
  columna text;
  antes jsonb := to_jsonb(old);
  despues jsonb := to_jsonb(new);
  fijos constant text[] := array['denominacion', 'provincia', 'tipo', 'caracter'];
begin
  foreach columna in array fijos loop
    if antes -> columna <> 'null'::jsonb then
      -- Un valor cargado no se pisa (contrato 24.3.3).
      if despues -> columna is distinct from antes -> columna then
        raise exception using errcode = 'restrict_violation',
          message = format('red_ferroviaria.pasos_a_nivel: %s ya tiene valor y no se pisa', columna);
      end if;
    elsif despues -> columna <> 'null'::jsonb then
      -- Se completa lo que estaba «sin dato»: con su completado registrado y sin la clave en `sin_dato`.
      if not exists (
        select 1 from red_ferroviaria.datos_fijos_completados_de_pasos d
         where d.paso_a_nivel_id = old.id and d.campo = columna and d.valor = despues ->> columna
      ) then
        raise exception using errcode = 'restrict_violation',
          message = format('red_ferroviaria.pasos_a_nivel: %s se completa con su fundamento registrado', columna);
      end if;
      if new.sin_dato ? columna then
        raise exception using errcode = 'restrict_violation',
          message = format('red_ferroviaria.pasos_a_nivel: %s completado no puede seguir «sin dato»', columna);
      end if;
    elsif new.sin_dato -> columna is distinct from old.sin_dato -> columna then
      raise exception using errcode = 'restrict_violation',
        message = format('red_ferroviaria.pasos_a_nivel: el texto del anexo de %s no se pisa', columna);
    end if;
  end loop;
  if (new.sin_dato - fijos) is distinct from (old.sin_dato - fijos) then
    raise exception using errcode = 'restrict_violation',
      message = 'red_ferroviaria.pasos_a_nivel: el texto del anexo no se pisa';
  end if;
  return new;
end;
$$;

comment on function red_ferroviaria.completar_dato_fijo_de_paso() is
  'Trigger de pasos_a_nivel: un campo fijo solo pasa de «sin dato» a un valor, una vez y con su completado (REQ-RED-013).';

create trigger completar before update of denominacion, provincia, tipo, caracter, sin_dato on pasos_a_nivel
  for each row execute function red_ferroviaria.completar_dato_fijo_de_paso();

-- ADR 0011: la aplicación lee y agrega; nunca borra ni pisa (`pasos_a_nivel` ya tiene `update` desde 0011).
select plataforma.otorgar_a_app('datos_fijos_completados_de_pasos', array['select', 'insert']);
