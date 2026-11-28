-- La firma queda atada a quien la pone (revisión de la PR #86; REQ-SUC-008 y REQ-SUC-011):
--
-- - El expediente registra la empresa operadora que participa del suceso (SO-001 IV.4.5 y SO-PE-001 V.5: el acta
--   conjunta la firman los responsables de las dos empresas). Solo un usuario de esa empresa, con rol `operador`, firma
--   por el operador y lee los documentos que lleva su firma (`validarQuienFirma` de `dominio/expediente.ts`).
-- - Una misma persona no firma dos cargos de la misma versión: el acta conjunta no la completa una sola persona, ni los
--   cuatro jefes del informe /02 los firma uno solo.

alter table expedientes_del_suceso
  add column empresa_operadora text
    check (empresa_operadora is null or (btrim(empresa_operadora) <> '' and length(empresa_operadora) <= 100));

alter table firmas_de_documento
  add constraint una_firma_por_persona unique (version_id, firmado_por);
