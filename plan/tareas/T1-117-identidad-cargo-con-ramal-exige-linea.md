---
id: T1-117
titulo: Identidad: un cargo con ramal exige su línea y el emisor de tokens de prueba no lo amplía
etapa: 1
modulo: plataforma/identidad
estado: hecha
depende: [T1-90]
requisitos: []
requiere_humano: true
---

## Objetivo

Hoy `CargoOcupado` acepta un cargo con `ramal` y sin `linea`, y `textoDeCargo` pierde el ramal. Así, el emisor de tokens de prueba (`claimsDe` y `tokenDe`) convierte un cargo de un solo ramal en uno de toda la concesión. Hay que resolverlo antes de que T1-91 use ese emisor en los tests de firma.

## Criterio de aceptación

- El tipo impide un cargo con `ramal` sin `linea`, o `textoDeCargo` lanza un error en ese caso. Test de cada caso.
- Un test verifica que un cargo de un ramal sigue limitado a ese ramal después de pasar por el emisor de prueba.

## Fuentes

- Revisión de la PR #131 (sesión de revisión, 2026-11-30); T1-90.

## Notas

- Creada por T1-115 (2026-11-30).
- `requiere_humano: true` porque plataforma/identidad siempre lo integra una persona (docs/automatizacion.md).
- Hecho (2026-11-30): `CargoOcupado` es una unión que no admite `ramal` sin `linea` (test con `@ts-expect-error` en `cargos.test.ts`), y `textoDeCargo` lanza `ErrorDeDominio` con código `cargo-sin-linea` si llega igual por un cast. Por eso `claimsDe` y `tokenDe` (que pasó a `async` para rechazar la promesa en vez de lanzar en sincrónico) no firman ese cargo. En `verificador.test.ts`, un cargo `jefe_up@belgrano/C3` pasa por el emisor y el verificador y `ocupaCargo` lo sigue limitando a C3 de Belgrano. Sin requisitos propios (la tarea tiene `requisitos: []`). Verificación: `pnpm verificar` en verde (328 archivos, 3106 tests). Revisión hecha por el mismo agente leyendo el rol de revisor-codigo y revisor-seguridad: la sesión no tenía herramienta de subagentes; sin hallazgos.
