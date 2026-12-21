-- Límite de frecuencia de las cargas de fotos de las observaciones, por usuario (T1-273; REQ-BIE-005; contrato 6.1.3 y
-- 6.1.5; ADR 0002: el almacén de las fotos es COMPLIANCE y lo que se sube no se borra).
--
-- `registrarObservacion` y `agregarFotos` cuentan, con un candado de transacción por usuario, las fotos que el usuario
-- registró en la ventana (cualquiera sea su estado): el índice por quién y cuándo las registró sostiene ese conteo.
--
-- El rechazo por el tope se audita a lo sumo una vez por usuario y por ventana, así el tope acota también el
-- crecimiento de la auditoría (como `verificarParaTerceros`, T1-212). El módulo no lee la auditoría (es de otro
-- esquema): cada rechazo auditado deja acá su marca, y el siguiente se audita solo si no hay una de la ventana. Una marca
-- no cambia ni se borra: es la constancia de que ese rechazo se auditó.

create index fotos_de_observacion_por_quien_registra on fotos_de_observacion (registrada_por, registrada_en);

create table rechazos_de_cargas_de_fotos (
  id bigint generated always as identity primary key,
  -- `usuario:<id>`, el actor de la auditoría.
  actor text not null check (actor <> ''),
  rechazado_en timestamptz not null
);

create index rechazos_de_cargas_de_fotos_por_actor on rechazos_de_cargas_de_fotos (actor, rechazado_en);

create trigger rechazar_borrado before delete on rechazos_de_cargas_de_fotos
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on rechazos_de_cargas_de_fotos
  for each statement execute function bienes.rechazar_borrado();
create trigger constancia_inmutable before update on rechazos_de_cargas_de_fotos
  for each row execute function bienes.constancia_inmutable();

-- La aplicación (crm_app, ADR 0011) lee y agrega.
select plataforma.otorgar_a_app('rechazos_de_cargas_de_fotos', array['select', 'insert']);
