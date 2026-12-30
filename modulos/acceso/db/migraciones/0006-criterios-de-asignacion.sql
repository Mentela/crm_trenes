-- Criterios de asignación de ventanas, versionados y publicados (REQ-ACC-009; contrato 7.2.3.3, 7.2.10.1 y 7.2.10.2;
-- técnico 5.4.1.4). Son de toda la concesión: llevan `empresa_id` (la concesionaria), sin operador, línea ni ramal.
--
-- Cada versión nace en borrador y su contenido no cambia nunca: un cambio es otra versión. Publicarla pone la fecha y la
-- hora una sola vez; desde ahí la fila no admite ningún UPDATE. La vigente es la última publicada, así que ser
-- reemplazada tampoco la cambia. Una publicación no es anterior a la carga de su versión ni a la publicación de otra:
-- la asignación (T2-14) elige la versión por esa hora.

-- Contrato 7.2.3.3: los cinco factores, cada uno con su peso entero desde 1 y cómo se mide; los pesos suman 100.
create function acceso.factores_validos(factores jsonb) returns boolean
language sql immutable as $$
  select coalesce(
    (select count(*) = 5
        and bool_and(coalesce(
          f.key in ('seguridadOperacional', 'eficiencia', 'continuidad', 'minimoConflicto', 'usoEfectivoHistorico')
          and jsonb_typeof(f.value -> 'peso') = 'number' and f.value ->> 'peso' ~ '^[1-9][0-9]?$'
          and jsonb_typeof(f.value -> 'medicion') = 'string' and btrim(f.value ->> 'medicion') <> ''
          and length(f.value ->> 'medicion') <= 4000, false))
        and sum(case when f.value ->> 'peso' ~ '^[1-9][0-9]?$' then (f.value ->> 'peso')::integer else 0 end) = 100
       from jsonb_each(case when jsonb_typeof(factores) = 'object' then factores else '{}'::jsonb end) f),
    false);
$$;

