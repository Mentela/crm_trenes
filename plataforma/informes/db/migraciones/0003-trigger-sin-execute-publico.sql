-- Grants explícitos, nunca por defecto (ADR 0011; T1-265). PostgreSQL da EXECUTE a PUBLIC en toda función nueva, y
-- 0001-informes.sql creó rechazar_cambio_de_emitido() sin quitárselo. Se quita y no se otorga a nadie: la función
-- solo corre como trigger (emitidos_inalterables y emitidos_sin_truncate), y un trigger dispara sin que quien hace
-- el update, delete o truncate tenga EXECUTE sobre su función. Así el catálogo del esquema queda en lista cerrada.
revoke execute on function informes.rechazar_cambio_de_emitido() from public;
