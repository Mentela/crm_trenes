-- Endurece la auditoría encadenada (técnico 9.1.4 y 9.2.5; contrato 7.2.9.1; ARO art. 6: «registrada en forma
-- inviolable») sin cambiar roles ni propiedades (T0-36; los roles separados llegan con T0-42, ADR 0011):
--   1. la cabeza solo la mueve el UPDATE que marca `encadenar()`, no cualquier trigger anidado;
--   2. `registrado_en` no retrocede respecto del registro anterior ni queda posterior a la hora de la base;
--   3. la base recalcula la huella con sha256() sobre el mismo JSON canónico que `huellaDeRegistro()`;
--   4. `crear_particiones()` sigue con los meses siguientes cuando uno no se puede crear.

-- 1 y 2. La cabeza guarda el `registrado_en` del último registro: el piso del siguiente.
alter table auditoria.cabeza add column registrado_en timestamptz not null default '-infinity';
-- Las cadenas ya cargadas toman el de su último registro. La migración corre como dueño de la tabla y es
-- el único lugar donde la cabeza se toca sin pasar por `encadenar()`.
alter table auditoria.cabeza disable trigger proteger;
update auditoria.cabeza c
   set registrado_en = coalesce(
     (select max(r.registrado_en) from auditoria.registro r where r.secuencia = c.secuencia), '-infinity');
alter table auditoria.cabeza enable trigger proteger;
alter table auditoria.cabeza alter column registrado_en drop default;

-- 3. JSON canónico en la base, idéntico byte a byte a `canonico()` de src/huella.ts.

-- ¿El decimal `candidato` × 10^`exponente` se lee (redondeo al más cercano, como float8in y JSON.parse) como el
-- double positivo `x`? Fuera del rango de float8 no se castea: float8in daría error en lugar de 0 o infinito.
create function auditoria.vuelve_al_double(candidato numeric, exponente integer, x float8) returns boolean
language plpgsql immutable strict parallel safe as $$
declare
  magnitud integer := length(candidato::text) + exponente; -- candidato × 10^exponente < 10^magnitud
  valor numeric;
begin
  if magnitud > 308 or magnitud < -321 then
    valor := (candidato::text || 'e' || exponente)::numeric;
    -- A partir de 2^1024 - 2^970 (máximo + medio ulp) se redondea a infinito.
    if valor >= power(2::numeric, 970) * (power(2::numeric, 54) - 1) then
      return false;
    end if;
    -- Hasta 2^-1075 (medio mínimo subnormal, empate a par) se redondea a cero.
    if valor <= (power(5::numeric, 1075)::text || 'e-1075')::numeric then
      return false;
    end if;
  end if;
  return (candidato::text || 'e' || exponente)::float8 = x;
end;
$$;

-- Un número como lo escribe JSON.stringify (Number::toString de ECMAScript, radix 10): la menor cantidad k de
-- dígitos que se vuelve a leer como el mismo double y, entre los de k dígitos, el más cercano (empate: par);
-- notación exponencial si el valor es < 1e-6 o >= 1e21. No alcanza con `float8::text`: su algoritmo (Ryu)
-- a veces da un dígito de más (9.859999999999999e+21 donde JS escribe 9.86e+21). Por eso se parte del valor
-- exacto del double (mantisa × 2^exponente, como entero decimal) y se prueba k = 1, 2, … hasta 17.
create function auditoria.numero_js(x float8) returns text
language plpgsql immutable strict parallel safe as $$
declare
  bits bigint := ('x' || encode(float8send(x), 'hex'))::bit(64)::bigint;
  exponente_binario integer := ((bits >> 52) & 2047)::integer;
  mantisa bigint := bits & 4503599627370495; -- 2^52 - 1
  exacto text;       -- dígitos de |x| = exacto × 10^escala, sin pérdida
  escala integer;
  n integer;         -- |x| = 0.<exacto> × 10^n
  resto text;
  mitad text;
  q numeric;
  cercano numeric;   -- el de p dígitos más cercano a |x|
  vecino numeric;    -- el de p dígitos del otro lado de |x|
  elegido numeric;
  digitos text;
  k integer;
  resultado text;
