-- La conciliación de los PDF del acta del inventario inicial distingue un objeto borrado con su versión retenida, una
-- huella distinta y una subida que llegó tarde (T1-299; REQ-BIE-006; contrato 5.4.2 y 34.3; ADR 0002 y 0017).
--
-- Dos estados nuevos, finales, con alerta (lo que encontró va en la auditoría, como el de `huerfana`):
--   `borrada-con-retencion`: la clave tiene una marca de borrado encima de una versión retenida (COMPLIANCE no deja
--      borrar la versión, sí taparla): indicio de manipulación del almacén. La auditoría guarda el `VersionId` retenido
--      y el SHA-256 recalculado de su contenido.
--   `huella-distinta`: el archivo está, pero el SHA-256 recalculado de su contenido no es la huella de la intención.
-- Y `fallida` deja de ser final: la conciliación la vuelve a mirar (con un tope de antigüedad, en el código) y, si el
-- archivo aparece, la pasa a `asentada`, `huerfana`, `huella-distinta` o `borrada-con-retencion`.
--
-- No hay columnas nuevas ni tablas nuevas: los grants de la 0012 (`select`, `insert`, `update` para crm_app) quedan
-- como están, y el trigger sigue acotando el cambio.

alter table intenciones_de_pdf_del_acta drop constraint estado_conocido;
alter table intenciones_de_pdf_del_acta add constraint estado_conocido
  check (estado in ('pendiente', 'asentada', 'huerfana', 'fallida', 'borrada-con-retencion', 'huella-distinta'));

-- Los cambios: de `pendiente` a cualquiera de los otros cinco, y de `fallida` a uno de los que dicen que el archivo
-- apareció. Todo lo demás queda igual.
create or replace function bienes.intencion_de_pdf_se_concilia() returns trigger
language plpgsql as $$
begin
  if not (
       (old.estado = 'pendiente'
          and new.estado in ('asentada', 'huerfana', 'fallida', 'borrada-con-retencion', 'huella-distinta'))
       or (old.estado = 'fallida'
          and new.estado in ('asentada', 'huerfana', 'borrada-con-retencion', 'huella-distinta'))
     )
     or (new.id, new.inventario_id, new.empresa_id, new.linea, new.tipo, new.documento_id, new.archivo_clave,
         new.huella, new.tamano, new.registrada_por, new.registrada_en)
        is distinct from
        (old.id, old.inventario_id, old.empresa_id, old.linea, old.tipo, old.documento_id, old.archivo_clave,
         old.huella, old.tamano, old.registrada_por, old.registrada_en) then
    raise exception 'bienes.%: una intención de PDF solo pasa de pendiente a otro estado, o de fallida a uno con el archivo encontrado',
      tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

-- La conciliación vuelve a mirar las fallidas más nuevas que el tope.
create index intenciones_de_pdf_del_acta_fallidas on intenciones_de_pdf_del_acta (registrada_en)
  where estado = 'fallida';
