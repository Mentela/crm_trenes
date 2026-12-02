-- Los bienes de cada informe conjunto cerrado, con la línea y la clase que tenían al cierre (T1-133; contrato 6.3.5).
--
-- Contrato 6.3.5: cerrado el informe inicial, se acaba la única oportunidad de observar el estado de los bienes. Esa
-- oportunidad es la del bien que entró al informe, no la de su línea o su clase de hoy: un bien que después cambia de
-- línea (a una con el informe abierto) o de clase (y vuelve a «transferido») sigue sin poder observarse. Por eso el
-- cierre fija acá cada bien con su línea y su clase, y la observación lo busca por el bien.
--
-- Multiempresa (contrato 7.2.10.2): la fila es de la empresa del informe y de la del bien (claves foráneas compuestas
-- con la empresa). Como el informe, no cambia ni se borra.

alter table informes_conjuntos add constraint informes_conjuntos_id_empresa unique (id, empresa_id);

create table bienes_de_informe_conjunto (
  informe_id text not null,
  bien_id text not null,
  empresa_id text not null check (empresa_id <> ''),
  -- La línea y la clase del bien al cierre del informe.
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  clase text not null check (clase in ('transferido', 'instrumental', 'material', 'incorporado', 'resultante_de_obra')),
  primary key (informe_id, bien_id),
  foreign key (informe_id, empresa_id) references informes_conjuntos (id, empresa_id),
  foreign key (bien_id, empresa_id) references bienes (id, empresa_id)
);

-- La observación busca por el bien (contrato 6.3.5).
create index bienes_de_informe_conjunto_por_bien on bienes_de_informe_conjunto (empresa_id, bien_id);

-- Los informes que ya estaban cerrados: cada bien de su contenido, con la línea del informe (es la de sus bienes al
-- cierre) y la clase «transferido» (el informe solo lleva bienes transferidos, contrato 6.1.1).
insert into bienes_de_informe_conjunto (informe_id, bien_id, empresa_id, linea, clase)
select i.id, b.valor ->> 'bienId', i.empresa_id, i.linea, 'transferido'
  from informes_conjuntos i
 cross join lateral jsonb_array_elements(coalesce(i.contenido -> 'bienes', '[]'::jsonb)) as b(valor)
 where b.valor ->> 'bienId' is not null
on conflict do nothing;

create trigger rechazar_borrado before delete on bienes_de_informe_conjunto
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on bienes_de_informe_conjunto
  for each statement execute function bienes.rechazar_borrado();
create trigger constancia_inmutable before update on bienes_de_informe_conjunto
  for each row execute function bienes.constancia_inmutable();

-- La aplicación (crm_app, ADR 0011) lee y agrega.
select plataforma.otorgar_a_app('bienes_de_informe_conjunto', array['select', 'insert']);
