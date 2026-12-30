-- Los textos que la auditoría referencia sin copiarlos (T1-500; Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6; ADR 0015;
-- `plan/decisiones.md`, 2026-12-25). La cadena de auditoría no se puede corregir y sale entera en la exportación final: un
-- texto que puede nombrar a una persona se guarda acá y el registro auditado lleva «[reservado]», el id de la fila y qué
-- dato era. Reglas en `src/dominio/textosEnLaAuditoria.ts`; lo escribe `src/aplicacion/textosDeLaAuditoria.ts`, en la misma
-- transacción que el cambio y su auditoría.
--
-- Agrega una tabla, una columna optativa y comentarios: no cambia ninguna fila ni ningún registro de auditoría que ya
-- exista. Lo cargado y auditado antes de esta migración sigue como estaba.

create table textos_de_la_auditoria (
  id text primary key check (id ~ '^trf_[0-9a-f-]{36}$'),
  -- El `recurso` del registro de auditoría que nombra esta fila. La fila se autoriza por él, como el registro.
  recurso text not null check (btrim(recurso) <> ''),
  -- Qué dato es, sin su lugar en la lista (`fuente.fotos[].nombre`): el lugar va en la auditoría, junto al id.
  campo text not null check (btrim(campo) <> ''),
  texto text not null check (btrim(texto) <> ''),
  -- La red no es de una empresa (ADR 0009 §2): se ubica por su línea.
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  -- Quién hizo el cambio con el que se guardó. Con un registro anterior a esta tabla, no es quien escribió el texto.
  registrado_por text not null check (btrim(registrado_por) <> ''),
  registrado_en timestamptz not null default now()
);

create index textos_de_la_auditoria_por_recurso on textos_de_la_auditoria (recurso);

create trigger rechazar_edicion before update on textos_de_la_auditoria
  for each row execute function red_ferroviaria.rechazar_edicion();
create trigger rechazar_borrado before delete on textos_de_la_auditoria
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on textos_de_la_auditoria
  for each statement execute function red_ferroviaria.rechazar_borrado();

-- ADR 0011: la aplicación lee y agrega; no cambia ni borra.
select plataforma.otorgar_a_app('textos_de_la_auditoria', array['select', 'insert']);

-- El documento de quien dio la conformidad va en su fila de la tabla. `null`: el acta no lo dice, o la conformidad es de
-- antes de esta migración, que lo guardaba junto con el nombre en `representante`: ahí queda, sin partir el texto.
alter table conformidades_de_correcciones add column documento_id text references textos_de_la_auditoria (id);
comment on column conformidades_de_correcciones.documento_id is
  'La fila de textos_de_la_auditoria con el documento del representante; null si no se cargó o es anterior a T1-500';

-- Ley 25.326: las columnas de donde salen esos textos no salen en una exportación sin datos reservados (`@crm/db`,
-- comentario `reservado`).
comment on column textos_de_la_auditoria.texto is
  'reservado: puede nombrar a una persona (Ley 25.326). Ninguna ruta lo muestra.';
comment on column calificaciones_de_obras_de_arte.inspector is
  'reservado: nombre de quien inspeccionó (Ley 25.326)';
comment on column desvios_particulares.titular is
  'reservado: puede ser una persona (Ley 25.326)';
comment on column desvios_particulares.descripcion is
  'reservado: texto libre, puede nombrar al titular del desvío (Ley 25.326)';
comment on column acciones_legales_de_pasos.tipo is
  'reservado: texto libre, puede nombrar a la otra parte de la acción (Ley 25.326)';
comment on column acciones_legales_de_pasos.constancia is
  'reservado: texto libre, la carátula de un expediente nombra a las partes (Ley 25.326)';
comment on column senales_colocadas_en_pasos.constancia is
  'reservado: texto libre, puede nombrar a quien firmó la orden o el acta (Ley 25.326)';
comment on column discrepancias_del_informe_inicial.fotos is
  'reservado: lleva el nombre de cada archivo, que puede nombrar a una persona (Ley 25.326)';
comment on column importaciones.archivo is
  'reservado: nombre del archivo importado, puede nombrar a una persona (Ley 25.326)';
comment on column importaciones.informe is
  'reservado: repite el nombre del archivo importado (Ley 25.326)';
comment on column tramos_del_listado.archivo is
  'reservado: nombre del archivo importado, puede nombrar a una persona (Ley 25.326)';
comment on column filas_del_anexo_iii.archivo is
  'reservado: nombre del archivo importado, puede nombrar a una persona (Ley 25.326)';
comment on column filas_de_activos_lineales.archivo is
  'reservado: nombre del archivo importado, puede nombrar a una persona (Ley 25.326)';
comment on column coordenadas_de_puntos.archivo is
  'reservado: nombre del archivo importado, puede nombrar a una persona (Ley 25.326)';
comment on column pasos_a_nivel.archivo is
  'reservado: nombre del archivo importado, puede nombrar a una persona (Ley 25.326)';
comment on column obras_de_arte.archivo is
  'reservado: nombre del archivo importado, puede nombrar a una persona (Ley 25.326)';
