---
id: T1-105
titulo: Sucesos: pantalla del aviso nuevo accesible (foco no tapado, foco que no se pierde, errores ligados) y reintento seguro
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-26]
requisitos: []
requiere_humano: false
---

## Objetivo

Corregir lo que la revisión de la PR #120 (T1-26) encontró y que se integró sin corregir. La pantalla del aviso nuevo tiene que cumplir WCAG 2.2 AA, como pide el estándar de UI del repo.

## Criterio de aceptación

- **(alto, confirmado)** Debajo de 960 px, la barra de acciones `position: sticky` de `.sucesos-aviso__acciones` (`src/web/sucesos.css`) no tapa el campo que tiene el foco (WCAG 2.4.11). Por ejemplo, con `scroll-padding-bottom` igual al alto de la barra, o sin sticky en pantallas angostas. Test e2e o de componente que enfoca el último campo en 390 px y comprueba que queda visible.
- Cuando el alta falla con 401, 403, 5xx o sin red, el mensaje se anuncia (`role="alert"` o región `aria-live`) y el foco va al mensaje.
- Después de «Cargar otro aviso» y de un «Reintentar» que pasa a informado, el foco queda en un elemento que existe (el título o el primer campo), no en el `body` (WCAG 2.4.3).
- En las preguntas de sí o no (datos 6 y 10), el error está ligado al grupo (`aria-describedby` en el `fieldset` o en los radios), y el foco de la validación lo anuncia.
- Los dos botones «Ahora» tienen nombres accesibles distintos.
- «Reintentar» no reenvía la misma versión del alta después de un 409 o un 422: muestra el conflicto o el error de validación. Con 5xx o sin red, la pantalla no dice «No se registró» como un hecho: dice que no se pudo confirmar y ofrece verificar antes de reenviar.
- Los controles nuevos reusan el pie de error de `Campo` de `@crm/ui` (con su ícono) en vez de repetirlo.
- `pnpm verificar` y el e2e de la pantalla en verde.

## Fuentes

- Revisión de la PR #120 (revisor-ui y revisor-codigo), hallazgo alto validado en `sucesos.css:44-56`.
- Skill `delta4c-dev:ui` (WCAG 2.2 AA).

## Notas

- Creada por T1-104 (2026-11-30). La PR #120 se integró a mano antes de que corriera su corrección.
