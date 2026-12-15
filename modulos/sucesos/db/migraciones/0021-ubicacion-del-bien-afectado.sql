-- La ubicación del bien afectado en la concesión (T1-137; REQ-SUC-027, REQ-RED-001; ADR 0009 §2), como la del suceso
-- (0005): el caso de uso consulta el puerto `ConsultasDeRed` con el ramal, el km y la fecha del suceso. Fuera de la
-- concesión no se rechaza (el daño ocurrió igual): el bien queda marcado. `tramo_id` es el tramo concesionado que lo
-- contiene a esa fecha, si está dentro. Los bienes ya cargados quedan como estaban (sin marca ni tramo): no se volvieron
-- a ubicar.

alter table bienes_afectados_del_dano
  add column fuera_de_la_concesion boolean not null default false,
  add column tramo_id text,
  add constraint bien_con_tramo_solo_dentro check (not fuera_de_la_concesion or tramo_id is null);
