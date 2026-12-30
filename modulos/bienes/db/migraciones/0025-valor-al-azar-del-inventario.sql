-- La huella del inventario inicial no deja probar nombres (T1-564; REQ-BIE-005 y REQ-PLA-003; Ley 25.326, arts. 4 y 9;
-- contrato 5.4.2 y 9.6.7; ADR 0017).
--
-- La huella sale en el acta, la auditoría y los eventos, y el contenido lleva nombres. Sin un valor al azar adentro,
-- quien conoce lo demás prueba nombres hasta que la huella coincide. El valor se genera al pedir, se guarda acá y entra en
-- el contenido como un campo más, `sal`: la huella sigue siendo el SHA-256 del JSON canónico.
--
-- Agrega una columna y cambia dos funciones: no toca ninguna fila. Los pedidos de antes quedan con el valor nulo: la
-- aplicación no los confirma (409), y se rechazan o se retiran como siempre. Un inventario ya congelado no lo lleva y su
-- huella no cambia.
alter table pedidos_de_congelamiento add column sal text check (sal ~ '^[0-9a-f]{64}$');

comment on column pedidos_de_congelamiento.sal is
  'reservado: con este valor y la huella se pueden probar los nombres de personas del inventario (Ley 25.326)';

-- Lo pedido no cambia, tampoco el valor al azar: ni se reemplaza, ni se borra, ni se le pone a un pedido de antes. Igual
-- que en la 0019, más `sal`.
create or replace function bienes.pedido_de_congelamiento_se_responde() returns trigger
language plpgsql as $$
begin
  if old.estado <> 'abierto' or new.estado = 'abierto'
     or (new.id, new.empresa_id, new.linea, new.informe_conjunto_id, new.fecha_del_acta, new.referencia_del_acta,
         new.huella, new.sal, new.pedido_por, new.pedido_en)
        is distinct from
        (old.id, old.empresa_id, old.linea, old.informe_conjunto_id, old.fecha_del_acta, old.referencia_del_acta,
         old.huella, old.sal, old.pedido_por, old.pedido_en) then
    raise exception 'bienes.%: un pedido de congelamiento termina una sola vez y lo pedido no cambia', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  if new.estado = 'confirmado' and not exists (
    select 1 from bienes.inventarios_iniciales i
     where i.id = new.inventario_id and i.pedido_id = new.id and i.congelado_por = new.respondido_por
  ) then
    raise exception 'bienes.%: un pedido se confirma con el inventario que congeló quien lo confirma', tg_table_name
      using errcode = 'check_violation';
  end if;
  if new.estado = 'sin_efecto' and not exists (
    select 1 from bienes.inventarios_iniciales i
     where i.id = new.inventario_id and i.empresa_id = new.empresa_id and i.linea = new.linea and i.pedido_id is null
  ) then
    raise exception 'bienes.%: un pedido queda sin efecto solo si la línea se congeló sin él', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- El inventario lleva adentro el valor de su pedido, o ninguno si el pedido no tiene. Igual que en la 0019, más `sal`.
create or replace function bienes.inventario_segun_su_pedido() returns trigger
language plpgsql as $$
begin
  if new.pedido_id is not null and not exists (
    select 1 from bienes.pedidos_de_congelamiento p
     where p.id = new.pedido_id and p.estado = 'abierto' and p.pedido_por = new.pedido_por
       and p.empresa_id = new.empresa_id and p.linea = new.linea
       and p.informe_conjunto_id = new.informe_conjunto_id and p.fecha_del_acta = new.fecha_del_acta
       and p.referencia_del_acta = new.referencia_del_acta and p.huella = new.huella
       and p.sal is not distinct from (new.contenido ->> 'sal')
  ) then
    raise exception 'bienes.%: se congela lo que dice su pedido abierto, con su huella', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
