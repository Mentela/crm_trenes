---
id: T1-91
titulo: Sucesos: firmar un documento del expediente exige ocupar el cargo con el que se firma
etapa: 1
modulo: modulos/sucesos
estado: lista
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
