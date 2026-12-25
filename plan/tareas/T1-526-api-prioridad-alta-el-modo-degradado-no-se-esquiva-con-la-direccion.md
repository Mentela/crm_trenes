---
id: T1-526
titulo: API: prioridad alta: el modo degradado no se esquiva con la dirección
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-523]
requisitos: [REQ-STC-002, REQ-TRA-002]
requiere_humano: true
---

## Objetivo

En modo degradado (ADR 0019), la operación de STC y tráfico de la línea responde 503. Se puede esquivar escribiendo la dirección en forma absoluta: `PATCH http://x/trafico/decisiones-de-sistema/<id>` responde 200 y cambia la fila. Lo reprodujeron dos revisores de la PR #538; ya pasaba antes de esa PR. **Es condición de la primera toma de posesión** (contrato 7.7.2): hace falta un usuario con permiso, pero el corte no puede depender de cómo se escribe la dirección.

La causa: para una escritura por id, `recursoDe` (`apps/api/src/modoDegradado.ts`) corta la dirección recibida para leer antes el recurso. Con la forma absoluta arma otra, esa lectura no responde 200, y lo que no responde 200 se deja pasar.

## Criterio de aceptación

- El recurso se arma con la plantilla de la ruta y sus parámetros ya leídos (`request.params`), no con el texto de la dirección. Los parámetros se vuelven a codificar.
- Si la lectura previa responde 5xx, la escritura no pasa: 503. Si responde 404 o 403, contesta la ruta, como hoy: quien no tiene la línea en su alcance no se entera de la configuración del STC.
- Tests por la red y no solo con `app.inject`, vistos en rojo donde corresponda, con la dirección normal, la absoluta y una con `#`: con la línea degradada, 503 y nada escrito en las tablas, la auditoría ni el outbox; con otra línea, responde normal.
- Un test recorre todas las rutas de operación de STC y tráfico con parámetros, para que una nueva quede cubierta sola.
- La nota dice si alguna otra parte de `apps/api` decide con el texto de la dirección. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.7.2; [ADR 0019](../../docs/adr/0019-modo-degradado-del-stc-en-el-arranque.md); RFC 9112, 3.2.2 (un servidor tiene que aceptar la forma absoluta).

## Notas

- Lleva la sección «Para la revisión final» con prioridad alta, tema 5 (STC y sistema de tráfico).
- Pedida por la sesión de revisión en la PR #538, 2026-12-25.
