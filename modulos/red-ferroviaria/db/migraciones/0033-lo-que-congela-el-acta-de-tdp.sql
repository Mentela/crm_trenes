-- Qué formato congela cada Acta de TdP y qué textos omite (T1-611; REQ-RED-022; contrato 6.1.4 a 6.1.6 y 9.6.7; Ley 25.326,
-- arts. 4 y 9). El inventario congelado ya dice los dos, dentro de su huella; el acta los guarda desde que se registra para
-- volver a armar el mismo contenido al confirmar. Solo agrega columnas: las actas registradas antes quedan con el formato 1,
-- que es el que tenían, y sin omisiones. Las ya confirmadas y sus inventarios no se tocan.
--
-- `sal` es un valor al azar por cada registro, que entra en las dos huellas y en el contenido. La huella es pública, y el
-- contenido lleva textos y motivos de omisión: sin ese valor, quien la tiene los prueba hasta acertar, y contra la huella de
-- un acta descartada confirma el nombre que la siguiente omite. Un acta del formato 1 no lo tiene.

alter table actas_de_tdp
  add column formato integer not null default 1 check (formato >= 1),
  -- [{ correccionId, campo, motivo }], sin el texto omitido ni su huella ni su largo.
  add column textos_omitidos jsonb not null default '[]' check (jsonb_typeof(textos_omitidos) = 'array'),
  -- 32 bytes en hexadecimal. Lo lleva toda acta desde el formato 2, y ninguna de antes.
  add column sal text check (sal ~ '^[0-9a-f]{64}$'),
  add constraint actas_de_tdp_sal_segun_el_formato check ((formato >= 2) = (sal is not null));

comment on column actas_de_tdp.formato is
  'La versión del contenido que congela el acta; una de antes de T1-611 es del 1 y ya no se confirma (REQ-RED-022)';
comment on column actas_de_tdp.textos_omitidos is
  'reservado: el motivo de cada omisión es un texto libre y puede nombrar a quien se quiso omitir (Ley 25.326); lleva además '
  'el id de la corrección y el campo (REQ-RED-022)';
comment on column actas_de_tdp.sal is
  'reservado: el valor al azar de las huellas del acta; con él y la huella, que es pública, se pueden probar los textos que '
  'se congelan o se omiten (Ley 25.326)';
comment on column inventarios_de_inicio.contenido is
  'reservado: copia congelada de la red, con textos libres y el motivo de cada omisión, que pueden nombrar a una persona, '
  'y con el valor al azar de su huella (Ley 25.326)';

-- Tampoco cambian después de registrarla. Es la función de la 0020 con las tres columnas nuevas y dos reglas más: el
-- inventario con que se confirma lleva el valor al azar del acta, y un acta del formato 1 no se confirma. Lo exige la base, y
-- no solo la API, porque una API anterior que siga atendiendo durante el despliegue la confirmaría, y ese inventario quedaría
-- para siempre sin estaciones, límites ni responsables. Descartarla, sí se puede.
create or replace function red_ferroviaria.acta_de_tdp_se_responde() returns trigger
language plpgsql as $$
begin
  if old.estado <> 'pendiente' or new.estado = 'pendiente'
     or (new.id, new.linea, new.fecha_del_acta, new.referencia_del_acta, new.archivo_clave, new.archivo_version,
         new.archivo_huella, new.archivo_tamano, new.huella_del_inventario, new.huella_del_resto, new.registrada_por,
         new.registrada_en, new.formato, new.textos_omitidos, new.sal)
        is distinct from
        (old.id, old.linea, old.fecha_del_acta, old.referencia_del_acta, old.archivo_clave, old.archivo_version,
         old.archivo_huella, old.archivo_tamano, old.huella_del_inventario, old.huella_del_resto, old.registrada_por,
         old.registrada_en, old.formato, old.textos_omitidos, old.sal) then
    raise exception using errcode = 'restrict_violation',
      message = 'red_ferroviaria.actas_de_tdp: un acta solo se confirma o se descarta, una vez';
  end if;
  if new.estado = 'confirmada' and new.formato < 2 then
    raise exception using errcode = 'check_violation',
      message = 'red_ferroviaria.actas_de_tdp: el acta es de un formato anterior del inventario; se descarta y se registra '
                'de nuevo';
  end if;
  if new.estado = 'confirmada' and not exists (
    select 1 from red_ferroviaria.inventarios_de_inicio i
     where i.id = new.inventario_id and i.linea = new.linea and i.fecha_de_tdp = new.fecha_del_acta
       and i.acta = new.referencia_del_acta and i.huella = new.huella_del_inventario
       and i.contenido ->> 'sal' = new.sal
  ) then
    raise exception using errcode = 'check_violation',
      message = 'red_ferroviaria.actas_de_tdp: se confirma con el inventario de inicio de esa acta y de esa red';
  end if;
  return new;
end;
$$;
