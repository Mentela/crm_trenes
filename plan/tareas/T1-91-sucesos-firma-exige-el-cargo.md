---
id: T1-91
titulo: Sucesos: firmar un documento del expediente exige ocupar el cargo con el que se firma
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-24, T1-89, T1-90, T1-117]
requisitos: []
requiere_humano: true
---

## Objetivo

Segunda parte del [ADR 0013](../../docs/adr/0013-cargos-firmantes-como-roles-funcionales.md): que `validarQuienFirma` exija, además de la empresa y el rol de base de T1-24, que el usuario ocupe el cargo que firma en la línea o el ramal del suceso.

## Criterio de aceptación

- `validarQuienFirma` exige `ocupaCargo(usuario, cargo, { linea, ramal })` (T1-90) además de lo que ya pide T1-24; firmar con un cargo que no se ocupa responde 403 (test REQ-SUC-008).
- El acta conjunta exige el cargo de responsable del concesionario de un lado y el de responsable del operador, de la empresa operadora registrada, del otro (test REQ-SUC-011).
- Los tests de firma usan usuarios con su cargo; los existentes que firmaban sin cargo se reescriben con el usuario que ocupa el cargo, sin debilitar ningún assert (anotar en la PR cuáles y por qué).
- Cada firma guarda el cargo y quién lo ocupaba al firmar; la auditoría y el evento `sucesos.documento-firmado` lo incluyen (y el SPEC.md lo documenta).
- Toda escritura sigue pasando por `src/aplicacion/` en una transacción que audita y publica su evento; los cambios de esquema van en migraciones nuevas (una aplicada no se edita).
- Los tests de integración corren contra la base real, sin mocks de la base, y los que cubren un requisito lo nombran en el título.

## Fuentes

- [ADR 0013](../../docs/adr/0013-cargos-firmantes-como-roles-funcionales.md)
- [plan/requisitos/SUC.md](../requisitos/SUC.md) (REQ-SUC-008 y REQ-SUC-011, ya `hecho`)
- SO-PE-001 V.1.6 a V.1.10, V.2.5, V.3.7 y V.5; SO-001 IV.4.5

## Notas

- T1-119 (2026-11-30): depende de T1-117, porque los tests de firma necesitan un cargo con línea y ramal bien formado en el emisor de tokens de prueba.

- Creada por la sesión de revisión el 2026-11-28 con lo que quedó pendiente al integrar la PR #86 (comentarios de revisión en la PR).
- `requiere_humano: true`: firmas con efecto legal ante Seguridad Operacional y la AC, y depende de T1-90, que requiere a una persona.

- Plan e implementación (2026-12-09):
  1. Dominio (`src/dominio/expediente.ts`): `CARGO_DEL_FIRMANTE` mapea cada firmante del formulario al cargo de `@crm/identidad` (`concesionario` → `responsable_concesionario`, `operador` → `responsable_operador`; los demás, el mismo nombre). `validarQuienFirma` exige la empresa y el rol de T1-24 (ahora `validarEmpresaQueFirma`) y además `ocupaCargo(usuario, cargo, { linea, ramal })` del suceso; si no, 403. Devuelve el cargo ocupado más específico (ramal, línea, concesión).
  2. Base (`db/migraciones/0017-firma-con-cargo-ocupado.sql`): `firmas_de_documento.cargo_ocupado` (`cargo`, `cargo@linea` o `cargo@linea/ramal`), un CHECK que lo ata al cargo del firmante y un trigger que lo exige en toda firma nueva. Las firmas anteriores quedan con nulo (una firma no se modifica).
  3. Aplicación (`src/aplicacion/expediente.ts`): la firma guarda `cargo_ocupado`; la auditoría (`firmar`) y el evento `sucesos.documento-firmado` suman `cargo`, `cargoOcupado` y `firmadoPor` (campos agregados, versión 1). Las lecturas de firmas devuelven `cargoOcupado`. SPEC.md lo documenta.
  4. Tests (TDD): REQ-SUC-008 (403 sin el cargo, con otro cargo, en otra línea u otro ramal; el más específico; rastro en base, auditoría y evento; la base exige el cargo) y REQ-SUC-011 (el acta exige los dos responsables, de la empresa operadora registrada).
- Tests existentes reescritos con el usuario que ocupa el cargo, sin debilitar asserts: `http/expediente.test.ts`, `http/expedienteConcurrencia.test.ts`, `http/evidencias.test.ts`, `http/investigacion.test.ts` (firmaban con un usuario del concesionario sin cargo), `db/expediente.test.ts` (inserts directos sin `cargo_ocupado`, que ahora la base rechaza) y `dominio/expediente.test.ts` (los casos de empresa y rol dan a cada usuario todos los cargos para seguir probando solo la empresa y el rol).
- Fuera del alcance: la planilla de costos de daños (SO-PE-001/04 de T1-31, que firma el Jefe de UP) y el informe de investigación (T1-30) siguen con `validarEmpresaQueFirma` (empresa y rol): no son documentos del expediente y el ADR 0013 no dice qué cargo firma el informe de investigación. Exigirle el cargo a la planilla /04 queda para otra tarea.
- Verificación: `pnpm verificar` en verde (415 archivos, 4161 tests). Sin pantallas: el tipo web de la firma no cambia (el campo nuevo es opcional para la web), sin e2e.
