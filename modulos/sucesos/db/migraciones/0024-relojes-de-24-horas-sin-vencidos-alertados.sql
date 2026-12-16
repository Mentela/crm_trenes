-- La tarea de los relojes de 24 h del suceso (T1-171, T1-324; técnico 8.3.1, contrato 7.6.4.1 y 24.3.1) corre cada
-- 5 minutos. El índice de 0019 tiene el mismo predicado que su consulta (abiertos y de 24 h), así que incluye todos los
-- relojes vencidos que nunca se cumplen: cada corrida los recorría y sondeaba si ya tenían su alerta, y el costo crecía
-- sin techo con los vencidos ya alertados aunque no hubiera nada que avisar.
--
-- `alertado_vencido_en` marca el reloj que ya tiene su alerta «vencido» en `alertas_de_reloj_del_suceso`: la escribe la
-- tarea en la misma transacción del sublote que inserta la alerta, y el índice nuevo deja afuera los marcados. Después
-- de la de vencido no sale ninguna otra alerta del reloj, salvo que una edición del suceso mueva su vencimiento al
-- futuro sin que haya avisado «por vencer»: entonces la edición borra la marca (`sincronizarRelojes`).

alter table relojes_del_suceso add column alertado_vencido_en timestamptz;

comment on column relojes_del_suceso.alertado_vencido_en is
  'Hora en que la tarea de los relojes de 24 h dejó (o encontró) la alerta «vencido» del reloj: sale del índice por cursor.';

-- Los relojes que ya tienen su alerta de vencido, con la hora de esa alerta. Con la misma regla que la tarea y la
-- edición: el reloj que una edición llevó a un vencimiento futuro sin haber avisado «por vencer» queda sin marcar, en
-- el índice, y recibe esa alerta a la hora 18.
update relojes_del_suceso r
  set alertado_vencido_en = a.avisado_en
  from alertas_de_reloj_del_suceso a
  where a.reloj_id = r.id and a.estado = 'vencido' and r.alertado_vencido_en is null
    and (r.vence < now() or exists (
      select 1 from alertas_de_reloj_del_suceso a2 where a2.reloj_id = r.id and a2.estado = 'por_vencer'));

create index relojes_de_24_horas_por_avisar on relojes_del_suceso (vence, id)
  where cumplido_en is null and descartado_en is null and alertado_vencido_en is null
    and tipo in ('restitucion', 'restablecimiento', 'hecho_relevante');

drop index relojes_de_24_horas_por_cursor;
