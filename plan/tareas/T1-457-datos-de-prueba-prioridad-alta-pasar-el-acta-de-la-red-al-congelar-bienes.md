---
id: T1-457
titulo: Datos de prueba: prioridad alta: pasar el acta de la red al congelar bienes
etapa: 1
modulo: apps/datos-de-prueba
estado: lista
depende: [T1-432, T1-453]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

`apps/datos-de-prueba/src/montaje.ts` arma el plugin de bienes, y la carga congela el inventario inicial de Belgrano. Le tiene que pasar la lectura del acta de la red, igual que la API ([T1-454](T1-454-api-prioridad-alta-conectar-el-acta-de-la-red-con-el-inventario-inicial-de-bienes.md)), para que la carga siga andando cuando bienes la exija.

## Criterio de aceptación

- `montaje.ts` le pasa al plugin de bienes la lectura de `@crm/red-ferroviaria/consultas`.
- La carga de datos de prueba termina igual que hoy, también repetida, y el inventario de Belgrano queda congelado con su acta.
- Los tests existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.1, 5.4.2 y 6.1.4 a 6.1.6; ADR 0009; REQ-BIE-006.

## Notas

- **Sensible:** va en la cadena de la primera toma de posesión. No toca datos reales.
- Pedida por la sesión de revisión en la PR #465, 2026-12-24.
