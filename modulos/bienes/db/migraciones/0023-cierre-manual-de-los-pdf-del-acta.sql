-- El cierre manual de los PDF del acta del inventario inicial y de sus comunicaciones que quedaron `pendiente` (T1-534;
-- REQ-BIE-006; contrato 5.4.2; ADR 0002 y 0017). El pliego no lo prevé: la regla es del sistema, la misma que la de las
-- fotos (0017 y 0022).
--
-- Si el PDF asentado con el que se comprueba el almacén también se perdió, la conciliación no puede marcar la intención:
-- sigue `pendiente` y el trabajo falla en cada corrida. Una persona del concesionario pide cerrarla, con motivo, y otra lo
-- confirma o lo rechaza. La base también exige:
--   - responde otra persona que la que pidió, y retira solo quien pidió;
--   - un pedido es de una sola intención `pendiente`, y una intención está en un solo pedido abierto;
--   - confirmado, la intención quedó en el estado que decía el pedido, según lo que se encontró: `asentada` no es ninguno;
--   - un asentado que se salteó al comprobar el almacén está registrado como perdido.
--
-- Agrega tres tablas: no toca ninguna fila ni ninguna restricción que ya exista.

create table pedidos_de_cierre_de_pdf (
  id text primary key check (id ~ '^cpd_[0-9a-f-]{36}$'),
  intencion_id text not null references intenciones_de_pdf_del_acta (id),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  motivo text not null check (motivo ~ '\S' and length(motivo) <= 1000),
  -- Lo que se encontró al pedir, y en qué estado queda la intención si se confirma: los de la conciliación (0014).
  hallazgo text not null,
  quedaria text not null,
  -- La versión que se miró y el SHA-256 recalculado de su contenido (nulo si no se leyó entera).
  version_encontrada text check (version_encontrada <> ''),
  huella_encontrada text check (huella_encontrada ~ '^[0-9a-f]{64}$'),
  pedido_por text not null check (btrim(pedido_por) <> ''),
  pedido_en timestamptz not null,
  estado text not null default 'abierto' constraint estado_conocido
    check (estado in ('abierto', 'confirmado', 'rechazado', 'retirado')),
  respondido_por text check (btrim(respondido_por) <> ''),
  respondido_en timestamptz,
  motivo_de_la_respuesta text
    check (motivo_de_la_respuesta ~ '\S' and length(motivo_de_la_respuesta) <= 1000),
  constraint lo_que_queda_segun_el_hallazgo check (
    (quedaria, hallazgo) in (
      ('fallida', 'archivo-ausente'),
      ('huerfana', 'sin-fila-que-lo-nombre'),
      ('huerfana', 'archivo-sin-huella'),
      ('huella-distinta', 'otra-huella'),
      ('huella-distinta', 'tamano-distinto'),
      ('huella-distinta', 'otras-versiones-en-la-clave'),
      ('huella-distinta', 'no-es-la-version-registrada'),
      ('borrada-con-retencion', 'marca-de-borrado'),
      ('borrada-con-retencion', 're-subida-despues-de-un-borrado')
    )
  ),
  constraint lo_encontrado check (
    (version_encontrada is null) = (hallazgo = 'archivo-ausente')
    and (huella_encontrada is null or version_encontrada is not null)
  ),
  constraint respuesta_completa check (
    num_nulls(respondido_por, respondido_en) = case when estado = 'abierto' then 2 else 0 end
    and (motivo_de_la_respuesta is not null) = (estado in ('rechazado', 'retirado'))
  ),
  constraint responde_otra_persona check (
    estado not in ('confirmado', 'rechazado') or not bienes.es_la_misma_persona(respondido_por, pedido_por)
  ),
  constraint retira_quien_pidio check (
    estado <> 'retirado' or bienes.es_la_misma_persona(respondido_por, pedido_por)
  )
);

-- Ley 25.326: los motivos son texto libre. La auditoría lleva su id en `textos_de_la_auditoria`, y los eventos, nada.
comment on column pedidos_de_cierre_de_pdf.motivo is
  'reservado: texto libre de quien pide el cierre; puede nombrar a una persona (Ley 25.326)';
comment on column pedidos_de_cierre_de_pdf.motivo_de_la_respuesta is
  'reservado: texto libre de quien rechaza o retira el pedido; puede nombrar a una persona (Ley 25.326)';

create unique index un_pedido_abierto_por_pdf on pedidos_de_cierre_de_pdf (intencion_id) where estado = 'abierto';
create index pedidos_de_cierre_de_pdf_por_linea on pedidos_de_cierre_de_pdf (empresa_id, linea);

create function bienes.pedido_de_cierre_de_pdf_nace_abierto() returns trigger
language plpgsql as $$
declare
  intencion record;
begin
  select i.estado, i.empresa_id, i.linea into intencion
    from bienes.intenciones_de_pdf_del_acta i where i.id = new.intencion_id for update;
  if new.estado <> 'abierto'
     or (intencion.estado, intencion.empresa_id, intencion.linea)
        is distinct from ('pendiente'::text, new.empresa_id, new.linea) then
    raise exception 'bienes.%: un pedido nace abierto y de una intención pendiente de su empresa y su línea', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger pedido_de_cierre_de_pdf_nace_abierto before insert on pedidos_de_cierre_de_pdf
  for each row execute function bienes.pedido_de_cierre_de_pdf_nace_abierto();

