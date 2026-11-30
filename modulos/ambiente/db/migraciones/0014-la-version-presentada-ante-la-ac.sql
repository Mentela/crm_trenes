-- La base exige la versión «presentada», no solo su presentación registrada (T1-122, seguimiento de la revisión de
-- T1-95; REQ-AMB-003; contrato 19.4.1).
--
-- 0013 pedía la presentación registrada para el acto de la AC y para fijar `presentada_en`, pero un SQL a mano podía
-- registrar la presentación sin pasar la versión a «presentada» y después resolverla, o fijarle la fecha dejándola
-- «congelada». Ahora el acto exige que la versión haya pasado a «presentada», y la fecha se fija solo en el paso de
-- «congelada» a «presentada» (y ese paso la exige). Que la fecha no cambie una vez fijada ya lo exige
-- `presentacion_unica` (0011).
--
-- Errores: 23514 (check_violation), como el resto del ciclo.

-- Contrato 19.4.1 (decisión de dominio del 2026-11-28): la AC resuelve lo que se le presentó por el CRM, y la versión
-- presentada es la que está «presentada».
create or replace function ambiente.acto_sobre_lo_presentado() returns trigger
language plpgsql as $$
declare
  presentada timestamptz;
  estado_actual text;
begin
  select p.presentada_en into presentada
    from ambiente.presentaciones_ac p
   where p.version_linea_base_id = new.version_id;
  if not found then
    raise exception 'ambiente.%: la AC no resuelve una versión que no se le presentó por el CRM', tg_table_name
      using errcode = 'check_violation',
            hint = 'Primero se registra la presentación con su constancia (contrato 19.4.1)';
  end if;
  select v.estado into estado_actual
    from ambiente.versiones_linea_base v
   where v.id = new.version_id;
  -- Una resuelta también pasó por «presentada»: un segundo acto sobre ella lo rechaza la unicidad (0003), no esto.
  if estado_actual is null or estado_actual not in ('presentada', 'aprobada', 'observada') then
    raise exception 'ambiente.%: la versión no está presentada (está %): la AC resuelve una versión presentada',
      tg_table_name, coalesce(estado_actual, 'sin registrar')
      using errcode = 'check_violation',
            hint = 'La versión pasa a «presentada» con su presentación registrada (contrato 19.4.1)';
  end if;
  if new.fecha < (presentada at time zone 'America/Argentina/Buenos_Aires')::date then
    raise exception 'ambiente.%: el acto de la AC no puede ser anterior a la presentación de la versión', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- La fecha de presentación se fija al presentar la versión (congelada → presentada), y ese paso la lleva.
create function ambiente.version_fecha_al_presentar() returns trigger
language plpgsql as $$
declare
  al_presentar boolean := old.estado = 'congelada' and new.estado = 'presentada';
begin
  if (new.presentada_en is distinct from old.presentada_en and not al_presentar)
     or (al_presentar and new.presentada_en is null) then
    raise exception 'ambiente.%: la fecha de presentación se fija al presentar la versión, y solo entonces',
      tg_table_name
      using errcode = 'check_violation',
            hint = 'La versión pasa a «presentada» con la fecha de su presentación registrada (contrato 19.4.1)';
  end if;
  return new;
end;
$$;

create trigger version_fecha_al_presentar before update on versiones_linea_base
  for each row execute function ambiente.version_fecha_al_presentar();
