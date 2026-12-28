-- Los textos que la auditoría referencia sin copiarlos (T1-498; Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6; ADR 0015;
-- `plan/decisiones.md`, 2026-12-25). La cadena de auditoría no se puede corregir y sale entera en la exportación final: un
-- texto que puede nombrar a una persona se guarda acá y el registro auditado lleva «[reservado]», el id de la fila y qué
-- dato era. Reglas en `src/dominio/textosEnLaAuditoria.ts`; lo escribe `src/aplicacion/textosDeLaAuditoria.ts`, en la misma
-- transacción que el cambio y su auditoría.
--
-- La huella de lo que se envió a la AC tampoco va en la auditoría ni en el evento: con la de un texto corto se prueban
-- nombres hasta que una da igual. Va un compromiso con sal, y la sal y las huellas quedan en `huellas_de_la_auditoria`.
--
-- Agrega dos tablas y comentarios: no toca ninguna fila, ningún evento ni ningún registro de auditoría que ya exista. Lo
-- auditado antes de esta migración sigue como estaba; el valor vigente de un registro anterior y las huellas de un envío
-- anterior se guardan acá la próxima vez que ese registro se audita.

create table textos_de_la_auditoria (
  id text primary key check (id ~ '^tau_[0-9a-f-]{36}$'),
  -- El `recurso` del registro de auditoría que nombra esta fila.
  recurso text not null check (btrim(recurso) <> ''),
  -- Qué dato es, sin su lugar en la lista (`partes[]`): el lugar va en la auditoría, junto al id.
  campo text not null check (btrim(campo) <> ''),
  texto text not null check (btrim(texto) <> ''),
  empresa_id text not null check (btrim(empresa_id) <> ''),
  -- Quién hizo el cambio con el que se guardó. Con un registro anterior a esta tabla, no es quien escribió el texto.
  registrado_por text not null check (btrim(registrado_por) <> ''),
  registrado_en timestamptz not null default now(),
  -- La del registro auditado (REQ-AMB-021, contrato 24.3.3).
  conservar_hasta date not null
);

create index textos_de_la_auditoria_por_recurso on textos_de_la_auditoria (empresa_id, recurso);

create trigger rechazar_borrado before delete on textos_de_la_auditoria
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on textos_de_la_auditoria
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on textos_de_la_auditoria
  for each row execute function ambiente.rechazar_modificacion();

-- ADR 0011: la aplicación lee y agrega; no cambia ni borra.
select plataforma.otorgar_a_app('textos_de_la_auditoria', array['select', 'insert']);

-- Las huellas de cada envío a la AC, con su sal (el formato del compromiso está en `src/dominio/compromisoDeHuellas.ts`;
-- la escribe `src/aplicacion/huellasDeLaAuditoria.ts`). Una fila por envío, que se repite en cada auditoría del registro.
-- Toda la tabla es reservada: la exportación final sin los reservados no la lleva.
create table huellas_de_la_auditoria (
  id text primary key check (id ~ '^hau_[0-9a-f-]{36}$'),
  -- El `recurso` del registro de auditoría que nombra esta fila.
  recurso text not null check (btrim(recurso) <> ''),
  -- Distinta por fila: la misma sal en dos dejaría comparar sus huellas.
  sal text not null constraint una_sal_por_envio unique check (sal ~ '^[0-9a-f]{64}$'),
  -- `texto` y `conjunto`, los SHA-256 en hexadecimal de la constancia del envío. `coalesce`: un nulo pasaría el check.
  huellas jsonb not null check (
    jsonb_typeof(huellas) = 'object' and huellas - 'texto' - 'conjunto' = '{}'
    and coalesce(huellas ->> 'texto' ~ '^[0-9a-f]{64}$', false)
    and coalesce(huellas ->> 'conjunto' ~ '^[0-9a-f]{64}$', false)),
  empresa_id text not null check (btrim(empresa_id) <> ''),
  -- Quién hizo el cambio con el que se guardó. Con un envío anterior a esta tabla, no es quien lo envió.
  registrado_por text not null check (btrim(registrado_por) <> ''),
  registrado_en timestamptz not null default now(),
  -- La del registro auditado (REQ-AMB-021, contrato 24.3.3).
  conservar_hasta date not null
);

create index huellas_de_la_auditoria_por_recurso on huellas_de_la_auditoria (empresa_id, recurso);

create trigger rechazar_borrado before delete on huellas_de_la_auditoria
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on huellas_de_la_auditoria
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on huellas_de_la_auditoria
  for each row execute function ambiente.rechazar_modificacion();

select plataforma.otorgar_a_app('huellas_de_la_auditoria', array['select', 'insert']);

comment on table huellas_de_la_auditoria is
  'reservado: con estas huellas se puede confirmar un dato personal probando valores (Ley 25.326). La auditoría lleva el id de la fila y un compromiso con la sal.';
comment on column huellas_de_la_auditoria.sal is
  '32 bytes al azar en hexadecimal. Con ella el compromiso se comprueba; sin ella, no se puede probar un valor.';

-- Ley 25.326: las columnas de donde salen esos textos no salen en una exportación sin datos reservados (`@crm/db`,
-- comentario `reservado`). El reclamante y el contacto ya lo estaban (0010).
comment on column textos_de_la_auditoria.texto is
  'reservado: puede nombrar a una persona (Ley 25.326). Ninguna ruta lo muestra.';
