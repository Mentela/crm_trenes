-- Lo que los casos de uso del expediente (T1-24; REQ-SUC-008 y REQ-SUC-011) guardan además de lo de 0003:
--
-- - Los datos del suceso que deciden qué documentos exige el expediente y que el alta no registra
--   (`SucesoParaExpediente` de `dominio/expediente.ts`): si involucra un tren de un operador (SO-001 IV.4.5 y
--   SO-PE-001 V.5: acta conjunta), si hubo daños (SO-PE-001 V.3.7: planilla /04) y si fue en un paso a nivel o un cruce
--   irregular (SO-PE-001 V.3.3). Con su versión, para la edición concurrente.
-- - La presentación a Seguridad Operacional se registra una sola vez y después el expediente no cambia (técnico 8.3.2 y
--   8.3.3; SO-PE-001 V.1.11): lo presentado queda como se presentó.
-- - La marca `reservado` de los documentos con datos personales (Ley 25.326): el informe /03 (testigos y víctimas) y la
--   denuncia o exposición civil. La pone la base según el tipo, así ningún alta la puede olvidar; su contenido (en
--   `versiones_de_documento`) no sale por ninguna ruta general y queda fuera de la exportación (T1-56). El pedido de
--   informe /06 y el descargo /07 van en sus propias tablas (T1-25).

alter table expedientes_del_suceso
  add column con_operador boolean not null default false,
  add column con_danos boolean not null default false,
  add column paso_a_nivel text check (paso_a_nivel in ('regular', 'cruce_irregular')),
  add column version integer not null default 1 check (version >= 1);

-- Un expediente presentado no cambia: solo se extiende su conservación.
create function sucesos.expediente_presentado_inmutable() returns trigger
language plpgsql as $$
begin
  if old.presentado_en is not null
      and (to_jsonb(new) - 'conservar_hasta') is distinct from (to_jsonb(old) - 'conservar_hasta') then
    raise exception 'sucesos.%: el expediente % ya se presentó y no cambia', tg_table_name, old.id
      using errcode = 'insufficient_privilege',
            hint = 'Técnico 8.3.2 y 8.3.3: lo presentado a Seguridad Operacional queda como se presentó';
  end if;
  return new;
end;
$$;

create trigger expediente_presentado_inmutable before update on expedientes_del_suceso
  for each row execute function sucesos.expediente_presentado_inmutable();

-- `reservado` lo decide el tipo (`DOCUMENTOS_RESERVADOS` de `dominio/expediente.ts`).
create function sucesos.documento_reservado() returns trigger
language plpgsql as $$
begin
  new.reservado := new.tipo in ('informe_tercero', 'denuncia');
  return new;
end;
$$;

alter table documentos_del_suceso add column reservado boolean not null default false;

-- Los documentos ya cargados se marcan según su tipo. `rechazar_cambio` no deja tocar un documento: se apaga solo para
-- esta marca, dentro de la migración.
alter table documentos_del_suceso disable trigger rechazar_cambio;
update documentos_del_suceso set reservado = tipo in ('informe_tercero', 'denuncia');
alter table documentos_del_suceso enable trigger rechazar_cambio;

alter table documentos_del_suceso
  add constraint reservado_por_tipo check (reservado = (tipo in ('informe_tercero', 'denuncia')));

create trigger documento_reservado before insert on documentos_del_suceso
  for each row execute function sucesos.documento_reservado();

comment on column documentos_del_suceso.reservado is
  'reservado: el contenido de sus versiones tiene datos personales (Ley 25.326). Solo lo lee una consulta auditada (T1-87).';
comment on column versiones_de_documento.contenido is
  'reservado si el documento lo es (documentos_del_suceso.reservado): fuera de la exportación general (T1-56).';

-- Listado de expedientes pendientes y presentados.
create index expedientes_del_suceso_por_presentacion on expedientes_del_suceso (presentado_en);