begin
  if exponente_binario = 2047 then
    return 'null'; -- JSON.stringify(NaN) y JSON.stringify(Infinity)
  end if;
  if exponente_binario = 0 then
    if mantisa = 0 then
      return '0'; -- también -0: JSON.stringify(-0) = "0"
    end if;
    exponente_binario := -1074; -- subnormal
  else
    mantisa := mantisa + 4503599627370496; -- bit implícito 2^52
    exponente_binario := exponente_binario - 1075;
  end if;
  if exponente_binario >= 0 then
    exacto := trunc(mantisa * power(2::numeric, exponente_binario))::text;
    escala := 0;
  else
    -- m × 2^-e = m × 5^e × 10^-e: un entero exacto corrido e lugares.
    exacto := trunc(mantisa * power(5::numeric, -exponente_binario))::text;
    escala := exponente_binario;
  end if;
  n := length(exacto) + escala;

  for p in 1 .. 17 loop
    q := left(exacto, p)::numeric;
    resto := substr(exacto, p + 1);
    if rtrim(resto, '0') = '' then
      elegido := q; -- |x| tiene p dígitos o menos: es exacto
      exit;
    end if;
    mitad := rpad('5', length(resto), '0');
    if resto > mitad or (resto = mitad and q % 2 = 1) then
      cercano := q + 1;
      vecino := q;
    else
      cercano := q;
      vecino := q + 1;
    end if;
    if auditoria.vuelve_al_double(cercano, n - p, abs(x)) then
      elegido := cercano;
    elsif auditoria.vuelve_al_double(vecino, n - p, abs(x)) then
      elegido := vecino;
    end if;
    if elegido is not null then
      -- q + 1 puede llegar a 10^p: un dígito más, mismo valor.
      n := n - p + length(elegido::text);
      exit;
    end if;
  end loop;
  if elegido is null then
    raise exception 'auditoria.numero_js: ningún decimal de hasta 17 dígitos vuelve a %', x;
  end if;
  digitos := rtrim(elegido::text, '0');
  k := length(digitos);
  if k <= n and n <= 21 then
    resultado := digitos || repeat('0', n - k);
  elsif 0 < n and n <= 21 then
    resultado := left(digitos, n) || '.' || substr(digitos, n + 1);
  elsif -6 < n and n <= 0 then
    resultado := '0.' || repeat('0', -n) || digitos;
  else
    resultado := left(digitos, 1)
      || case when k > 1 then '.' || substr(digitos, 2) else '' end
      || 'e' || case when n - 1 >= 0 then '+' else '-' end || abs(n - 1)::text;
  end if;
  return case when bits < 0 then '-' || resultado else resultado end;
end;
$$;

-- Clave de orden que reproduce `Array.prototype.sort()` de JS sobre las claves de un objeto: compara unidades
-- UTF-16, que difiere del orden de bytes UTF-8 solo entre U+E000–U+FFFF (bytes iniciales EE y EF) y los
-- caracteres suplementarios (F0–F4, surrogates en UTF-16, que van antes). Subir EE y EF a F5 y F6, que no
-- aparecen en UTF-8 válido, deja esos caracteres después de los suplementarios sin alterar el resto.
create function auditoria.clave_utf16(clave text) returns bytea
language plpgsql immutable strict parallel safe as $$
declare
  bytes bytea := convert_to(clave, 'UTF8');
begin
  for i in 0 .. length(bytes) - 1 loop
    if get_byte(bytes, i) in (238, 239) then
      bytes := set_byte(bytes, i, get_byte(bytes, i) + 7);
    end if;
  end loop;
  return bytes;
end;
$$;

