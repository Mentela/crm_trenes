-- Importación de los anexos 1 a 3 del PBCP de cada línea (REQ-BIE-002; PBCP art. 3.1 y anexos 1, 2 y 3; PBCG 3.2.2.1
-- inc. 1; circular 2, consulta 34; circular 5, consulta 111).
--
-- Cada fila de un anexo queda como un bien transferido con su origen: la línea del PBCP, el anexo, la página y la fila
-- del PDF, el archivo transcripto y el texto original de la fila. El origen es de la identidad del bien (`bienes`), no
-- de una versión: no cambia aunque después se corrija el bien. Una fila es un solo bien por empresa: volver a importar
-- el mismo archivo no duplica (índice único por empresa, línea, anexo, página y fila).
--
-- Contrato 5.2.7: nada se descarta en silencio. Un inmueble del anexo 2 guarda sus coordenadas tal como las imprime el
-- anexo (grados, minutos y segundos) junto a las decimales de su versión. Una fila que repite otra (la misma patente,
-- o el mismo nombre y coordenadas) entra igual, con `duplicado_de` apuntando al bien que ya la tenía. Una fila que no
-- se puede ubicar entra igual, por línea: su versión lleva `sin_ubicar` y el bien, el motivo.

alter table bienes
  add column origen_linea text check (origen_linea ~ '^[a-z0-9][a-z0-9-]*$'),
  add column origen_anexo smallint check (origen_anexo in (1, 2, 3)),
  add column origen_pagina integer check (origen_pagina > 0),
  add column origen_fila integer check (origen_fila > 0),
  add column origen_archivo text check (btrim(origen_archivo) <> '' and length(origen_archivo) <= 200),
  add column origen_texto text check (length(origen_texto) <= 10000),
  -- Las coordenadas como las imprime el anexo 2, aunque no se hayan podido leer.
  add column latitud_impresa text check (length(latitud_impresa) <= 200),
  add column longitud_impresa text check (length(longitud_impresa) <= 200),
  -- La patente o el nombre y las coordenadas normalizados, para encontrar duplicados en las importaciones siguientes.
  add column clave_de_duplicado text check (btrim(clave_de_duplicado) <> ''),
  add column duplicado_de text references bienes (id),
  add column sin_ubicar_motivo text check (btrim(sin_ubicar_motivo) <> ''),
  add constraint origen_completo check (
    (origen_linea is null) = (origen_anexo is null)
    and (origen_linea is null) = (origen_pagina is null)
    and (origen_linea is null) = (origen_fila is null)
    and (origen_linea is null) = (origen_archivo is null)
    and (origen_linea is null) = (origen_texto is null)
  ),
  -- Las marcas de la importación solo las tiene un bien que salió de un anexo.
  add constraint marcas_de_un_anexo check (
    origen_linea is not null
    or (latitud_impresa is null and longitud_impresa is null and clave_de_duplicado is null and duplicado_de is null
        and sin_ubicar_motivo is null)
  ),
  add constraint no_duplica_a_si_mismo check (duplicado_de <> id);

-- REQ-BIE-002: una fila de un anexo es un solo bien por empresa.
create unique index bienes_una_fila_de_anexo on bienes (empresa_id, origen_linea, origen_anexo, origen_pagina, origen_fila)
  where origen_linea is not null;
create index bienes_por_clave_de_duplicado on bienes (empresa_id, clave_de_duplicado)
  where clave_de_duplicado is not null;

-- El origen y las marcas de la importación son historia: no cambian después del alta.
create function bienes.origen_inmutable() returns trigger
language plpgsql as $$
begin
  if (new.origen_linea, new.origen_anexo, new.origen_pagina, new.origen_fila, new.origen_archivo, new.origen_texto,
      new.latitud_impresa, new.longitud_impresa, new.clave_de_duplicado, new.duplicado_de, new.sin_ubicar_motivo)
     is distinct from
     (old.origen_linea, old.origen_anexo, old.origen_pagina, old.origen_fila, old.origen_archivo, old.origen_texto,
      old.latitud_impresa, old.longitud_impresa, old.clave_de_duplicado, old.duplicado_de, old.sin_ubicar_motivo) then
    raise exception 'bienes.bienes: el origen de un bien en los anexos del PBCP no cambia'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger origen_inmutable before update on bienes
  for each row execute function bienes.origen_inmutable();

-- REQ-BIE-002: una versión puede quedar sin ubicar (por línea, sin ramal, km ni coordenadas) cuando sale de una fila
-- de un anexo que no se pudo ubicar. Un vehículo o una máquina vial siempre van por línea: nunca quedan sin ubicar.
alter table versiones_bien
  add column sin_ubicar boolean not null default false,
  drop constraint ubicacion_segun_tipo,
  add constraint ubicacion_segun_tipo check (coalesce(
    case
      when sin_ubicar then tipo not in ('vehiculo', 'maquina_vial') and ramal is null and lat is null
      when tipo in ('vehiculo', 'maquina_vial') then ramal is null and lat is null
      when tipo = 'inmueble' then ramal is not null or lat is not null
      else ramal is not null and lat is null
    end, false));
