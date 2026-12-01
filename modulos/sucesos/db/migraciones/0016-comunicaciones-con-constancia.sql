-- Comunicaciones con constancia del hecho relevante, del arrollamiento y del informe a pasajeros (T1-73; REQ-SUC-006,
-- REQ-SUC-026 y REQ-SUC-028). La tabla `comunicaciones_del_suceso` es de T1-21 (0002-suceso.sql); acá se le suma el
-- destino de la derivación al que fue cada envío (`DESTINOS` de `src/dominio/derivacion.ts`) y su papel
-- (destinatario o copia), y se exige que cada tipo vaya una sola vez a cada destino. `destinatario` es la dirección o
-- la mesa a la que se envió; `constancia`, la de recepción si se tiene; `huella`, el SHA-256 del texto enviado.
--
-- Las filas de antes (sin destino) siguen valiendo: el destino es null solo para ellas.

alter table comunicaciones_del_suceso
  add column destino text check (destino ~ '^[a-z][a-z_]*$'),
  add column papel text check (papel in ('destinatario', 'copia')),
  add constraint destino_con_papel check ((destino is null) = (papel is null));

-- Contrato 24.3.1, CCT LF art. 34 y Acuerdo Marco SOFSE arts. 7 y 8: una comunicación por tipo y destino. Lo enviado
-- no se reescribe; una rectificación sería otro tipo de comunicación (no la cubre T1-73).
create unique index una_comunicacion_por_destino on comunicaciones_del_suceso (suceso_id, tipo, destino)
  where destino is not null;

create index comunicaciones_del_suceso_por_tipo on comunicaciones_del_suceso (tipo, id);

-- Lo enviado no cambia: tampoco el destino ni el papel.
create or replace function sucesos.comunicacion_inmutable() returns trigger
language plpgsql as $$
begin
  if (new.tipo, new.destinatario, new.canal, new.asunto, new.texto, new.huella, new.destino, new.papel)
      is distinct from (old.tipo, old.destinatario, old.canal, old.asunto, old.texto, old.huella, old.destino, old.papel)
    or (old.enviada_en is not null and new.enviada_en is distinct from old.enviada_en)
    or (old.constancia is not null and new.constancia is distinct from old.constancia) then
    raise exception 'sucesos.%: lo comunicado no cambia; corregí con otra comunicación', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
