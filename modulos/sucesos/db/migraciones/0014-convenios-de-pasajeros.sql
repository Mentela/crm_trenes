-- Convenios con el operador de pasajeros: el vínculo del suceso con su convenio y las demandas y reclamos con su aviso
-- (T1-32; REQ-SUC-028 y REQ-SUC-029). Reglas y catálogo en `src/dominio/convenios.ts`.
--
-- - `vinculos_con_convenio` (uno por suceso; anexo 4 de los PBCP, Acuerdo Marco SOFSE–BCyL arts. 7 y 8): el convenio
--   del catálogo y el tren de pasajeros. Inalterable: es la base del informe con copia al operador (T1-73) y de la
--   estadística por convenio.
-- - `demandas_del_suceso`: cada demanda o reclamo recibido que involucra al operador, con el plazo de aviso de su
--   convenio copiado al registrarla (un cambio del catálogo no mueve un reloj ya abierto). El aviso (cuándo, por qué
--   medio, a quién, la huella de la copia adjunta y la constancia) se completa una sola vez y cumple el reloj
--   `demanda:<id>` de `relojes_del_suceso`. Sin datos personales: la referencia es el número de expediente o reclamo.

create table vinculos_con_convenio (
  id text primary key check (id ~ '^vcp_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  convenio text not null check (convenio in ('acuerdo-marco-sofse-2014', 'retiro-rufino', 'cabred-rufino',
    'cordoba-2014', 'salta-2025', 'chaco-2025', 'garupa-encarnacion')),
  tren text not null check (btrim(tren) <> '' and length(tren) <= 60),
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  constraint un_convenio_por_suceso unique (suceso_id),
  constraint vinculo_del_suceso unique (id, suceso_id)
);

create index vinculos_con_convenio_por_convenio on vinculos_con_convenio (convenio);

create table demandas_del_suceso (
  id text primary key check (id ~ '^dem_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  vinculo_id text not null,
  tipo text not null check (tipo in ('demanda', 'reclamo')),
  referencia text not null check (btrim(referencia) <> '' and length(referencia) <= 200),
  recibida_en timestamptz not null,
  -- El plazo del convenio al registrarla: 48 h corridas o 2 días hábiles administrativos.
  plazo text not null check (plazo in ('48_horas_corridas', '2_dias_habiles')),
  aviso_enviado_en timestamptz,
  aviso_medio text check (aviso_medio in ('carta_documento', 'nota_con_acuse', 'correo_electronico', 'gde')),
  aviso_destinatario text check (btrim(aviso_destinatario) <> '' and length(aviso_destinatario) <= 200),
  copia_nombre text check (btrim(copia_nombre) <> '' and length(copia_nombre) <= 200),
  copia_huella text check (copia_huella ~ '^[0-9a-f]{64}$'),
  constancia_referencia text check (btrim(constancia_referencia) <> '' and length(constancia_referencia) <= 200),
  constancia_huella text check (constancia_huella ~ '^[0-9a-f]{64}$'),
  aviso_registrado_por text check (btrim(aviso_registrado_por) <> ''),
  aviso_registrado_en timestamptz,
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  constraint demanda_del_vinculo foreign key (vinculo_id, suceso_id) references vinculos_con_convenio (id, suceso_id),
  -- REQ-SUC-029: el aviso se cumple con todo junto (copia adjunta y constancia) o no está.
  constraint aviso_completo check (
    num_nulls(aviso_enviado_en, aviso_medio, aviso_destinatario, copia_nombre, copia_huella, constancia_referencia,
      constancia_huella, aviso_registrado_por, aviso_registrado_en) in (0, 9)),
  constraint aviso_despues_de_la_recepcion check (aviso_enviado_en >= recibida_en)
);

create index demandas_del_suceso_por_suceso on demandas_del_suceso (suceso_id);

-- REQ-SUC-029: lo recibido no cambia y el aviso se completa una sola vez; después, nada cambia.
create function sucesos.demanda_avisada_una_vez() returns trigger
language plpgsql as $$
begin
  if (to_jsonb(new) - array['conservar_hasta', 'aviso_enviado_en', 'aviso_medio', 'aviso_destinatario', 'copia_nombre',
        'copia_huella', 'constancia_referencia', 'constancia_huella', 'aviso_registrado_por', 'aviso_registrado_en'])
      is distinct from
     (to_jsonb(old) - array['conservar_hasta', 'aviso_enviado_en', 'aviso_medio', 'aviso_destinatario', 'copia_nombre',
        'copia_huella', 'constancia_referencia', 'constancia_huella', 'aviso_registrado_por', 'aviso_registrado_en'])
    or (old.aviso_enviado_en is not null
        and (to_jsonb(new) - 'conservar_hasta') is distinct from (to_jsonb(old) - 'conservar_hasta')) then
    raise exception 'sucesos.%: la demanda no cambia y su aviso se registra una sola vez', tg_table_name
      using errcode = 'insufficient_privilege',
            hint = 'Convenios con SOFSE (anexo 4 de los PBCP): el aviso enviado se conserva como se envió';
  end if;
  return new;
end;
$$;

create trigger demanda_avisada_una_vez before update on demandas_del_suceso
  for each row execute function sucesos.demanda_avisada_una_vez();

do $$
declare
  tabla text;
begin
  foreach tabla in array array['vinculos_con_convenio', 'demandas_del_suceso'] loop
    execute format('create trigger rechazar_borrado before delete on sucesos.%I
      for each row execute function sucesos.rechazar_borrado()', tabla);
    execute format('create trigger rechazar_truncate before truncate on sucesos.%I
      for each statement execute function sucesos.rechazar_borrado()', tabla);
    execute format('create trigger conservacion_no_se_acorta before update of conservar_hasta on sucesos.%I
      for each row execute function sucesos.conservacion_no_se_acorta()', tabla);
    execute format('create trigger suceso_inmutable before update of suceso_id on sucesos.%I
      for each row execute function sucesos.suceso_inmutable()', tabla);
    perform plataforma.otorgar_a_app(format('sucesos.%I', tabla)::regclass, array['select', 'insert', 'update']);
  end loop;
  -- El vínculo es inalterable salvo extender la conservación.
  execute 'create trigger valor_inalterable before update on sucesos.vinculos_con_convenio
    for each row execute function sucesos.rechazar_cambio()';
end;
$$;
