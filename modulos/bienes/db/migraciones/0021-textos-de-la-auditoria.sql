-- Los textos que la auditoría referencia sin copiarlos (T1-499; Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6; ADR 0015;
-- `plan/decisiones.md`, 2026-12-25). La cadena de auditoría no se puede corregir y sale entera en la exportación final: un
-- texto que puede nombrar a una persona se guarda acá y el registro auditado lleva «[reservado]», el id de la fila y qué
-- dato era. Reglas en `src/dominio/textosEnLaAuditoria.ts`; lo escribe `src/aplicacion/textosDeLaAuditoria.ts`, en la misma
-- transacción que el cambio y su auditoría.
--
-- Agrega una tabla y comentarios: no toca ninguna fila ni ningún registro de auditoría que ya exista. Lo auditado antes de
-- esta migración sigue como estaba.

create table textos_de_la_auditoria (
  id text primary key check (id ~ '^tau_[0-9a-f-]{36}$'),
  -- El `recurso` del registro de auditoría que nombra esta fila. La fila se autoriza por él, como el registro.
  recurso text not null check (btrim(recurso) <> ''),
  -- Qué dato es, sin su lugar en la lista (`fotos[].autor`): el lugar va en la auditoría, junto al id.
  campo text not null check (btrim(campo) <> ''),
  texto text not null check (btrim(texto) <> ''),
  empresa_id text not null check (btrim(empresa_id) <> ''),
  -- Quién hizo el cambio con el que se guardó. Con un registro anterior a esta tabla, no es quien escribió el texto.
  registrado_por text not null check (btrim(registrado_por) <> ''),
  registrado_en timestamptz not null default now()
);

create index textos_de_la_auditoria_por_recurso on textos_de_la_auditoria (recurso);

create trigger rechazar_borrado before delete on textos_de_la_auditoria
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on textos_de_la_auditoria
  for each statement execute function bienes.rechazar_borrado();
create trigger constancia_inmutable before update on textos_de_la_auditoria
  for each row execute function bienes.constancia_inmutable();

-- ADR 0011: la aplicación lee y agrega; no cambia ni borra.
select plataforma.otorgar_a_app('textos_de_la_auditoria', array['select', 'insert']);

-- Ley 25.326: las columnas de donde salen esos textos, y las copias congeladas que los llevan adentro, no salen en una
-- exportación sin datos reservados (`@crm/db`, comentario `reservado`).
comment on column textos_de_la_auditoria.texto is
  'reservado: puede nombrar a una persona (Ley 25.326). Ninguna ruta lo muestra.';
comment on column bienes.origen_archivo is
  'reservado: nombre del archivo importado, puede nombrar a una persona (Ley 25.326)';
comment on column relevamientos.responsable is
  'reservado: nombre de quien relevó (Ley 25.326)';
comment on column relevamientos.estado_juridico is
  'reservado: texto libre, puede nombrar a las partes de un litigio (Ley 25.326)';
comment on column relevamientos.contratos_y_gravamenes is
  'reservado: textos libres, pueden nombrar a la otra parte de un contrato (Ley 25.326)';
comment on column fotos_de_observacion.autor is
  'reservado: nombre de quien sacó la foto (Ley 25.326)';
comment on column fotos_de_observacion.nombre is
  'reservado: nombre del archivo, puede nombrar a una persona (Ley 25.326)';
comment on column ocupaciones.detalle is
  'reservado: texto libre, puede nombrar a quien ocupa el inmueble (Ley 25.326)';
comment on column reclamos_de_la_ac.descripcion is
  'reservado: texto libre, puede nombrar a quien reclama (Ley 25.326)';
comment on column informes_conjuntos.contenido is
  'reservado: copia congelada de los relevamientos, las observaciones y las ocupaciones, con sus datos de personas (Ley 25.326)';
comment on column inventarios_iniciales.contenido is
  'reservado: copia congelada del informe conjunto, con los mismos datos de personas (Ley 25.326)';
