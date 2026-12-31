-- Las constataciones de la AC que quedaron con fecha anterior al Acta de TdP que rige, porque la línea se congeló después
-- de adjuntarlas (T1-369; REQ-BIE-006 y REQ-BIE-007; contrato 9.6.7 y 5.4.2; ADR 0017).
--
-- El congelamiento no se rechaza: en su misma transacción marca esas constataciones, que dejan de dar el escudo del 9.6.7 y
-- quedan para revisión. La constatación es inalterable (0010), así que la marca va aparte y su fila no cambia. La marca
-- tampoco, una por constatación: es el registro de lo que pasó. Al leer vale solo si el acta sigue siendo anterior a la TdP
-- que rige en ese momento, que otro congelamiento puede haber cambiado.
--
-- Agrega una tabla: no toca ninguna fila y no marca lo congelado antes.
create table constataciones_anteriores_a_la_tdp (
  constatacion_id text primary key references constataciones_de_reclamo (id),
  -- El inventario inicial que se congeló y la marcó.
  inventario_id text not null references inventarios_iniciales (id),
  -- La TdP que rige para el bien al congelar: la más tardía entre la de la línea del reclamo y la de su línea de base.
  fecha_de_la_tdp date not null,
  cita text not null default 'Contrato 9.6.7 y 5.4.2' check (btrim(cita) <> ''),
  marcada_por text not null check (btrim(marcada_por) <> ''),
  marcada_en timestamptz not null,
  auditoria_secuencia bigint not null check (auditoria_secuencia > 0),
  auditoria_huella text not null check (auditoria_huella ~ '^[0-9a-f]{64}$')
);

create index constataciones_anteriores_a_la_tdp_por_inventario on constataciones_anteriores_a_la_tdp (inventario_id);

-- La marca quita el escudo: solo la lleva un acta anterior a la TdP, de la misma empresa que el inventario que la marca.
create function bienes.marca_de_un_acta_anterior_a_la_tdp() returns trigger
language plpgsql as $$
begin
  if not exists (
    select 1 from bienes.constataciones_de_reclamo c
      join bienes.reclamos_de_la_ac r on r.id = c.reclamo_id
      join bienes.inventarios_iniciales i on i.id = new.inventario_id and i.empresa_id = r.empresa_id
     where c.id = new.constatacion_id and c.fecha_de_constatacion < new.fecha_de_la_tdp
  ) then
    raise exception 'bienes.%: se marca un acta de la empresa del inventario, con fecha anterior al Acta de TdP', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger marca_de_un_acta_anterior_a_la_tdp before insert on constataciones_anteriores_a_la_tdp
  for each row execute function bienes.marca_de_un_acta_anterior_a_la_tdp();

create trigger rechazar_borrado before delete on constataciones_anteriores_a_la_tdp
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on constataciones_anteriores_a_la_tdp
  for each statement execute function bienes.rechazar_borrado();
create trigger constancia_inmutable before update on constataciones_anteriores_a_la_tdp
  for each row execute function bienes.constancia_inmutable();

-- La aplicación (crm_app, ADR 0011): se leen y se agregan, nada más. El worker hereda eso mismo (ADR 0018).
select plataforma.otorgar_a_app('constataciones_anteriores_a_la_tdp', array['select', 'insert']);
