-- La conciliación de los PDF del acta del inventario inicial cuenta las corridas en que no pudo leer el contenido en
-- plazo (T1-354; REQ-BIE-006; contrato 5.4.2 y 34.3; ADR 0002 y 0017).
--
-- `lecturas_vencidas`: cuántas corridas seguidas venció la lectura de la versión (`PLAZO_DE_LA_LECTURA_DE_UN_PDF_MS`)
-- sin que la intención se resolviera. Nace en 0. La conciliación la sube de a una, sin cambiar el estado, y desde
-- `LECTURAS_VENCIDAS_PARA_ALERTAR` deja una alerta (log `error`) en cada corrida, no solo un `warn`. Una lectura que
-- se corta porque el worker se apaga (la señal de la corrida) no cuenta. Cualquier estado al que pase la intención es
-- final o la vuelve a mirar desde cero el contenido, así que «seguidas» es «sin resolverse entre medio».
--
-- El trigger sigue acotando el cambio: o pasa de estado (como en la 0014, sin tocar el contador), o queda en el mismo
-- estado (`pendiente` o `fallida`) con el contador una unidad más. Todo lo demás queda igual. Los grants de la 0012
-- (`update` para crm_app) alcanzan.

alter table intenciones_de_pdf_del_acta
  add column lecturas_vencidas integer not null default 0 constraint lecturas_vencidas_no_negativas
    check (lecturas_vencidas >= 0);

-- Toda intención nace `pendiente` y sin lecturas vencidas.
create or replace function bienes.intencion_de_pdf_nace_pendiente() returns trigger
language plpgsql as $$
begin
  if new.estado <> 'pendiente' or new.lecturas_vencidas <> 0 then
    raise exception 'bienes.%: una intención de PDF nace pendiente y sin lecturas vencidas', tg_table_name
      using errcode = 'check_violation',
            hint = 'Se registra la intención, se sube al almacén y la transacción del acta o la comunicación la asienta';
  end if;
  return new;
end;
$$;

create or replace function bienes.intencion_de_pdf_se_concilia() returns trigger
language plpgsql as $$
begin
  if not (
       (
         (
           (old.estado = 'pendiente'
              and new.estado in ('asentada', 'huerfana', 'fallida', 'borrada-con-retencion', 'huella-distinta'))
           or (old.estado = 'fallida'
              and new.estado in ('asentada', 'huerfana', 'borrada-con-retencion', 'huella-distinta'))
         )
         and new.lecturas_vencidas = old.lecturas_vencidas
       )
       or (old.estado in ('pendiente', 'fallida')
           and new.estado = old.estado
           and new.lecturas_vencidas = old.lecturas_vencidas + 1)
     )
     or (new.id, new.inventario_id, new.empresa_id, new.linea, new.tipo, new.documento_id, new.archivo_clave,
         new.huella, new.tamano, new.registrada_por, new.registrada_en)
        is distinct from
        (old.id, old.inventario_id, old.empresa_id, old.linea, old.tipo, old.documento_id, old.archivo_clave,
         old.huella, old.tamano, old.registrada_por, old.registrada_en) then
    raise exception 'bienes.%: una intención de PDF solo pasa de pendiente a otro estado, de fallida a uno con el archivo encontrado, o suma una lectura vencida',
      tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
