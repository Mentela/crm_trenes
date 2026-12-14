-- Lo que el worker (crm_worker) puede hacer en el esquema eventos para despachar el outbox y entregar los webhooks
-- (ADR 0018, opción B; ADR 0011; ADR 0003; REQ-PLA-004; técnico 9.2.1 inc. 4 y 9.3.1; T1-248).
--
-- crm_worker es miembro de crm_app con `inherit true, set false` (rolesDePrueba.ts en las pruebas; infra/ y la base
-- gestionada en desarrollo y producción): hereda USAGE sobre eventos y el INSERT por columna en el outbox de la 0002
-- (con eso publica, como cualquier caso de uso), más el DML que cada módulo da a crm_app (los handlers internos
-- escriben en su esquema en la transacción de la recepción). Lo de acá va SOLO a crm_worker, nunca a crm_app: la API
-- atiende Internet con crm_app y no tiene que leer los secretos HMAC, marcar eventos como despachados ni tocar
-- recepciones o entregas.
--
-- Es exactamente lo que usa `src/despachador.ts` y nada más. Todo por columna: `plataforma.otorgar_a_app` otorga por
-- tabla entera y solo a crm_app, así que los grants van explícitos (ADR 0011: solo DML, solo lo que la migración
-- dice; sin `otorgar_por_defecto_a_app` ni `alter default privileges`).
do $$
begin
  if not exists (select from pg_roles where rolname = 'crm_worker') then
    raise exception 'Falta el rol crm_worker (ADR 0018): lo crea quien administra la base (infra/postgres, la base '
      'gestionada) como LOGIN, miembro de crm_app con inherit true y set false, antes de migrar';
  end if;
end $$;

-- Outbox. `despacharOutbox` lee los pendientes (`id`, `tipo`, filtro por `despachado_en`, orden por `seq`) con
-- `for update skip locked`, que pide UPDATE sobre alguna columna: alcanza con el de `despachado_en`, la única que
-- marca. `procesarInterno` y `entregar` leen el evento (`id`, `tipo`, `version`, `ocurrido`, `datos`, `reservados`).
-- Sin INSERT propio (publica con el que hereda de crm_app), sin DELETE ni TRUNCATE y nada sobre la secuencia de `seq`
-- (el despachador no inserta en el outbox).
grant select (seq, id, tipo, version, ocurrido, datos, reservados, despachado_en) on outbox to crm_worker;
grant update (despachado_en) on outbox to crm_worker;

-- Recepciones. `procesarInterno` inserta la marca con `on conflict (suscriptor, evento_id) do nothing returning
-- evento_id`: PostgreSQL pide SELECT sobre las columnas del conflicto y la del `returning`. Ni UPDATE ni DELETE: una
-- marca no se cambia ni se borra (si se borrara, el handler volvería a correr).
grant insert (suscriptor, evento_id) on recepciones to crm_worker;
grant select (suscriptor, evento_id) on recepciones to crm_worker;

-- Suscripciones. Solo lectura de lo que usa el despacho (`id`, `tipos`, `activa`) y la entrega (`url` y `secreto`,
-- la clave HMAC). Nada de escritura: dar de alta, cambiar o desactivar una suscripción no es del worker.
grant select (id, tipos, activa, url, secreto) on suscripciones to crm_worker;

-- Entregas. `despacharOutbox` inserta una por suscripción con `on conflict (suscripcion_id, evento_id) do nothing
-- returning id`; `entregar` lee `estado`, `intentos` y `ultimo_codigo` (más las claves del join y el `where id = …
-- and estado = 'pendiente'`) y actualiza el resultado del intento. Ni DELETE ni TRUNCATE.
grant insert (id, suscripcion_id, evento_id) on entregas to crm_worker;
grant select (id, estado, intentos, ultimo_codigo, suscripcion_id, evento_id) on entregas to crm_worker;
grant update (estado, intentos, ultimo_codigo, ultimo_error, actualizada_en) on entregas to crm_worker;