-- El único cambio de un pedido es cómo termina, una sola vez. Confirmado, su intención ya quedó como decía.
create function bienes.pedido_de_cierre_de_pdf_termina() returns trigger
language plpgsql as $$
begin
  if old.estado <> 'abierto' or new.estado = 'abierto'
     or (new.id, new.intencion_id, new.empresa_id, new.linea, new.motivo, new.hallazgo, new.quedaria,
         new.version_encontrada, new.huella_encontrada, new.pedido_por, new.pedido_en)
        is distinct from
        (old.id, old.intencion_id, old.empresa_id, old.linea, old.motivo, old.hallazgo, old.quedaria,
         old.version_encontrada, old.huella_encontrada, old.pedido_por, old.pedido_en) then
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

create trigger pedido_de_cierre_de_pdf_termina before update on pedidos_de_cierre_de_pdf
  for each row execute function bienes.pedido_de_cierre_de_pdf_termina();

-- Un PDF `asentada` que ya no está en el almacén o no tiene la retención, para que alguien lo investigue: su estado no
-- cambia. Una fila por PDF y por lo que se vio.
create table pdfs_asentados_perdidos (
  intencion_id text not null references intenciones_de_pdf_del_acta (id),
  empresa_id text not null check (empresa_id <> ''),
  hallazgo text not null check (hallazgo in ('archivo-ausente', 'sin-retencion-compliance')),
  -- Quién pidió o confirmó el cierre con el que se supo: puede ser de otra empresa, y ninguna ruta lo muestra (7.2.10.2).
  registrada_por text not null check (btrim(registrada_por) <> ''),
  registrada_en timestamptz not null,
  primary key (intencion_id, hallazgo)
);

create index pdfs_asentados_perdidos_por_empresa on pdfs_asentados_perdidos (empresa_id, intencion_id);

create function bienes.solo_un_asentado_se_registra_perdido() returns trigger
language plpgsql as $$
begin
  if exists (
    select 1 from bienes.intenciones_de_pdf_del_acta i
     where i.id = new.intencion_id and i.estado = 'asentada' and i.empresa_id = new.empresa_id
  ) then
    return new;
  end if;
  raise exception 'bienes.%: solo un PDF asentado de esa empresa se registra como perdido', tg_table_name
    using errcode = 'check_violation';
end;
$$;

create trigger solo_un_asentado_se_registra_perdido before insert on pdfs_asentados_perdidos
  for each row execute function bienes.solo_un_asentado_se_registra_perdido();

-- Los asentados que se saltearon al comprobar el almacén de un pedido. Se autorizan a través del pedido. Pueden ser de
-- otra empresa: la respuesta los cuenta sin nombrarlos.
create table controles_salteados_del_cierre_de_pdf (
  pedido_id text not null references pedidos_de_cierre_de_pdf (id),
  control_id text not null,
  hallazgo text not null,
  primary key (pedido_id, control_id),
  -- No se saltea ninguno sin que quede registrado como perdido.
  foreign key (control_id, hallazgo) references pdfs_asentados_perdidos (intencion_id, hallazgo)
);

create index controles_salteados_del_cierre_de_pdf_por_control
  on controles_salteados_del_cierre_de_pdf (control_id, hallazgo);

-- Lo que se salteó se dice al pedir: a un pedido ya respondido no se le agrega nada que quien respondió no haya visto.
create function bienes.control_salteado_de_un_pedido_de_pdf_abierto() returns trigger
language plpgsql as $$
declare
  estado_del_pedido text;
begin
  select p.estado into estado_del_pedido
    from bienes.pedidos_de_cierre_de_pdf p where p.id = new.pedido_id for update;
  if estado_del_pedido is distinct from 'abierto' then
    raise exception 'bienes.%: el pedido ya se respondió', tg_table_name using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger control_salteado_de_un_pedido_de_pdf_abierto before insert on controles_salteados_del_cierre_de_pdf
  for each row execute function bienes.control_salteado_de_un_pedido_de_pdf_abierto();

create trigger rechazar_borrado before delete on pedidos_de_cierre_de_pdf
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on pedidos_de_cierre_de_pdf
  for each statement execute function bienes.rechazar_borrado();

create trigger rechazar_borrado before delete on pdfs_asentados_perdidos
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on pdfs_asentados_perdidos
  for each statement execute function bienes.rechazar_borrado();
create trigger constancia_inmutable before update on pdfs_asentados_perdidos
  for each row execute function bienes.constancia_inmutable();

create trigger rechazar_borrado before delete on controles_salteados_del_cierre_de_pdf
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on controles_salteados_del_cierre_de_pdf
  for each statement execute function bienes.rechazar_borrado();
create trigger constancia_inmutable before update on controles_salteados_del_cierre_de_pdf
  for each row execute function bienes.constancia_inmutable();

-- La aplicación (crm_app, ADR 0011): agrega el pedido y lo responde; lo demás se lee y se agrega.
select plataforma.otorgar_a_app('pedidos_de_cierre_de_pdf', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('pdfs_asentados_perdidos', array['select', 'insert']);
select plataforma.otorgar_a_app('controles_salteados_del_cierre_de_pdf', array['select', 'insert']);
