-- El ciclo de una versión de la línea de base ante la AC, aunque se escriba por fuera del código (T1-95; REQ-AMB-003;
-- contrato 19.4.1 a 19.4.3; anexo IV 5.5).
--
-- Una versión de la línea de base nace «congelada», pasa a «presentada» con su presentación registrada y a «aprobada»
-- u «observada» con el acto de la AC; el estado no vuelve atrás. Decisión de dominio (2026-11-28): la AC no resuelve
-- una versión que no se le presentó por el CRM, así que el acto exige la presentación previa de esa misma versión y no
-- puede ser anterior al día (argentino) de la presentación. La fecha de presentación de una versión de la línea de base
-- es la de su presentación registrada. (El SGAS no tiene estado: su `presentada_en` ya se fija una sola vez en 0004.)
--
-- Errores: 23514 (check_violation) para lo incoherente y 42501 para lo que no vuelve atrás, como el resto del esquema.

-- Una versión nace congelada y sin presentar: se presenta y se resuelve después, con su registro.
create function ambiente.version_nace_congelada() returns trigger
language plpgsql as $$
begin
  if new.estado <> 'congelada' or new.presentada_en is not null then
    raise exception 'ambiente.%: una versión nace congelada y sin presentar', tg_table_name
      using errcode = 'check_violation',
            hint = 'Se presenta con su presentación registrada y la resuelve el acto de la AC (contrato 19.4.1)';
  end if;
  return new;
end;
$$;

create trigger version_nace_congelada before insert on versiones_linea_base
  for each row execute function ambiente.version_nace_congelada();

-- congelada → presentada → aprobada u observada. Lo que ya se expidió lo rechaza `version_congelada_inmutable`, que
-- corre antes (los triggers corren por orden alfabético).
create function ambiente.version_sin_retroceso() returns trigger
language plpgsql as $$
begin
  if new.estado is distinct from old.estado
     and not ((old.estado = 'congelada' and new.estado = 'presentada')
              or (old.estado = 'presentada' and new.estado in ('aprobada', 'observada'))) then
    if old.estado = 'congelada' and new.estado in ('aprobada', 'observada') then
      raise exception 'ambiente.%: la AC no resuelve una versión que no se le presentó por el CRM', tg_table_name
        using errcode = 'check_violation';
    end if;
    raise exception 'ambiente.%: el estado de una versión no vuelve atrás (% → %)', tg_table_name, old.estado,
      new.estado
      using errcode = 'insufficient_privilege';
  end if;
  if new.presentada_en is not null and new.presentada_en is distinct from old.presentada_en
     and not exists (
       select 1 from ambiente.presentaciones_ac p
        where p.version_linea_base_id = new.id and p.presentada_en = new.presentada_en
     ) then
    raise exception 'ambiente.%: la fecha de presentación es la de su presentación registrada', tg_table_name
      using errcode = 'check_violation';
  end if;
  if new.estado in ('aprobada', 'observada') and new.estado is distinct from old.estado
     and not exists (
       select 1 from ambiente.actos_ac_linea_base a where a.version_id = new.id and a.resultado = new.estado
     ) then
    raise exception 'ambiente.%: la versión queda % solo con el acto de la AC registrado', tg_table_name, new.estado
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger version_sin_retroceso before update on versiones_linea_base
  for each row execute function ambiente.version_sin_retroceso();

-- El acto de la AC exige la presentación registrada de esa versión y no es anterior a su día de presentación.
create function ambiente.acto_sobre_lo_presentado() returns trigger
language plpgsql as $$
declare
  presentada timestamptz;
begin
  select p.presentada_en into presentada
    from ambiente.presentaciones_ac p
   where p.version_linea_base_id = new.version_id;
  if not found then
    raise exception 'ambiente.%: la AC no resuelve una versión que no se le presentó por el CRM', tg_table_name
      using errcode = 'check_violation',
            hint = 'Primero se registra la presentación con su constancia (contrato 19.4.1)';
  end if;
  if new.fecha < (presentada at time zone 'America/Argentina/Buenos_Aires')::date then
    raise exception 'ambiente.%: el acto de la AC no puede ser anterior a la presentación de la versión', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger acto_sobre_lo_presentado before insert on actos_ac_linea_base
  for each row execute function ambiente.acto_sobre_lo_presentado();
