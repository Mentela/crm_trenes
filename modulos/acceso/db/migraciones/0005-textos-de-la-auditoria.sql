-- Los textos que la auditoría referencia sin copiarlos (T1-502; Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6;
-- `plan/decisiones.md`, 2026-12-25). La cadena de auditoría no se puede corregir y sale entera en la exportación final: un
-- texto que puede nombrar a una persona se guarda acá y el registro auditado lleva «[reservado]», el id de la fila y qué
-- dato era. Reglas en `src/dominio/textosEnLaAuditoria.ts`; lo escribe `src/aplicacion/textosDeLaAuditoria.ts`, en la misma
-- transacción que el cambio y su auditoría.
--
-- Agrega una tabla y comentarios: no toca ninguna fila ni ningún registro de auditoría que ya exista. Lo auditado antes de
-- esta migración sigue como estaba.

create table textos_de_la_auditoria (
  id text primary key check (id ~ '^tau_[0-9a-f-]{36}$'),
  -- El `recurso` del registro de auditoría que nombra esta fila. La fila se autoriza por él: no lleva operador ni línea,
  -- porque las versiones son de toda la concesión.
  recurso text not null check (btrim(recurso) <> ''),
  -- Qué dato es, sin su lugar en la lista (`adendas[].referencia`): el lugar va en la auditoría, junto al id.
  campo text not null check (btrim(campo) <> ''),
  texto text not null check (btrim(texto) <> ''),
  empresa_id text not null check (btrim(empresa_id) <> ''),
  -- Contrato 24.3.3: la del registro de donde sale.
  conservar_hasta date not null,
  -- Quién hizo el cambio con el que se guardó. Con un registro anterior a esta tabla, no es quien escribió el texto.
  registrado_por text not null check (btrim(registrado_por) <> ''),
  registrado_en timestamptz not null default now()
);

create index textos_de_la_auditoria_por_recurso on textos_de_la_auditoria (recurso);
create index textos_de_la_auditoria_por_empresa on textos_de_la_auditoria (empresa_id);

create trigger rechazar_borrado before delete on textos_de_la_auditoria
  for each row execute function acceso.rechazar_borrado();
create trigger rechazar_truncate before truncate on textos_de_la_auditoria
  for each statement execute function acceso.rechazar_borrado();
create trigger rechazar_cambio before update on textos_de_la_auditoria
  for each row execute function acceso.rechazar_cambio();

-- ADR 0011: la aplicación lee y agrega; no cambia ni borra.
select plataforma.otorgar_a_app('textos_de_la_auditoria', array['select', 'insert']);

-- Ley 25.326: las columnas de donde salen esos textos no salen en una exportación sin datos reservados (`@crm/db`,
-- comentario `reservado`). Con los reservados sale todo.
comment on column textos_de_la_auditoria.texto is
  'reservado: puede nombrar a una persona (Ley 25.326). Ninguna ruta lo muestra.';
comment on column operadores.razon_social is
  'reservado: el operador puede ser una persona (Ley 25.326)';
comment on column operadores.rnof_numero is
  'reservado: identifica al operador, que puede ser una persona (Ley 25.326)';
comment on column operadores.rnof_constancia is
  'reservado: texto libre, puede nombrar al operador o a quien firmó el acto (Ley 25.326)';
comment on column solicitudes.descripcion is
  'reservado: texto libre, puede nombrar a una persona (Ley 25.326)';
comment on column convenios.clausula_acceso is
  'reservado: texto libre, puede nombrar a una de las partes (Ley 25.326)';
comment on column convenios.clausula_seguridad_y_mantenimiento is
  'reservado: texto libre, puede nombrar a una de las partes (Ley 25.326)';
comment on column convenios.clausula_peaje is
  'reservado: texto libre, puede nombrar a una de las partes (Ley 25.326)';
comment on column convenios.clausula_resolucion_de_conflictos is
  'reservado: texto libre, puede nombrar a una de las partes o a un árbitro (Ley 25.326)';
comment on column adendas.referencia is
  'reservado: texto libre, puede nombrar a quien firmó la adenda (Ley 25.326)';
comment on column versiones.titulo is
  'reservado: texto libre, puede nombrar a una persona (Ley 25.326)';
comment on column versiones.referencia is
  'reservado: texto libre, puede nombrar a una persona (Ley 25.326)';
comment on column versiones.constancia_de_presentacion is
  'reservado: texto libre, puede nombrar a quien presentó o recibió la nota (Ley 25.326)';
comment on column versiones.acto_de_aprobacion is
  'reservado: texto libre, puede nombrar a quien firmó el acto (Ley 25.326)';
comment on column versiones.constancia_de_respuesta is
  'reservado: texto libre, puede nombrar a quien firmó la respuesta (Ley 25.326)';
