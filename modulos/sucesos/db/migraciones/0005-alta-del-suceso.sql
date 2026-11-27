-- Lo que el alta y la edición del suceso (T1-22) guardan además de lo de 0002:
--
-- - La ubicación en la concesión (REQ-RED-001, ADR 0009 §2): el caso de uso consulta el puerto `ConsultasDeRed` con
--   el ramal, el km y la fecha del suceso, y una ubicación fuera de la concesión no se rechaza (el accidente ocurrió
--   igual): queda marcada. `tramo_id` es el tramo concesionado que la contiene a esa fecha, si está dentro.
-- - Las marcas de incendio, derrame y daño ambiental, que publica el evento del suceso (las usan ambiente y el
--   boletín; SO-001 III.1.3: el accidente grave puede incluir daño ambiental grave).
-- - La no conformidad o deficiencia de seguridad (REQ-SUC-002; SO-001 III.2): no es una incidencia y va al SGSO.
-- - Los datos faltantes de los once del aviso inicial (REQ-SUC-001; SO-PE-001 V.1.1.1): quedan listados en el suceso,
--   y sin ellos (o con «no aplica» fundado) no pasa a «informado».

alter table sucesos
  add column fuera_de_la_concesion boolean not null default false,
  add column tramo_id text,
  add column incendio boolean not null default false,
  add column derrame boolean not null default false,
  add column dano_ambiental boolean not null default false,
  add column no_conformidad text check (no_conformidad in ('no_conformidad', 'deficiencia_seguridad')),
  add column datos_faltantes text[] not null default '{}',
  add constraint tramo_solo_dentro check (not fuera_de_la_concesion or tramo_id is null),
  -- SO-001 III.2: una no conformidad va al SGSO y nunca es un accidente.
  add constraint no_conformidad_al_sgso
    check ((no_conformidad is null) = (registro <> 'sgso') and (no_conformidad is null or clase = 'incidente')),
  -- REQ-SUC-001: «informado» exige los once datos (o su «no aplica» fundado).
  add constraint informado_sin_faltantes
    check (estado <> 'informado' or cardinality(datos_faltantes) = 0);
