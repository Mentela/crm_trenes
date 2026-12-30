---
id: T1-571
titulo: API: leer y cerrar los avisos de operación
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-570]
requisitos: []
requiere_humano: true
---

## Objetivo

Que la pantalla pueda pedir los avisos de [T1-570](T1-570-operacion-avisos-para-quien-opera-el-sistema.md) y cerrar a mano el de una máquina dada de baja.

## Criterio de aceptación

- Una ruta que lista los abiertos y los resueltos de los últimos 30 días, y otra que cierra uno a mano con su motivo. Las dos exigen el rol `administracion` y quedan auditadas, sin la máquina ni la ruta del disco.
- Cualquier otro rol recibe 403, también el concesionario sin ese rol, un subcontratista, un operador y la CNRT.
- Cerrar uno que ya está resuelto responde 409 y no cambia quién lo cerró.
- Tests por ruta, atendidos con `crm_app`. OpenAPI al día. `pnpm verificar` en verde.

## Fuentes

- [ADR 0024](../../docs/adr/0024-avisos-de-operacion-a-una-persona.md); Ley 25.326, art. 9.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 8 (Identidad y permisos de la base).
- Recomendada por la sesión de revisión en la PR #580, 2026-12-28, y decidida por Lorenzo al integrar la de T1-577.
- **Hecha.** `GET /operacion/avisos` lista y `POST /operacion/avisos/:id/cierre` cierra a mano, en [avisosDeOperacion.ts](../../apps/api/src/avisosDeOperacion.ts). Se montan en `registro.ts`, como un módulo. `plataforma/operacion` no cambió.
- **El motivo es de la lista cerrada, no un texto libre.** El encargo pedía un texto libre con tope. El ADR 0024 (punto 6) dice «sin texto libre», y ni el paquete ni la base aceptan otro. Esa parte quedó sin hacer: cambiarlo es enmendar el ADR. La ayuda del campo dice que no se escriban datos de personas y quién lo lee.
- **Solo con toda la concesión en su alcance.** Un aviso no es de una línea: con el rol, pero con el alcance limitado a una línea o a un ramal, las dos rutas dan 404, como la exportación completa. Lo encontró la revisión independiente de la PR #660 y se corrigió en la misma PR, con test visto en rojo.
- **El paginado se corta en la API.** `listarAvisos` no recibe cursor ni tope: trae todos los abiertos y los resueltos de 30 días, y la ruta responde de a 50, 200 como mucho. Pasarlo a la consulta es otra tarea de `plataforma/operacion`, si alguna vez hay miles.
- **Para T1-572:** el listado trae `consultadoEn`, la hora de la API, para saber si la última revisión pasó hace más de una hora sin usar el reloj del navegador. `cerradoPor` es `sistema:operacion` si se cerró solo y `usuario:<id>` si lo cerró una persona: el sistema no guarda su nombre. `disco` distingue dos máquinas con el mismo nombre. El cierre responde 204 sin cuerpo. Un aviso que se resuelve entre una página y otra puede venir dos veces: vale la última.
- **Un cierre deja dos registros en la auditoría:** el uso de la ruta, como en toda ruta reservada, y el cierre con su tipo y su motivo. Un intento rechazado con 404, 409 o 422 deja solo el primero.
- **Test existente que cambia:** «registro.ts monta los nueve módulos de la etapa 1, cada uno con su prefijo», en `composicion.test.ts`. Exigía exactamente nueve entradas; ahora exige esas nueve y `operacion`, en ese orden, y el título lo dice. Los demás tests del archivo usan la misma lista y ahora también cubren estas rutas.
- **Prioridad alta y no media:** `pr.mjs` la exige porque la PR toca `composicion.test.ts`, que cuenta como arranque de la API. El código del arranque no cambió.

## Para la revisión final

- **Tema:** 8. Identidad y permisos de la base
- **Prioridad:** alta
- **Qué cambió:** quien tiene el rol `administracion` y ve toda la concesión puede pedir los avisos de operación, con la máquina y la carpeta, y cerrar a mano el de una máquina dada de baja. Todavía no hay pantalla: es de T1-572.
- **Por qué es sensible:** el aviso dice dónde puede haber una carpeta con datos personales en claro de toda la concesión (Ley 25.326, art. 9).
- **Qué mirar:** ¿la persona que va a operar el sistema puede tener el rol `administracion`, que también pide y aprueba exportaciones completas?
- **Si está mal:** se suma un rol propio en la identidad y se cambia en las dos rutas. Un cierre a mano equivocado no se deshace; si el problema sigue y el worker lo vuelve a ver, abre otro aviso.
