-- El tope de la verificación del inventario inicial por usuario e inventario (T1-294; REQ-BIE-006 y REQ-BIE-007;
-- contrato 5.4.2, 9.6.7 y 34.3; ADR 0017, A + D).
--
-- Cada verificación lee los PDF del acta y de las constancias del almacén, recorre la cadena de la auditoría y deja un
-- registro `verificar` (que toma la cabeza global de la cadena): sin tope, quien puede leer el inventario la repetiría
-- sin cota. La cuenta va acá y no en la auditoría: la fecha es la del reloj inyectado de la aplicación (`registrado_en`
-- sale del reloj de la base) y se cuenta por actor, cosa que el historial no filtra.
--   `intento`: una verificación que pasó el tope, anotada antes de leer el almacén y la cadena (cuenta aunque falle).
--   `rechazo`: la marca de que el 429 de esta ventana ya se auditó. Un 429 no deja intento.
-- Se cuenta, se marca y se purga bajo un candado propio por usuario e inventario (`topeDeVerificacion.ts`), en una
-- transacción corta. La purga borra las filas de ese usuario e inventario que salieron de la ventana: por cada par
-- quedan a lo sumo `llamadas` intentos y una marca de rechazo.

create table verificacion_del_inventario_intento (
  id bigint generated always as identity primary key,
  usuario text not null check (btrim(usuario) <> '' and length(usuario) <= 200),
  inventario_id text not null references inventarios_iniciales (id),
  tipo text not null check (tipo in ('intento', 'rechazo')),
  -- Del reloj inyectado de la aplicación, no de la base.
  en timestamptz not null
);

create index verificacion_del_inventario_intento_por_usuario
  on verificacion_del_inventario_intento (usuario, inventario_id, en);

-- La aplicación (crm_app, ADR 0011) cuenta, anota y purga lo que salió de la ventana; no es una constancia.
select plataforma.otorgar_a_app('verificacion_del_inventario_intento', array['select', 'insert', 'delete']);
