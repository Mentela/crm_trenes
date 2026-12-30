-- Lo que cambia de lado con la hora de la toma de posesión, y la salida programada al segundo (REQ-TRA-001 y REQ-TRA-004;
-- T2-102).

-- Contrato 5.5.2: la hora de la toma decide qué trenes y qué hechos son de BCyL y cuáles del concesionario. Cada pedido
-- guarda cuántos cambian de lado, contados al pedirlo: son los que ve quien lo confirma, y al confirmar se cuentan otra
-- vez. De qué lado vienen lo dice la versión: en la 1 estaban pendientes de la toma de posesión, y en un cambio, del otro
-- lado. Nulos los cuatro en los pedidos anteriores a esta migración, que no se tocan. Que esos no se confirmen, sino que
-- se descarten y se pidan de nuevo, lo exige solo la aplicación (`exigirLosMismosNumeros`): la base no lo impide.
--
-- `acepta_propias_antes`: quien pide acepta expresamente que hechos ya propios vuelvan a BCyL, para corregir una hora
-- mal confirmada. Siempre con motivo; el respaldo ya es obligatorio.
--
-- Los pedidos no cambian después de cargados (`trafico.pedido_de_toma_de_posesion_se_responde`), y eso alcanza a estas
-- columnas.
alter table pedidos_de_toma_de_posesion
  add column trenes_a_propia integer check (trenes_a_propia >= 0),
  add column hechos_a_propia integer check (hechos_a_propia >= 0),
  add column trenes_a_bcyl integer check (trenes_a_bcyl >= 0),
  add column hechos_a_bcyl integer check (hechos_a_bcyl >= 0),
  add column acepta_propias_antes boolean not null default false,
  add constraint cambios_de_lado_completos check (
    num_nulls(trenes_a_propia, hechos_a_propia, trenes_a_bcyl, hechos_a_bcyl) in (0, 4)
  ),
  add constraint aceptacion_con_motivo check (not acepta_propias_antes or motivo is not null);

-- Técnico 9.2.1 inc. 1: la salida se muestra al segundo, así que dos que difieren en una fracción se ven iguales.
-- `not valid`: las filas que ya estén no se pueden corregir, porque la tabla no admite cambios; el caso de uso las compara
-- sin la fracción.
alter table circulaciones
  add constraint salida_sin_fraccion_de_segundo
    check (extract(microseconds from salida_programada) % 1000000 = 0) not valid;
