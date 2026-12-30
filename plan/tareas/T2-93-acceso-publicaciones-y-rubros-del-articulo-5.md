---
id: T2-93
titulo: Acceso: publicaciones oficiales y lista de los rubros que hay que publicar
etapa: 2
modulo: modulos/acceso
estado: lista
depende: [T2-92]
requisitos: [REQ-ACC-018, REQ-ACC-019]
requiere_humano: true
---

## Objetivo

Cada publicación oficial llega a todos los operadores a la vez y sin costo, y el sistema sabe qué rubros faltan publicar.

## Criterio de aceptación

- Cada publicación tiene una sola fecha y hora y queda disponible para todos los operadores registrados en ese instante, con constancia; no exige convenio ni tiene costo (test REQ-ACC-018). La publicación en la web es de WEB.
- Publica `acceso.publicacion.realizada` (`publicacionId`; `tipo`: capacidad o programación; `linea`; período desde y hasta; `publicadaEn`; y `cubre`, una lista de `recurso` y `version`). Las restricciones las publica boletines, con la misma lista.
- **Regla pura de cobertura:** un dato está publicado solo si una publicación nombra ese recurso y esa versión. La publicación guarda la lista en su misma transacción y no se edita. Una versión que se confirma a la vez y no entró en la lista queda sin publicar (test con dos transacciones cruzadas). Un dato sin versión no se puede publicar (tests REQ-ACC-019).
- **Acceso conoce las versiones de tráfico y de boletines por sus eventos** (ADR 0012), sin leer sus tablas ni pedirles nada. Proyecta por nombre, con esquema propio e idempotente por `evento.id`, `trafico.capacidad.calculada` (T2-10), `trafico.capacidad-comprometida.calculada` y `trafico.ventana-de-trabajo.aprobada` (T2-18), y `trafico.programa.emitido` y `trafico.detalle-por-estacion.emitido` (T2-20). Las restricciones llegan ya publicadas, en `boletines.restriccion.publicada` (T2-81): las proyecta T2-96. El contrato mínimo lo fija acá: recurso, versión, línea y período. Se prueba con eventos de esa forma, también repetidos y desordenados.
- **Una publicación solo lista versiones que acceso ya recibió.** La persona ve cuáles son antes de publicar, y no entra ninguna que no haya visto. La que no llegó queda sin publicar hasta la siguiente (tests).
- **Los 14 rubros del art. 5 del anexo de la Res. MEC 1984/2026,** cada uno con su última publicación y su última remisión a la CNRT y a la Secretaría, o «falta». Mientras el módulo que tiene el dato no lo publique, lo carga la concesionaria a mano (tests REQ-ACC-018).
- Publicar exige el rol `concesionario`; un usuario con una designación vigente de vinculado recibe 403 (tests).
- Deja REQ-ACC-018 en `Estado: en-curso`: lo pasa a `hecho` [T2-97](T2-97-acceso-cerrar-la-publicacion-de-todos-los-rubros.md). Deja REQ-ACC-019 en `Estado: en-curso`: lo pasa a `hecho` T2-81.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma. Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea`, con índice; las de registros rechazan el DELETE. Migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance`, y las rutas por id llaman `exigir` antes de leer o escribir. Tests por ruta, atendidos con `crm_app`, vistos en rojo antes, con un usuario de otra empresa que no ve nada y recibe 404. `pnpm verificar` en verde.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 7.2.3.4 y 7.2.4; Res. MEC 1984/2026, anexo, art. 5
- ADR 0012 y [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md)

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC).
- Pedida por la sesión de revisión, 2026-12-30, por delegación, al partir [T2-07](T2-07-acceso-criterios-y-publicacion.md).
- **No se empieza antes de que entre la PR #617** (T1-622), que carga los rubros del art. 5 en REQ-ACC-018. Cuando entre, se agrega T1-622 a `depende`.
- Ajustada el 2026-12-30 por [T2-99](T2-99-plan-ajustar-las-tareas-por-el-adr-0025.md), por el [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md), ya aceptado: una publicación nombra versiones, no un período, y las conoce por eventos. Decidido por la sesión de revisión, sin otro ADR. Si algo no entra en un evento, se le pregunta.