create table criterios (
  id text primary key check (id ~ '^cri_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  numero integer not null check (numero >= 1),
  factores jsonb not null constraint factores_validos check (acceso.factores_validos(factores)),
  cambios text check (cambios is null or length(cambios) <= 4000),
  -- Desde cuándo la ven todos; null: borrador, que lee solo el concesionario (contrato 7.2.10.2).
  publicada_en timestamptz,
  publicada_por text,
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  -- La auditoría lleva un compromiso con sal de los pesos y el resumen, y otro de las mediciones, en vez de su valor
  -- (`src/dominio/criteriosEnLaAuditoria.ts`). 32 bytes al azar en hexadecimal: la misma sal en dos versiones dejaría
  -- compararlas, y en los dos compromisos, probar las mediciones cuando se publica la de los pesos.
  sal_del_contenido text not null constraint una_sal_del_contenido unique check (sal_del_contenido ~ '^[0-9a-f]{64}$'),
  sal_de_las_mediciones text not null constraint una_sal_de_las_mediciones unique
    check (sal_de_las_mediciones ~ '^[0-9a-f]{64}$'),
  constraint dos_sales_distintas check (sal_del_contenido <> sal_de_las_mediciones),
  constraint un_numero_de_criterios unique (empresa_id, numero),
  constraint una_publicacion_por_instante unique (empresa_id, publicada_en),
  constraint instante_de_la_publicacion unique (id, publicada_en),
  constraint publicacion_completa check ((publicada_en is null) = (publicada_por is null))
);

create function acceso.criterios_inmutables() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.publicada_en is not null then
      raise exception 'acceso.criterios: la versión % nace en borrador y se publica después', new.id
        using errcode = 'insufficient_privilege';
    end if;
    return new;
  end if;
  if old.publicada_en is not null then
    raise exception 'acceso.criterios: la versión % ya está publicada y no se modifica; un cambio es otra versión', old.id
      using errcode = 'insufficient_privilege', hint = 'Contrato 7.2.3.3: criterios previamente publicados';
  end if;
  if (new.id, new.empresa_id, new.numero, new.factores, new.cambios, new.conservar_hasta, new.registrado_por,
      new.registrado_en, new.sal_del_contenido, new.sal_de_las_mediciones)
     is distinct from
     (old.id, old.empresa_id, old.numero, old.factores, old.cambios, old.conservar_hasta, old.registrado_por,
      old.registrado_en, old.sal_del_contenido, old.sal_de_las_mediciones) then
    raise exception 'acceso.criterios: de la versión % solo cambia su publicación; un cambio es otra versión', old.id
      using errcode = 'insufficient_privilege';
  end if;
  if new.publicada_en < new.registrado_en or exists (
    select 1 from acceso.criterios c
     where c.empresa_id = new.empresa_id and c.publicada_en is not null
       and (c.publicada_en >= new.publicada_en or c.numero > new.numero)
  ) then
    raise exception 'acceso.criterios: la versión % no se publica antes de su carga ni de otra ya publicada', old.id
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger criterios_inmutables before insert or update on criterios
  for each row execute function acceso.criterios_inmutables();
create trigger rechazar_borrado before delete on criterios
  for each row execute function acceso.rechazar_borrado();
create trigger rechazar_truncate before truncate on criterios
  for each statement execute function acceso.rechazar_borrado();

-- Constancia de cada publicación (contrato 7.2.10.1): una fila por operador registrado y línea. La clave foránea
-- compuesta hace que todas lleven el instante de la publicación, y no se puede poner otro.
create table constancias_de_criterios (
  id text primary key check (id ~ '^coc_[0-9a-f-]{36}$'),
  criterios_id text not null,
  empresa_id text not null check (empresa_id <> ''),
  operador_empresa_id text not null check (operador_empresa_id <> ''),
  linea text not null check (linea <> ''),
  publicada_en timestamptz not null,
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  constraint una_constancia_por_operador unique (criterios_id, operador_empresa_id, linea),
  constraint instante_de_la_constancia foreign key (criterios_id, publicada_en)
    references criterios (id, publicada_en)
);

create index constancias_de_criterios_por_empresa on constancias_de_criterios (empresa_id);
create index constancias_de_criterios_por_alcance on constancias_de_criterios (operador_empresa_id, linea);

create trigger rechazar_borrado before delete on constancias_de_criterios
  for each row execute function acceso.rechazar_borrado();
create trigger rechazar_truncate before truncate on constancias_de_criterios
  for each statement execute function acceso.rechazar_borrado();
create trigger rechazar_cambio before update on constancias_de_criterios
  for each row execute function acceso.rechazar_cambio();

-- Lo que no sale en una exportación sin los datos reservados (`@crm/db`, comentario `reservado`). La marca es de la
-- columna entera, así que tampoco sale de una versión publicada: sus pesos y su resumen están en la auditoría de la
-- publicación. Un borrador que nunca se publica no se borra, y nadie recibe su contenido antes (contrato 7.2.10.2).
comment on column criterios.factores is
  'reservado: los pesos de un borrador no se conocen antes de publicarlo (contrato 7.2.10.2), y la medición es texto libre que puede nombrar a una persona (Ley 25.326)';
comment on column criterios.cambios is
  'reservado: el resumen de un borrador puede decir sus pesos (contrato 7.2.10.2)';
comment on column criterios.sal_del_contenido is
  'reservado: con ella se prueban los pesos de un borrador contra el compromiso de la auditoría. Al publicar, la auditoría la lleva';
comment on column criterios.sal_de_las_mediciones is
  'reservado: con ella se prueba el texto de las mediciones contra el compromiso de la auditoría (Ley 25.326)';

-- ADR 0011: la aplicación agrega y publica; no borra, y las constancias no las cambia.
select plataforma.otorgar_a_app('criterios', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('constancias_de_criterios', array['select', 'insert']);
