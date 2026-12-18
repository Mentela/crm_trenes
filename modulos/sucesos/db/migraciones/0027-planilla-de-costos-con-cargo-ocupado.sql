-- La planilla de costos SO-PE-001/04 la firma quien ocupa el cargo de Jefe de UP en la línea y el ramal del suceso
-- (T1-240; REQ-SUC-027; SO-PE-001 V.1.6 a V.1.10 y V.3.7; ADR 0013, opción A), como las firmas del expediente desde
-- T1-91 (0017). La firma guarda el cargo como lo ocupaba quien firmó: el texto del cargo del token de `@crm/identidad`
-- (`textoDeCargo`): `jefe_up`, `jefe_up@linea` o `jefe_up@linea/ramal`. Quién lo ocupaba es `firmado_por`.
--
-- Las planillas firmadas antes de T1-240 no comprobaban el cargo y quedan con el cargo nulo: una firma no se modifica.
-- Por eso la exigencia no va en un CHECK (la violarían esas filas y, con NOT VALID, cualquier UPDATE posterior de ellas,
-- como iniciar o cerrar la reconstrucción o extender `conservar_hasta`, volvería a evaluarlo y fallaría): el CHECK es
-- solo de forma y la exigencia la pone el trigger en la transición a firmada (decisión de T1-260, `plan/decisiones.md`).

alter table danos_de_terceros
  add column cargo_ocupado text,
  -- Si hay cargo, es el de Jefe de UP y la planilla está firmada.
  add constraint cargo_ocupado_de_la_planilla check (
    cargo_ocupado is null
    or (firmado_en is not null and cargo_ocupado ~ '^jefe_up(@[^@/[:space:]]+(/[^@/[:space:]]+)?)?$')
  );

-- Al firmarse (la fila pasa a tener `firmado_en`, o se inserta firmada) exige el cargo; firmada, el cargo no cambia
-- (`dano_de_terceros_avanza`, de la 0013, no conoce la columna).
create function sucesos.planilla_de_costos_con_cargo() returns trigger
language plpgsql as $$
begin
  if new.firmado_en is not null and (tg_op = 'INSERT' or old.firmado_en is null) and new.cargo_ocupado is null then
    raise exception 'sucesos.%: la firma de la planilla /04 no guarda el cargo que ocupaba quien firmó', tg_table_name
      using errcode = 'check_violation',
            hint = 'SO-PE-001 V.3.7 y ADR 0013: la planilla /04 la firma quien ocupa el cargo de Jefe de UP';
  end if;
  if tg_op = 'UPDATE' and old.firmado_en is not null and new.cargo_ocupado is distinct from old.cargo_ocupado then
    raise exception 'sucesos.%: el cargo de una planilla /04 firmada no cambia', tg_table_name
      using errcode = 'insufficient_privilege',
            hint = 'Contrato 9.3.3 y SO-PE-001/04: lo firmado se conserva como se firmó';
  end if;
  return new;
end;
$$;

create trigger planilla_de_costos_con_cargo before insert or update on danos_de_terceros
  for each row execute function sucesos.planilla_de_costos_con_cargo();