comment on column reclamos_comunidad.descripcion is
  'reservado: texto libre, puede nombrar a quien reclama (Ley 25.326)';
comment on column reclamos_comunidad.respuesta is
  'reservado: texto libre, puede nombrar a quien reclama (Ley 25.326)';
comment on column registros_sociales.partes is
  'reservado: nombres de las partes de una reunión, un convenio o un permiso (Ley 25.326)';
comment on column registros_sociales.asunto is
  'reservado: texto libre, puede nombrar a las partes (Ley 25.326)';
comment on column versiones_sgas.responsable is
  'reservado: nombre del responsable del SGAS (Ley 25.326)';
comment on column legajos_ambientales.razon_social is
  'reservado: el tercero puede ser una persona humana (Ley 25.326)';
comment on column legajos_ambientales.cuit is
  'reservado: el tercero puede ser una persona humana (Ley 25.326)';
comment on column documentos_legajo.descripcion is
  'reservado: texto libre, puede nombrar al tercero o a su personal (Ley 25.326)';
comment on column asignaciones_legajo.objeto is
  'reservado: texto libre, una obra o un inmueble puede llevar el nombre de una persona (Ley 25.326)';
comment on column licencias.objeto is
  'reservado: texto libre, una obra o una instalación puede llevar el nombre de una persona (Ley 25.326)';
comment on column licencias.objeto_clave is
  'reservado: el objeto normalizado, dice lo mismo (Ley 25.326)';
comment on column inspecciones_ambientales.sitio_nombre is
  'reservado: texto libre, una obra o un obrador puede llevar el nombre de una persona (Ley 25.326)';
comment on column inspecciones_ambientales.responsable is
  'reservado: nombre de quien inspeccionó (Ley 25.326)';
comment on column evidencias_inspeccion.descripcion is
  'reservado: texto libre, puede nombrar a una persona (Ley 25.326)';
comment on column acciones_correctivas.responsable is
  'reservado: nombre del responsable (Ley 25.326)';
comment on column acciones_correctivas.analisis_de_causa is
  'reservado: texto libre, puede nombrar a quien causó el desvío (Ley 25.326)';
comment on column acciones_correctivas.descripcion is
  'reservado: texto libre, puede nombrar a quien la hace (Ley 25.326)';
comment on column evidencias_accion_correctiva.descripcion is
  'reservado: texto libre, puede nombrar a una persona (Ley 25.326)';
comment on column verificaciones_eficacia.observaciones is
  'reservado: texto libre, puede nombrar a una persona (Ley 25.326)';
comment on column remediaciones_pasivos.responsable is
  'reservado: nombre del responsable (Ley 25.326)';
comment on column remediaciones_pasivos.acciones is
  'reservado: texto libre, puede nombrar a quien las hace (Ley 25.326)';
comment on column evidencias_remediacion.descripcion is
  'reservado: texto libre, puede nombrar a una persona (Ley 25.326)';
comment on column incidentes_ambientales.impacto_descripcion is
  'reservado: texto libre, puede nombrar a un afectado (Ley 25.326)';
comment on column medidas_contencion.responsable is
  'reservado: nombre del responsable (Ley 25.326)';
comment on column medidas_contencion.descripcion is
  'reservado: texto libre, puede nombrar a quien la aplicó (Ley 25.326)';
comment on column evidencias_medida_contencion.descripcion is
  'reservado: texto libre, puede nombrar a una persona (Ley 25.326)';
comment on column avisos_seguridad_trabajo.destinatario is
  'reservado: nombre de a quién se avisó (Ley 25.326)';
comment on column avisos_seguridad_trabajo.constancia is
  'reservado: texto libre, puede nombrar a quien recibió el aviso (Ley 25.326)';
comment on column retiros_residuos.obra is
  'reservado: texto libre, una obra puede llevar el nombre de una persona (Ley 25.326)';
comment on column retiros_residuos.transportista is
  'reservado: el transportista puede ser una persona humana (Ley 25.326)';
comment on column retiros_residuos.destino is
  'reservado: el operador del destino puede ser una persona humana (Ley 25.326)';
comment on column pedidos_informacion.requirente is
  'reservado: puede ser el nombre de un funcionario (Ley 25.326)';
comment on column pedidos_informacion.asunto is
  'reservado: texto libre, puede nombrar a una persona (Ley 25.326)';
comment on column documentos_pedido_informacion.descripcion is
  'reservado: texto libre, puede nombrar a una persona (Ley 25.326)';
comment on column respuestas_pedido_informacion.texto is
  'reservado: texto libre, puede nombrar a una persona (Ley 25.326)';
comment on column comunicaciones_pasivo.texto is
  'reservado: texto libre, puede nombrar a una persona (Ley 25.326)';
-- La huella prueba qué se envió y queda acá entera; en claro serviría para probar qué decía un texto corto.
comment on column respuestas_pedido_informacion.texto_huella is
  'reservado: la huella de un texto corto se adivina probando (Ley 25.326)';
comment on column respuestas_pedido_informacion.huella is
  'reservado: se calcula con la huella del texto y datos que están a la vista: sirve para probarlo (Ley 25.326)';
comment on column comunicaciones_pasivo.texto_huella is
  'reservado: la huella de un texto corto se adivina probando (Ley 25.326)';
comment on column comunicaciones_pasivo.huella is
  'reservado: se calcula con la huella del texto y datos que están a la vista: sirve para probarlo (Ley 25.326)';
