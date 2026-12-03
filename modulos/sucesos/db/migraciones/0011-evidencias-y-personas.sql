-- Evidencias y personas del suceso (T1-29; REQ-SUC-010 y REQ-SUC-024). Las evidencias ya tienen su tabla inalterable
-- (`evidencias_del_suceso`, 0003): los casos de uso de `src/aplicacion/evidencias.ts` suben el archivo a `@crm/archivos`
-- y guardan ahí su referencia exacta y su huella.
--
-- Personas (SO-PE-001 V.3.3.5 a V.3.3.8 y formulario /03; reglamento operativo arts. 403 y 406): se identifica a los
-- testigos, las víctimas, los conductores de los vehículos y a quien socorrió, con nombre, documento, domicilio y
-- teléfono. `personas_del_suceso` ya es la tabla reservada (Ley 25.326, comentario `reservado` en 0002): suma el
-- domicilio y los dos roles que faltaban. Ninguna ruta la lee (su lectura auditada es T1-87); solo se escribe y se
-- cuenta.

alter table personas_del_suceso
  add column domicilio text check (length(domicilio) <= 400);

alter table personas_del_suceso drop constraint personas_del_suceso_rol_check;
alter table personas_del_suceso add constraint personas_del_suceso_rol_check
  check (rol in ('conductor', 'jefe_tren', 'testigo', 'victima', 'personal', 'conductor_vehiculo', 'socorrista'));

comment on column personas_del_suceso.domicilio is
  'reservado: domicilio de la persona (Ley 25.326). Solo lo lee una consulta auditada (T1-87).';
