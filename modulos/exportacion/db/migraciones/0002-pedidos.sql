-- Pedido de exportación completa del final de la concesión (REQ-PLA-011; técnico 9.2.6: entregar datos,
-- configuraciones y bases al finalizar). ADR 0016, opción A: el pedido vive en este módulo; `apps/worker` lo hace
-- correr con el rol `crm_exportacion` (ADR 0015) y avanza su estado por la capa de aplicación del módulo, con
-- `crm_app`, nunca escribiendo la tabla directo.
--
-- El archivo lleva todos los datos reservados de la concesión: lo aprueba otra persona con rol `administracion` de la
-- misma empresa antes de que corra (cuatro ojos, plan/decisiones.md, 2026-11-30). La base lo sostiene aunque el código
-- fallara:
--   - `pedido_nace_pedido` (before insert): un pedido solo nace en `pedido`, sin resolver, sin archivo y sin intentos.
--   - `pedido_sin_retroceso` (before update): campos congelados, solo las transiciones válidas (la misma tabla que
--     `src/dominio/pedido.ts`), el reintento suma un intento, al resolver quien resuelve no es quien pidió y es de la
--     misma empresa, el rechazo lleva motivo y la falla también.
--   - Los `check` de la tabla, que valen en cualquier estado.
-- El `check` `resuelto_por <> pedido_por` no alcanza: con `resuelto_por` nulo da `null` y pasa. Por eso la regla de
-- cuatro ojos va en el trigger, con `is not null` e `is distinct from`.
--
-- Errores: 23514 (check_violation) para lo incoherente o incompleto; 42501 (insufficient_privilege) para lo que no se
-- permite: volver atrás, cambiar lo congelado o resolver el pedido propio.
--
-- Multiempresa (contrato 7.2.10.2): cada fila lleva `empresa_id`, con índice. La exportación es de toda la concesión:
-- no tiene línea ni ramal.

create table pedidos (
  id uuid primary key,
  empresa_id text not null check (btrim(empresa_id) <> ''),
  -- Quién lo pidió: el id del usuario (rol `administracion`, lo controla la ruta; ADR 0004).
  pedido_por text not null check (btrim(pedido_por) <> ''),
  -- Por ahora solo la exportación completa: todos los esquemas de la aplicación (técnico 9.2.6).
  alcance text not null default 'completa' constraint alcance_conocido check (alcance = 'completa'),
  -- Si el archivo lleva los datos reservados (`incluirReservados` de T1-56; Ley 25.326).
  incluye_reservados boolean not null,
  -- Por qué se pide (la entrega a la CNRT al final de la concesión, una prueba de la entrega).
  motivo text not null check (btrim(motivo) <> '' and length(motivo) <= 2000),
  estado text not null default 'pedido' constraint estado_conocido
    check (estado in ('pedido', 'aprobado', 'rechazado', 'en-curso', 'listo', 'fallido', 'vencido')),
  pedido_en timestamptz not null default now(),

  -- Resolución (aprobado o rechazado): quién, de qué empresa, cuándo y con qué motivo (obligatorio al rechazar).
  resuelto_por text check (btrim(resuelto_por) <> ''),
  resuelto_por_empresa text,
  resuelto_en timestamptz,
  motivo_de_resolucion text check (length(motivo_de_resolucion) <= 2000),

  -- El trabajo: intentos (cada entrada en `en-curso` suma uno) y fecha del último.
  intentos integer not null default 0 check (intentos >= 0),
  en_curso_en timestamptz,

  -- El archivo, cuando está `listo`: clave y versión en el almacén de exportaciones (T1-125), hasta cuándo se puede
  -- descargar (`vence_el`, que usa `marcarVencido` de T1-149) y el manifiesto único de huellas (T1-56).
  clave text check (btrim(clave) <> '' and length(clave) <= 1024),
  version text check (btrim(version) <> '' and length(version) <= 1024),
  vence_el timestamptz,
  manifiesto jsonb,
  listo_en timestamptz,

  -- La falla, cuando está `fallido`.
  motivo_de_falla text check (length(motivo_de_falla) <= 4000),
  fallido_en timestamptz,

  vencido_en timestamptz,

  -- Quien resuelve es de la misma empresa que el pedido (cuatro ojos). Con nulo pasa: lo cubre `resolucion_completa`.
  constraint resuelto_por_la_misma_empresa check (resuelto_por_empresa = empresa_id),
  constraint resolucion_completa check (num_nulls(resuelto_por, resuelto_por_empresa, resuelto_en) in (0, 3)),
  -- Todo pedido que ya no está en `pedido` fue resuelto por alguien.
  constraint resuelto_si_ya_no_esta_pedido check (estado = 'pedido' or resuelto_por is not null),
  constraint rechazado_con_motivo check (estado <> 'rechazado' or btrim(coalesce(motivo_de_resolucion, '')) <> ''),
  constraint en_curso_con_intento check (estado <> 'en-curso' or (intentos >= 1 and en_curso_en is not null)),
  constraint listo_con_archivo check (estado <> 'listo' or num_nulls(clave, version, vence_el, manifiesto, listo_en) = 0),
  constraint fallido_con_motivo
    check (estado <> 'fallido' or (btrim(coalesce(motivo_de_falla, '')) <> '' and fallido_en is not null)),
  constraint vencido_con_fecha check (estado <> 'vencido' or vencido_en is not null)
);

