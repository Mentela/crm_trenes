---
id: T2-97
titulo: Acceso: cada rubro lo publica su módulo y cada remisión queda con su constancia
etapa: 2
modulo: modulos/acceso
estado: lista
depende: [T2-93, T2-18, T2-30, T2-81]
requisitos: [REQ-ACC-018]
requiere_humano: true
---

## Objetivo

Ninguna tarea cerraba REQ-ACC-018. Falta que cada rubro del art. 5 salga del módulo que tiene el dato y que cada remisión a la CNRT y a la Secretaría quede registrada.

## Criterio de aceptación

- Cada rubro toma su última publicación del módulo que tiene el dato (capacidad y ventanas de tráfico, tarifario de peaje, restricciones de boletines), por nombre y con esquema propio. Lo que ningún módulo da sigue con carga manual, y la lista lo dice (tests REQ-ACC-018).
- Cada remisión a la CNRT y a la Secretaría queda con fecha, hora y constancia. La manda una persona (test REQ-ACC-018).
- Si a un módulo le falta publicar un evento, se abre la tarea de ese módulo: acá no se toca.
- Pasa REQ-ACC-018 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma. Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea`, con índice; las de registros rechazan el DELETE. Migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance`, y las rutas por id llaman `exigir` antes de leer o escribir. Tests por ruta, atendidos con `crm_app`, vistos en rojo antes, con un usuario de otra empresa que no ve nada y recibe 404. `pnpm verificar` en verde.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 7.2.4; Res. MEC 1984/2026, anexo, art. 5

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC).
- Pedida por la sesión de revisión, 2026-12-30, por delegación, al partir [T2-07](T2-07-acceso-criterios-y-publicacion.md).
