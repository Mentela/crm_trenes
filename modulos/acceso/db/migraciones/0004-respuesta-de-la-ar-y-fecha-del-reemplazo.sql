-- Respuesta de la AR que observa o rechaza una versión presentada y fecha efectiva de los reemplazos (REQ-ACC-003;
-- técnico 5.4.2.3; contrato 7.2.3.2).
--
-- La AR se expide sobre el convenio modelo en 15 días hábiles: si observa o rechaza la versión dentro del plazo, no
-- queda utilizable por silencio ni rige. La respuesta se registra con su resultado, su fecha y su constancia, y la
-- versión pasa a `observada` o `rechazada`, que no se aprueban ni se reemplazan: el cambio es otra versión.
--
-- El reemplazo de una versión cuenta desde la presentación (o la aprobación) de la nueva ante la AR, no desde el día en
-- que se cargó: `reemplazada_el` guarda esa fecha y con ella se calcula el silencio; `reemplazada_en` sigue siendo el
-- instante de la carga. Una fecha de presentación mal cargada se corrige con una versión nueva que la reemplaza
-- «por corrección» (`correccion`, el motivo): la mal cargada queda reemplazada desde su propia presentación, sin
-- editar ninguno de sus datos.

alter table versiones
  add column respondida_el date,
  add column resultado_de_respuesta text check (resultado_de_respuesta in ('observada', 'rechazada')),
  add column constancia_de_respuesta text check (
    constancia_de_respuesta is null or (btrim(constancia_de_respuesta) <> '' and length(constancia_de_respuesta) <= 4000)
  ),
  add column respondida_por text,
  add column reemplazada_el date,
  add column correccion text check (correccion is null or (btrim(correccion) <> '' and length(correccion) <= 4000));

-- Los reemplazos ya registrados toman la fecha de la presentación (o de la aprobación) de la versión que los reemplazó.
update versiones v
   set reemplazada_el = case when v.aprobada_el is not null then n.aprobada_el else n.presentada_el end
  from versiones n
 where n.id = v.reemplazada_por;

alter table versiones
  add constraint respuesta_completa check (
    (respondida_el is null) = (resultado_de_respuesta is null)
    and (respondida_el is null) = (constancia_de_respuesta is null)
    and (respondida_el is null) = (respondida_por is null)
    and (respondida_el is null or (presentada_el is not null and respondida_el >= presentada_el))
  ),
  add constraint reemplazo_con_fecha check ((reemplazada_en is null) = (reemplazada_el is null)),
  add constraint correccion_desde_la_presentacion check (
    correccion is null or (reemplazada_el is not null and reemplazada_el = presentada_el and aprobada_el is null)
  );

alter table versiones drop constraint versiones_estado_check;
alter table versiones add constraint versiones_estado_check check (
  estado in ('borrador', 'presentada', 'aprobada', 'observada', 'rechazada', 'reemplazada')
);

alter table versiones drop constraint datos_del_estado;
alter table versiones add constraint datos_del_estado check (
  (estado = 'borrador' and presentada_el is null and aprobada_el is null and reemplazada_en is null
    and respondida_el is null)
  or (estado = 'presentada' and presentada_el is not null and aprobada_el is null and reemplazada_en is null
    and respondida_el is null)
  or (estado = 'aprobada' and aprobada_el is not null and reemplazada_en is null and respondida_el is null)
  or (estado in ('observada', 'rechazada') and presentada_el is not null and aprobada_el is null
    and reemplazada_en is null and resultado_de_respuesta = estado)
  or (estado = 'reemplazada' and presentada_el is not null and reemplazada_en is not null and respondida_el is null)
);

-- Lo de 0003 más la respuesta, la fecha del reemplazo y su corrección, que también se ponen una sola vez; una presentada
-- puede pasar a observada o rechazada, que son finales.
create or replace function acceso.version_inmutable() returns trigger
language plpgsql as $$
begin
  if (new.id, new.empresa_id, new.documento, new.numero, new.titulo, new.referencia, new.cambios, new.registrado_por,
      new.registrado_en)
     is distinct from
     (old.id, old.empresa_id, old.documento, old.numero, old.titulo, old.referencia, old.cambios, old.registrado_por,
      old.registrado_en) then
    raise exception 'acceso.versiones: el contenido de la versión % no cambia; un cambio es una versión nueva', old.id
      using errcode = 'insufficient_privilege';
  end if;
  if new.conservar_hasta < old.conservar_hasta then
    raise exception 'acceso.versiones: la conservación de la versión % no se acorta', old.id
      using errcode = 'insufficient_privilege';
  end if;
  if (old.presentada_el is not null and (new.presentada_el, new.constancia_de_presentacion, new.presentada_por,
        new.silencio_vence_el) is distinct from (old.presentada_el, old.constancia_de_presentacion, old.presentada_por,
        old.silencio_vence_el))
     or (old.aprobada_el is not null and (new.aprobada_el, new.acto_de_aprobacion, new.aprobada_por)
        is distinct from (old.aprobada_el, old.acto_de_aprobacion, old.aprobada_por))
     or (old.respondida_el is not null and (new.respondida_el, new.resultado_de_respuesta, new.constancia_de_respuesta,
        new.respondida_por) is distinct from (old.respondida_el, old.resultado_de_respuesta,
        old.constancia_de_respuesta, old.respondida_por))
     or (old.reemplazada_en is not null and (new.reemplazada_en, new.reemplazada_por, new.reemplazada_el,
        new.correccion) is distinct from (old.reemplazada_en, old.reemplazada_por, old.reemplazada_el, old.correccion))
  then
    raise exception 'acceso.versiones: la presentación, la aprobación, la respuesta y el reemplazo de la versión % no cambian', old.id
      using errcode = 'insufficient_privilege';
  end if;
  if new.estado is distinct from old.estado and (old.estado, new.estado) not in (
    ('borrador', 'presentada'), ('presentada', 'aprobada'), ('presentada', 'observada'), ('presentada', 'rechazada'),
    ('presentada', 'reemplazada'), ('aprobada', 'reemplazada')
  ) then
    raise exception 'acceso.versiones: la versión % no pasa de % a %', old.id, old.estado, new.estado
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
