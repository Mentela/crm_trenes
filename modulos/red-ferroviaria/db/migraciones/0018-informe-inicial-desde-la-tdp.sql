-- El informe inicial de cada línea se releva y se cierra desde su TdP (REQ-RED-023; T1-211).
--
-- La aplicación ya lo controla y responde 422 antes de llegar a la base (`registrarDiscrepancia` y
-- `cerrarInformeInicial`); estos triggers son la red de seguridad para cualquier otro camino de escritura, también el
-- del migrador. Dos reglas de origen distinto:
--
-- - Contrato 6.1.1 y 6.3.5: el informe inicial es el relevamiento que sigue a la TdP. Una discrepancia necesita el
--   inventario de inicio de su línea (sin acta de TdP no hay informe inicial) y no se releva antes de la `fecha_de_tdp`;
--   el cierre tampoco es anterior a la TdP. Es el criterio conservador vigente en la aplicación, pendiente del asesor
--   (`plan/decisiones.md`, «Pendientes de revisar»): si cambia, cambia en la aplicación y en estos triggers a la vez.
-- - Contrato 6.1.3 y 6.3.5 (regla vigente de T1-71): el cierre no es anterior a la última discrepancia relevada de la
--   línea, porque un cierre retroactivo dejaría fuera de término lo ya relevado dentro de la oportunidad.
--
-- Los dos triggers toman el mismo candado por línea que la aplicación (`candadoDe("informe-inicial", linea)`): un
-- relevamiento y un cierre concurrentes de la misma línea se ordenan y el segundo ve al primero.

create function red_ferroviaria.rechazar_discrepancia_antes_de_la_tdp() returns trigger
language plpgsql
set search_path = pg_catalog, red_ferroviaria, pg_temp
as $$
declare
  tdp date;
begin
  perform pg_advisory_xact_lock(hashtextextended('red_ferroviaria.informe-inicial/' || new.linea, 0));
  select i.fecha_de_tdp into tdp from red_ferroviaria.inventarios_de_inicio i where i.linea = new.linea;
  if tdp is null then
    raise exception using errcode = 'restrict_violation',
      message = format('red_ferroviaria.discrepancias_del_informe_inicial: %s está sin inventario de inicio, el '
                       'informe inicial empieza con el acta de TdP (contrato 6.1.1 y 6.3.5)', new.linea);
  end if;
  if new.relevado_el < tdp then
    raise exception using errcode = 'restrict_violation',
      message = format('red_ferroviaria.discrepancias_del_informe_inicial: relevada el %s, anterior a la TdP de %s '
                       '(%s) (contrato 6.1.1 y 6.3.5)', new.relevado_el, new.linea, tdp);
  end if;
  return new;
end;
$$;

comment on function red_ferroviaria.rechazar_discrepancia_antes_de_la_tdp() is
  'Trigger de las discrepancias del informe inicial: rechaza una sin inventario de inicio de la línea o relevada antes '
  'de su TdP (REQ-RED-023; contrato 6.1.1 y 6.3.5).';

create trigger desde_la_tdp before insert on discrepancias_del_informe_inicial
  for each row execute function red_ferroviaria.rechazar_discrepancia_antes_de_la_tdp();

create function red_ferroviaria.rechazar_cierre_retroactivo() returns trigger
language plpgsql
set search_path = pg_catalog, red_ferroviaria, pg_temp
as $$
declare
  tdp date;
  ultima date;
begin
  perform pg_advisory_xact_lock(hashtextextended('red_ferroviaria.informe-inicial/' || new.linea, 0));
  select i.fecha_de_tdp into tdp from red_ferroviaria.inventarios_de_inicio i where i.linea = new.linea;
  if tdp is null then
    raise exception using errcode = 'restrict_violation',
      message = format('red_ferroviaria.cierres_del_informe_inicial: %s está sin inventario de inicio, no hay informe '
                       'inicial que cerrar (contrato 6.1.1 y 6.3.5)', new.linea);
  end if;
  if new.cerrado_el < tdp then
    raise exception using errcode = 'restrict_violation',
      message = format('red_ferroviaria.cierres_del_informe_inicial: cerrado el %s, anterior a la TdP de %s (%s) '
                       '(contrato 6.1.1 y 6.3.5)', new.cerrado_el, new.linea, tdp);
  end if;
  select max(d.relevado_el) into ultima from red_ferroviaria.discrepancias_del_informe_inicial d
   where d.linea = new.linea;
  if new.cerrado_el < ultima then
    raise exception using errcode = 'restrict_violation',
      message = format('red_ferroviaria.cierres_del_informe_inicial: cerrado el %s, anterior a la última discrepancia '
                       'relevada de %s (%s) (contrato 6.1.3 y 6.3.5)', new.cerrado_el, new.linea, ultima);
  end if;
  return new;
end;
$$;

comment on function red_ferroviaria.rechazar_cierre_retroactivo() is
  'Trigger de los cierres del informe inicial: rechaza uno sin inventario de inicio de la línea, anterior a su TdP o a '
  'la última discrepancia relevada (REQ-RED-023; contrato 6.1.1, 6.1.3 y 6.3.5).';

create trigger desde_la_tdp before insert on cierres_del_informe_inicial
  for each row execute function red_ferroviaria.rechazar_cierre_retroactivo();
