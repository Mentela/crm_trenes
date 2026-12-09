-- Cada firma del expediente guarda el cargo con el que se firmó, tal como lo ocupaba quien firmó (T1-91; ADR 0013,
-- opción A; SO-PE-001 V.1.6 a V.1.10, V.2.5, V.3.7 y V.5; SO-001 IV.4.5). Es el texto del cargo del token de
-- `@crm/identidad` (`textoDeCargo`): `cargo`, `cargo@linea` o `cargo@linea/ramal`. Quién lo ocupaba es `firmado_por`.
--
-- El cargo tiene que ser el del firmante: `concesionario` y `operador` los firman los responsables de cada empresa
-- (`responsable_concesionario` y `responsable_operador`); los demás firmantes se llaman igual que su cargo
-- (`CARGO_DEL_FIRMANTE` de `src/dominio/expediente.ts`).
--
-- Las firmas de antes de T1-91 no comprobaban el cargo y quedan con el cargo nulo: una firma no se modifica
-- (`rechazar_cambio`). Toda firma nueva lo exige (`firma_con_cargo_ocupado`, solo al insertar: un CHECK rechazaría
-- también extender la conservación de una firma vieja).

alter table firmas_de_documento
  add column cargo_ocupado text,
  add constraint cargo_ocupado_del_firmante check (
    cargo_ocupado is null
    or cargo_ocupado ~ (
      '^'
      || case firmante
        when 'concesionario' then 'responsable_concesionario'
        when 'operador' then 'responsable_operador'
        else firmante
      end
      || '(@[^@/[:space:]]+(/[^@/[:space:]]+)?)?$'
    )
  );

create function sucesos.firma_con_cargo_ocupado() returns trigger
language plpgsql as $$
begin
  if new.cargo_ocupado is null then
    raise exception 'sucesos.%: la firma no guarda el cargo que ocupaba quien firmó', tg_table_name
      using errcode = 'check_violation',
            hint = 'ADR 0013: cada cargo lo firma quien lo ocupa en la línea o el ramal del suceso';
  end if;
  return new;
end;
$$;

create trigger firma_con_cargo_ocupado before insert on firmas_de_documento
  for each row execute function sucesos.firma_con_cargo_ocupado();