-- Los pedidos de la empresa por estado (los pendientes de aprobar, T1-148).
create index pedidos_por_empresa on pedidos (empresa_id, estado, pedido_en);

-- ADR 0016: un pedido solo nace en `pedido`. Un insert directo en `aprobado` o `listo`, o con la resolución, el
-- archivo, la falla o intentos ya cargados, saltearía los cuatro ojos.
create function exportacion.pedido_nace_pedido() returns trigger
language plpgsql as $$
begin
  if new.estado <> 'pedido'
     or new.intentos <> 0
     or num_nonnulls(new.resuelto_por, new.resuelto_por_empresa, new.resuelto_en, new.motivo_de_resolucion,
                     new.en_curso_en, new.clave, new.version, new.vence_el, new.manifiesto, new.listo_en,
                     new.motivo_de_falla, new.fallido_en, new.vencido_en) > 0 then
    raise exception 'exportacion.%: un pedido nace en estado pedido, sin resolver, sin archivo y sin intentos',
      tg_table_name
      using errcode = 'check_violation',
            hint = 'Lo aprueba otra persona de la misma empresa y después corre el trabajo (ADR 0016)';
  end if;
  return new;
end;
$$;

create trigger pedido_nace_pedido before insert on pedidos
  for each row execute function exportacion.pedido_nace_pedido();

