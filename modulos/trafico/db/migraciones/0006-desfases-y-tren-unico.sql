-- La marca de desfase y el mismo tren una sola vez (REQ-TRA-036 y REQ-TRA-004; T2-88).

-- Reglamento operativo de San Martín y Urquiza, art. 32: un reloj se ajusta si difiere en más de 30 segundos. La
-- diferencia entre la hora de origen y la de recepción, en segundos: positiva si la de origen está adelantada, negativa
-- si es anterior; nula si no pasa de 30 segundos o si es la programación, que no es un dato externo. La calcula la base
-- a partir de las dos horas, que no cambian: así quedan marcadas también las filas que ya estaban, y nadie la escribe.
-- Es la misma cuenta que `desfaseEnSegundos` en el dominio.
alter table transiciones_de_circulacion
  add column desfase_segundos double precision generated always as (
    case when fuente <> 'cct' and abs(extract(epoch from (hora_del_hecho - hora_de_recepcion))) > 30
      then extract(epoch from (hora_del_hecho - hora_de_recepcion))::double precision
    end
  ) stored;

-- El listado de fuentes con desfase, por día de recepción.
create index datos_externos_por_recepcion on transiciones_de_circulacion (hora_de_recepcion) where fuente <> 'cct';

-- Un espacio al principio o al final del número no lo hace otro tren. `not valid`: las filas que ya estén no se pueden
-- corregir, porque la tabla no admite cambios; el caso de uso las compara sin esos espacios.
alter table circulaciones
  add constraint tren_sin_espacios_en_los_bordes check (tren = btrim(tren)) not valid;

-- Al programar se busca, con el candado de la línea, si el mismo tren ya está. No es única: uno cancelado se vuelve a
-- programar, y la cancelación está en la otra tabla.
create index circulaciones_por_salida on circulaciones (linea, ramal, operador_empresa_id, salida_programada);
