---
id: T1-539
titulo: Identidad: usa la función común del camino de la dirección
etapa: 1
modulo: plataforma/identidad
estado: hecha
depende: [T1-527, T1-537]
requisitos: [REQ-PLA-001, REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Que haya una sola regla para sacar los datos de una dirección. Identidad deja su copia (`src/direccion.ts`) y usa la de `@crm/nucleo`.

## Criterio de aceptación

- La auditoría de las rutas reservadas y las respuestas 401 y 403 guardan lo mismo que hoy: los tests de [T1-527](T1-527-identidad-lo-que-sigue-al-camino-de-la-direccion-no-queda-en-la-auditoria.md) pasan sin tocarlos.
- No queda otra copia de la regla en el paquete. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 4; contrato 24.3.3; REQ-PLA-001 y REQ-PLA-003.

## Notas

- **Sensible, prioridad baja:** decide qué queda en la auditoría. Lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Pedida por la sesión de revisión en la PR #549, 2026-12-28.

### Qué se hizo (2026-12-28)

- `src/plugin.ts` importa `soloElCamino` de `@crm/nucleo` y se borró `src/direccion.ts`. Las dos versiones eran iguales salvo una coma en un comentario. El paquete ya dependía del núcleo.
- La copia no salía por `src/index.ts` ni por los `exports` del paquete, y nadie más la importaba.
- **`src/direccion.test.ts` queda,** ahora sobre la función del núcleo: cambió solo la línea del `import`, porque el archivo que nombraba ya no está. Sus 15 casos y sus asserts son los mismos, y también están en el test del núcleo. `plugin.test.ts` no cambió.
- `SPEC.md` nombra la función del núcleo. `docs/arquitectura.md` no cambia: la línea de T1-537 ya cuenta el patrón.

### Límites

- Son los de T1-527 y T1-537: lo que va dentro del camino se guarda.
- Desde ahora, un cambio en `plataforma/nucleo/src/direccion.ts` cambia qué queda en la auditoría.
- La API sigue con su propia función (`apps/api/src/direccion.ts`) hasta T1-538.

### Verificación

- **En rojo:** sin la copia y antes de cambiar los `import`, fallaban los dos archivos de test que la usan. No hay tests nuevos, porque el resultado no cambia. Para comprobar que los de T1-527 lo cuidan, se sacó `soloElCamino` de cada uso, de a uno: fallan 17 tests en el `instance` y 11 en la auditoría.
- En verde: `pnpm lint`, `pnpm typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest con `--maxWorkers=2` sobre `plataforma/identidad`, `plataforma/nucleo`, `apps/api` y `apps/worker` (63 archivos, 973 tests).
- **Sin hacer:** `pnpm verificar` entero, con cobertura, queda para el CI. La leyeron dos agentes aparte, sin hallazgos; falta la sesión de revisión. No se tocaron pantallas: sin Playwright.

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** media
- **Qué cambió:** la regla que deja solo el camino de una dirección, antes de guardarla en la auditoría o de responder un acceso rechazado (401 y 403), estaba escrita dos veces y ahora está una sola, en el núcleo. Lo que se guarda y lo que se responde es lo mismo que antes. No cambió ningún assert; en un test cambió de dónde se importa la función.
- **Por qué es sensible:** decide qué queda en la auditoría, que no se puede corregir (contrato 24.3.3), y una consulta puede llevar el nombre de una persona (Ley 25.326).
- **Qué mirar:** la regla ahora es de todos: quien la cambie en el núcleo por otro motivo cambia también la auditoría. Lo avisan los tests de identidad, que siguen probando los mismos casos.
- **Si está mal:** se vuelve atrás recuperando la copia en `plataforma/identidad/src/direccion.ts` y su `import`. Lo que se haya guardado mientras tanto en la auditoría no se corrige.
