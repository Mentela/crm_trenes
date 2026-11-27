#!/bin/sh
# Roles separados del ADR 0011 (T0-40). Lo corre la imagen de PostgreSQL solo al crear el volumen de cero;
# en un volumen existente, los crea `@crm/db/pruebas` la primera vez que corren los tests.
# Contraseñas solo de desarrollo, las mismas que usan los tests por defecto.
set -eu
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -v clave_app="${CRM_CLAVE_APP:-crm_app}" -v clave_migrador="${CRM_CLAVE_MIGRADOR:-crm_migrador}" <<'SQL'
create role crm_auditoria nologin nosuperuser nocreatedb nocreaterole noreplication nobypassrls inherit;
create role crm_app login password :'clave_app' nosuperuser nocreatedb nocreaterole noreplication nobypassrls inherit;
create role crm_migrador login password :'clave_migrador' nosuperuser nocreatedb nocreaterole noreplication nobypassrls inherit;
grant crm_auditoria to crm_migrador with inherit true, set true;
revoke temporary on database crm from public;
grant connect on database crm to crm_app;
grant connect, create on database crm to crm_migrador;
grant create on database crm to crm_auditoria;
SQL
