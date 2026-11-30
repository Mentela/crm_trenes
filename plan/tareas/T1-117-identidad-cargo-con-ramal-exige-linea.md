---
id: T1-117
titulo: Identidad: un cargo con ramal exige su línea y el emisor de tokens de prueba no lo amplía
etapa: 1
modulo: plataforma/identidad
estado: lista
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