-- ADR 0016 y plan/decisiones.md (cuatro ojos): congelados, transiciones válidas y resolución por otra persona.
create function exportacion.pedido_sin_retroceso() returns trigger
language plpgsql as $$
begin
  -- Lo que define el pedido no cambia nunca.
  if (new.id, new.empresa_id, new.pedido_por, new.alcance, new.incluye_reservados, new.motivo, new.pedido_en)
     is distinct from
     (old.id, old.empresa_id, old.pedido_por, old.alcance, old.incluye_reservados, old.motivo, old.pedido_en) then
    raise exception 'exportacion.%: no cambian la empresa, quién lo pidió, el alcance, los reservados, el motivo ni la fecha del pedido %',
      tg_table_name, old.id
      using errcode = 'insufficient_privilege';
  end if;

  -- La resolución se fija una sola vez, al salir de `pedido`; la clave y la versión del archivo, al quedar listo.
  if old.estado <> 'pedido'
     and (new.resuelto_por, new.resuelto_por_empresa, new.resuelto_en, new.motivo_de_resolucion)
         is distinct from (old.resuelto_por, old.resuelto_por_empresa, old.resuelto_en, old.motivo_de_resolucion) then
    raise exception 'exportacion.%: la resolución del pedido % ya está fijada', tg_table_name, old.id
      using errcode = 'insufficient_privilege';
  end if;
  if (old.clave is not null and new.clave is distinct from old.clave)
     or (old.version is not null and new.version is distinct from old.version) then
    raise exception 'exportacion.%: la clave y la versión del archivo del pedido % ya están fijadas', tg_table_name,
      old.id
      using errcode = 'insufficient_privilege';
  end if;

  -- Solo las transiciones válidas, nunca hacia atrás. Ningún estado pasa a sí mismo salvo el reintento en curso.
  if not ((old.estado = 'pedido' and new.estado in ('aprobado', 'rechazado'))
          or (old.estado = 'aprobado' and new.estado in ('en-curso', 'fallido'))
          or (old.estado = 'en-curso' and new.estado in ('en-curso', 'listo', 'fallido'))
          or (old.estado = 'listo' and new.estado = 'vencido')) then
    raise exception 'exportacion.%: el pedido % no pasa de % a %', tg_table_name, old.id, old.estado, new.estado
      using errcode = 'insufficient_privilege',
            hint = 'pedido → aprobado | rechazado; aprobado → en-curso | fallido; en-curso → en-curso | listo | fallido; listo → vencido';
  end if;

  -- Cada entrada en `en-curso` (la primera y cada reintento) suma exactamente un intento; lo demás no los toca.
  if new.intentos <> old.intentos + (case when new.estado = 'en-curso' then 1 else 0 end) then
    raise exception 'exportacion.%: cada entrada en curso suma un intento, y solo ella (pedido %)', tg_table_name,
      old.id
      using errcode = 'check_violation';
  end if;

  -- Al resolver: cuatro ojos (otra persona, no nula, de la misma empresa), con fecha; el rechazo, con motivo.
  if old.estado = 'pedido' then
    if new.resuelto_por is null or new.resuelto_por is not distinct from new.pedido_por then
      raise exception 'exportacion.%: el pedido % lo resuelve otra persona, no quien lo pidió', tg_table_name, old.id
        using errcode = 'insufficient_privilege',
              hint = 'Cuatro ojos: aprueba o rechaza otra persona con rol administracion de la misma empresa';
    end if;
    if new.resuelto_por_empresa is distinct from new.empresa_id then
      raise exception 'exportacion.%: quien resuelve el pedido % es de su misma empresa', tg_table_name, old.id
        using errcode = 'check_violation';
    end if;
    if new.resuelto_en is null then
      raise exception 'exportacion.%: la resolución del pedido % lleva su fecha', tg_table_name, old.id
        using errcode = 'check_violation';
    end if;
    if new.estado = 'rechazado' and btrim(coalesce(new.motivo_de_resolucion, '')) = '' then
      raise exception 'exportacion.%: el rechazo del pedido % lleva su motivo', tg_table_name, old.id
        using errcode = 'check_violation';
    end if;
  end if;

  -- Fallido (solo desde aprobado o en curso, por la tabla de arriba) guarda por qué.
  if new.estado = 'fallido' and btrim(coalesce(new.motivo_de_falla, '')) = '' then
    raise exception 'exportacion.%: la falla del pedido % lleva su motivo', tg_table_name, old.id
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create trigger pedido_sin_retroceso before update on pedidos
  for each row execute function exportacion.pedido_sin_retroceso();

create trigger rechazar_borrado before delete on pedidos
  for each row execute function exportacion.rechazar_borrado();
create trigger rechazar_truncate before truncate on pedidos
  for each statement execute function exportacion.rechazar_borrado();

-- La aplicación (crm_app, ADR 0011) lee, agrega y avanza los pedidos; no los borra.
select plataforma.otorgar_a_app('pedidos', array['select', 'insert', 'update']);
