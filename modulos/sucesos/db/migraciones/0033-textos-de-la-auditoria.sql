-- Los textos que la auditoría referencia sin copiarlos (T1-473; REQ-SUC-016; Ley 25.326, arts. 4 y 10; contrato 24.3.3;
-- técnico 9.2.6). La cadena de auditoría no se puede corregir y sale entera en la exportación final: un texto que no está
-- en ninguna otra parte y puede nombrar a una persona se guarda acá, y el registro auditado lleva el id de la fila y qué
-- dato es. Reglas en `src/dominio/textosEnLaAuditoria.ts`; lo escribe `src/aplicacion/textosDeLaAuditoria.ts`, en la misma
-- transacción que el cambio y su auditoría.
--
-- - `valor_anterior`: lo que decía un texto antes de una edición, que su tabla ya no tiene.
-- - `acceso`: la autoridad y el motivo con que se pidió un expediente, y el motivo de una lectura de datos reservados.
--
-- Inalterable, como las demás: no se borra ni se cambia, y su conservación, la del dato de origen, solo se extiende. No
-- toca los registros de auditoría que ya existen, que son inalterables.

create table textos_de_la_auditoria (
  id text primary key check (id ~ '^tau_[0-9a-f-]{36}$'),
  tipo text not null check (tipo in ('valor_anterior', 'acceso')),
  -- El `recurso` del registro de auditoría que nombra esta fila, y dónde estaba el texto: su ruta en el `antes` de ese
  -- registro (`noAplica[0].fundamento`) o el campo del pedido (`motivo`).
  recurso text not null check (btrim(recurso) <> ''),
  campo text not null check (btrim(campo) <> ''),
  texto text not null,
  -- Lo del suceso se autoriza por él, como las demás tablas que cuelgan de un suceso; lo demás (el plan de respuesta), por
  -- su empresa y su ubicación.
  suceso_id text references sucesos (id),
  empresa_id text check (btrim(empresa_id) <> ''),
  linea text,
  ramal text,
  conservar_hasta date not null,
  registrado_por text not null check (btrim(registrado_por) <> ''),
  registrado_en timestamptz not null default now(),
  constraint del_suceso_o_de_la_linea check (
    case when suceso_id is null then empresa_id is not null and linea is not null
      else empresa_id is null and linea is null and ramal is null end)
);

create index textos_de_la_auditoria_por_suceso on textos_de_la_auditoria (suceso_id) where suceso_id is not null;
create index textos_de_la_auditoria_por_recurso on textos_de_la_auditoria (recurso);

comment on column textos_de_la_auditoria.texto is
  'reservado: texto libre, puede nombrar a una persona (Ley 25.326). Ninguna ruta de consulta lo muestra; el valor anterior sale en el expediente con incluirReservados.';

create trigger rechazar_borrado before delete on textos_de_la_auditoria
  for each row execute function sucesos.rechazar_borrado();
create trigger rechazar_truncate before truncate on textos_de_la_auditoria
  for each statement execute function sucesos.rechazar_borrado();
create trigger conservacion_no_se_acorta before update of conservar_hasta on textos_de_la_auditoria
  for each row execute function sucesos.conservacion_no_se_acorta();
create trigger rechazar_cambio before update on textos_de_la_auditoria
  for each row execute function sucesos.rechazar_cambio();
-- Como las demás tablas inalterables: el UPDATE es solo para extender la conservación; lo demás lo rechaza el trigger.
select plataforma.otorgar_a_app('sucesos.textos_de_la_auditoria'::regclass, array['select', 'insert', 'update']);
