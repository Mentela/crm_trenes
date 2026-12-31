-- El pedido de cierre manual dice también el tamaño del archivo que se encontró (T1-565; REQ-BIE-005 y REQ-BIE-006;
-- contrato 5.4.2 y 6.1.5; ADR 0002 y 0017). Un archivo más largo que el registrado se cierra aunque no se termine de bajar
-- en el plazo: su tamaño ya prueba que es otro. Entonces una de las dos lecturas, la del pedido o la de la confirmación,
-- puede quedar sin huella, y que es el mismo archivo lo dicen la versión y el tamaño.
--
-- Agrega dos columnas y cambia una función: no toca ninguna fila. Los pedidos de antes quedan con el tamaño nulo y se
-- confirman como siempre, con la misma versión y la misma huella.
alter table fotos_de_pedido_de_cierre
  add column tamano_encontrado bigint check (tamano_encontrado >= 0),
  add constraint tamano_de_lo_encontrado check (tamano_encontrado is null or version_encontrada is not null);

alter table pedidos_de_cierre_de_pdf
  add column tamano_encontrado bigint check (tamano_encontrado >= 0),
  add constraint tamano_de_lo_encontrado check (tamano_encontrado is null or version_encontrada is not null);

-- Lo pedido no cambia, tampoco el tamaño. Igual que en la 0023, más `tamano_encontrado`. Las fotos de un pedido no
-- admiten ningún cambio (0017).
create or replace function bienes.pedido_de_cierre_de_pdf_termina() returns trigger
language plpgsql as $$
begin
  if old.estado <> 'abierto' or new.estado = 'abierto'
     or (new.id, new.intencion_id, new.empresa_id, new.linea, new.motivo, new.hallazgo, new.quedaria,
         new.version_encontrada, new.huella_encontrada, new.tamano_encontrado, new.pedido_por, new.pedido_en)
        is distinct from
        (old.id, old.intencion_id, old.empresa_id, old.linea, old.motivo, old.hallazgo, old.quedaria,
         old.version_encontrada, old.huella_encontrada, old.tamano_encontrado, old.pedido_por, old.pedido_en) then
    raise exception 'bienes.%: un pedido de cierre solo se confirma, se rechaza o se retira, una vez', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  if new.estado = 'confirmado' and not exists (
    select 1 from bienes.intenciones_de_pdf_del_acta i where i.id = new.intencion_id and i.estado = new.quedaria
  ) then
    raise exception 'bienes.%: un pedido se confirma con su intención cerrada como decía', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
