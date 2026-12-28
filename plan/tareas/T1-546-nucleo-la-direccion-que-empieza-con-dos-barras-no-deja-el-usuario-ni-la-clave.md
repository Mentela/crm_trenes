---
id: T1-546
titulo: Núcleo: la dirección que empieza con dos barras no deja el usuario ni la clave
etapa: 1
modulo: plataforma/nucleo
estado: lista
depende: [T1-538, T1-539]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

`soloElCamino` ([T1-537](T1-537-nucleo-el-codigo-de-un-error-y-el-camino-de-una-direccion-sin-datos.md)) saca el servidor, el usuario y la clave solo si la dirección trae esquema (`http://…`). Con `//usuario:clave@servidor/camino`, la clave queda en el log de la API y en el `instance` del 404. Se comprobó por la red en [T1-538](T1-538-api-el-log-no-lleva-el-servidor-de-la-direccion-y-una-plantilla-que-no-se-lee-frena-la-escritura.md); en la auditoría no quedó, porque esa dirección no coincide con ninguna ruta. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- Si la dirección empieza con `//` y lo que sigue, hasta la primera `/`, `?` o `#`, tiene una `@`, `soloElCamino` saca el servidor entero y deja solo el camino. Vale con usuario y clave y con usuario solo.
- `//crm.ejemplo/exportacion`, sin `@`, queda igual que hoy. Una `@` que está en el camino o en la consulta tampoco cambia el resultado del camino. Los tests de `direccion.test.ts` del núcleo y de identidad pasan sin tocarlos.
- Test en el núcleo con esos casos, y también una clave con `@`, una dirección sin camino y una larga, que no tarde más que en proporción a su largo.
- El test por la red de T1-538 (`apps/api/src/direccionDeUnPedido.test.ts`) pasa sin tocarlo. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 4; contrato 24.3.3; REQ-PLA-003.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- El cambio alcanza de una vez a la API y a identidad, que usan la misma función.
- Pedida por la sesión de revisión en la PR #561, 2026-12-28.