-- JSON con las claves de cada objeto ordenadas como en JS; textos escapados como JSON.stringify (to_json
-- escapa lo mismo: comillas, barra, \b \f \n \r \t y el resto de los controles como \u00xx en minúsculas).
create function auditoria.json_canonico(valor jsonb) returns text
language plpgsql immutable parallel safe as $$
begin
  if valor is null then
    return 'null';
  end if;
  case jsonb_typeof(valor)
    when 'object' then
      return '{' || coalesce(
        (select string_agg(to_json(e.clave)::text || ':' || auditoria.json_canonico(e.valor), ','
                           order by auditoria.clave_utf16(e.clave))
           from jsonb_each(valor) as e(clave, valor)), '') || '}';
    when 'array' then
      return '[' || coalesce(
        (select string_agg(auditoria.json_canonico(e.valor), ',' order by e.posicion)
           from jsonb_array_elements(valor) with ordinality as e(valor, posicion)), '') || ']';
    when 'string' then
      return to_json(valor #>> '{}')::text;
    when 'number' then
      return auditoria.numero_js((valor #>> '{}')::float8);
    else
      return valor::text; -- true, false, null
  end case;
end;
$$;

-- La misma huella que `huellaDeRegistro()`: SHA-256 de la huella anterior seguida de
-- [secuencia, registrado_en ISO en UTC con milisegundos, actor, accion, recurso, antes, despues].
create function auditoria.huella_de(
  secuencia bigint, registrado_en timestamptz, actor text, accion text, recurso text,
  antes jsonb, despues jsonb, huella_anterior text
) returns text
language plpgsql stable parallel safe as $$
declare
  utc timestamp;
begin
  if not isfinite(registrado_en) then
    raise exception 'auditoria.registro: registrado_en tiene que ser un instante finito'
      using errcode = 'check_violation';
  end if;
  utc := registrado_en at time zone 'UTC';
  -- Date.toISOString() usa otro formato fuera de los años 0001 a 9999.
  if extract(year from utc) not between 1 and 9999 then
    raise exception 'auditoria.registro: registrado_en fuera de los años 0001 a 9999'
      using errcode = 'check_violation';
  end if;
  return encode(sha256(convert_to(
    huella_anterior || '['
      || secuencia::text || ','
      || to_json(to_char(utc, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))::text || ','
      || to_json(actor)::text || ','
      || to_json(accion)::text || ','
      || to_json(recurso)::text || ','
      || auditoria.json_canonico(antes) || ','
      || auditoria.json_canonico(despues)
      || ']',
    'UTF8')), 'hex');
end;
$$;

-- Cada INSERT tiene que seguir a la cabeza, no retroceder en el tiempo, no adelantarse a la base y traer la
-- huella de su contenido. Recién entonces avanza la cabeza, con la marca que espera `proteger_cabeza()`.
create or replace function auditoria.encadenar() returns trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
declare
  cabeza record;
  marca text;
begin
  select c.secuencia, c.huella, c.registrado_en into cabeza from auditoria.cabeza c for update;
  if not found or cabeza.secuencia <> new.secuencia - 1 or cabeza.huella <> new.huella_anterior then
    raise exception 'auditoria.registro: el registro % no sigue a la cabeza de la cadena', new.secuencia
      using errcode = 'integrity_constraint_violation';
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

-- La cabeza solo se mueve desde `encadenar()`: deja pasar el UPDATE anidado que trae la marca que acaba de fijar
-- `encadenar()` para esta transacción y esta cabeza nueva, y lo borra apenas termina. Otro trigger anidado (lo
-- que antes alcanzaba con `pg_trigger_depth() > 1`) ya no la mueve.
--
-- Límite: mientras la aplicación y la auditoría compartan un solo rol, la marca solo frena el salto accidental o
-- por anidamiento, no un UPDATE deliberado de la aplicación: el formato de la marca se lee en `pg_proc.prosrc`
-- y cualquiera puede fijarla con `set_config`. La garantía real (`current_user = crm_auditoria`, la aplicación
-- sin UPDATE sobre la cabeza) llega con T0-42 (ADR 0011); hasta entonces, la reescritura deliberada la delata
-- el anclaje externo de la cabeza (`anclarCabeza()`).
create or replace function auditoria.proteger_cabeza() returns trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
begin
  if tg_op = 'UPDATE'
     and pg_trigger_depth() > 1
     and current_setting('auditoria.marca_de_encadenar', true)
         = format('%s/%s/%s', pg_current_xact_id(), new.secuencia, new.huella) then
    return new;
  end if;
  raise exception 'auditoria.cabeza solo avanza al insertar en auditoria.registro: % rechazado', tg_op
    using errcode = 'insufficient_privilege';
end;
$$;

-- 4. Cada mes en su propio bloque: si uno no se puede crear (típicamente porque ya tiene filas en
-- `registro_fuera_de_rango`, y PostgreSQL no deja crear una partición que dejaría filas de la por defecto
-- fuera de su rango), queda un WARNING en el log y en la respuesta, y se sigue con los meses siguientes.
-- Devuelve los nombres de las particiones que no se pudieron crear.
drop function auditoria.crear_particiones(date, integer);
create function auditoria.crear_particiones(desde date, meses integer) returns text[]
language plpgsql as $$
declare
  inicio date;
  nombre text;
  fallidas text[] := '{}';
begin
  perform pg_advisory_xact_lock(hashtext('auditoria.crear_particiones'));
  for i in 0 .. meses - 1 loop
    inicio := (date_trunc('month', desde) + make_interval(months => i))::date;
    nombre := format('registro_%s', to_char(inicio, 'YYYY_MM'));
    if to_regclass(format('auditoria.%I', nombre)) is null then
      begin
        execute format(
          'create table auditoria.%I partition of auditoria.registro for values from (%L) to (%L)',
          nombre, inicio::text || ' 00:00:00+00', (inicio + interval '1 month')::date::text || ' 00:00:00+00');
        execute format(
          'create trigger rechazar_truncate before truncate on auditoria.%I '
          'for each statement execute function auditoria.rechazar_cambios()', nombre);
      exception when others then
        fallidas := fallidas || nombre;
        raise warning 'auditoria.crear_particiones: no se pudo crear auditoria.%: % (%)', nombre, sqlerrm, sqlstate
          using hint = 'Si ya hay filas de ese mes en auditoria.registro_fuera_de_rango, el mes queda en la '
                       'partición por defecto; la cadena no se pierde ni se altera.';
      end;
    end if;
  end loop;
  return fallidas;
end;
$$;
