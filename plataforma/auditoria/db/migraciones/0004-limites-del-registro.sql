-- Límites del registro antes de tomar la cabeza y registrado_en en milisegundos (técnico 9.1.4 y 9.2.5; contrato
-- 7.2.9.1; T0-44, hallazgos bajos de la revisión adversarial de la PR #45 sobre 0002-endurecer.sql):
--   1. encadenar() rechaza, antes de bloquear la cabeza, un antes o despues con más de 32 niveles de anidamiento
--      (json_canonico() es recursiva y desborda la pila con unos 600) o con más de 262144 bytes en el texto de
--      jsonb (la huella de un millón de números tarda unos 40 s, con el lock global de la cabeza tomado). auditar()
--      corta antes, con 128 KiB del JSON de JS (LIMITES_DE_AUDITORIA); acá va el doble porque el texto de jsonb
--      suma espacios y escribe los números enteros, y este control es la red para el INSERT directo.
--   2. encadenar() rechaza un registrado_en con precisión menor al milisegundo: la huella y verificarCadena()
--      trabajan en milisegundos y el resto quedaría fuera de la huella.

-- 1. Sin recursión: `.**{32}` recorre solo hasta el nivel 32, y un contenedor ahí es el nivel 33.
create function auditoria.acotar(valor jsonb, campo text) returns void
language plpgsql immutable parallel safe
set search_path = pg_catalog, pg_temp
as $$
begin
  if valor is null then
    return;
  end if;
  if octet_length(valor::text) > 262144 then
    raise exception 'auditoria.registro: % tiene más de 262144 bytes', campo
      using errcode = 'check_violation';
  end if;
  if jsonb_path_exists(valor, 'strict $.**{32} ? (@.type() == "array" || @.type() == "object")') then
    raise exception 'auditoria.registro: % tiene más de 32 niveles de anidamiento', campo
      using errcode = 'check_violation';
  end if;
end;
$$;
alter function auditoria.acotar(jsonb, text) owner to crm_auditoria;
revoke execute on function auditoria.acotar(jsonb, text) from public;

-- 1 y 2. Igual que en 0002 y 0003 (SECURITY DEFINER de crm_auditoria, search_path fijo), con los límites antes del
-- `for update` sobre la cabeza (un registro que no los cumple no frena a las demás escrituras auditadas) y el
-- control de milisegundos junto a los demás de registrado_en, que son baratos.
create or replace function auditoria.encadenar() returns trigger
language plpgsql
security definer
set search_path = pg_catalog, auditoria, pg_temp
as $$
declare
  cabeza record;
  marca text;
begin
  perform auditoria.acotar(new.antes, 'antes');
  perform auditoria.acotar(new.despues, 'despues');

  select c.secuencia, c.huella, c.registrado_en into cabeza from auditoria.cabeza c for update;
  if not found or cabeza.secuencia <> new.secuencia - 1 or cabeza.huella <> new.huella_anterior then
    raise exception 'auditoria.registro: el registro % no sigue a la cabeza de la cadena', new.secuencia
      using errcode = 'integrity_constraint_violation';
  end if;
  -- La huella escribe registrado_en con milisegundos (toISOString() y to_char(…, 'MS')): un resto menor no
  -- quedaría cubierto y se podría cambiar sin romper la cadena.
  if new.registrado_en <> date_trunc('milliseconds', new.registrado_en) then
    raise exception 'auditoria.registro: el registrado_en del registro % (%) tiene precisión menor al milisegundo',
      new.secuencia, new.registrado_en
      using errcode = 'check_violation';
  end if;
  -- Contrato 7.2.9.1 y técnico 9.2.5: la trazabilidad exige que el orden de la cadena sea el del tiempo.
  if new.registrado_en < cabeza.registrado_en then
    raise exception 'auditoria.registro: el registrado_en del registro % (%) retrocede respecto del anterior (%)',
      new.secuencia, new.registrado_en, cabeza.registrado_en
      using errcode = 'check_violation';
  end if;
  -- Sin este tope, un registro posdatado dejaría a toda la auditoría siguiente como «antedatada».
  if new.registrado_en > clock_timestamp() then
    raise exception 'auditoria.registro: el registrado_en del registro % (%) es posterior a la hora de la base',
      new.secuencia, new.registrado_en
      using errcode = 'check_violation';
  end if;
  if new.huella is distinct from auditoria.huella_de(new.secuencia, new.registrado_en, new.actor, new.accion,
       new.recurso, new.antes, new.despues, new.huella_anterior) then
    raise exception 'auditoria.registro: la huella del registro % no coincide con su contenido', new.secuencia
      using errcode = 'integrity_constraint_violation';
  end if;

  marca := format('%s/%s/%s', pg_current_xact_id(), new.secuencia, new.huella);
  perform set_config('auditoria.marca_de_encadenar', marca, true);
  update auditoria.cabeza
     set secuencia = new.secuencia, huella = new.huella, registrado_en = new.registrado_en;
  perform set_config('auditoria.marca_de_encadenar', '', true);
  return new;
end;
$$;
