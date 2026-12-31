---
id: T1-669
titulo: Acceso: un intento rechazado de publicar criterios deja rastro en el log
etapa: 1
modulo: modulos/acceso
estado: hecha
depende: [T1-640]
requisitos: []
requiere_humano: true
---

## Objetivo

Un intento rechazado de publicar criterios de acceso se audita. Si la auditoría está ocupada, contesta 503 y no queda en ningún lado quién lo intentó.

## Criterio de aceptación

- En ese caso el log dice quién lo intentó (el id) y sobre qué versión, sin nombres ni textos (test con la cabeza tomada de verdad).
- Se revisan las demás consultas y pedidos rechazados del módulo que se auditan, y se les da el mismo tratamiento. La nota dice cuáles.
- El pedido sigue contestando 503 con su espera. Nada queda publicado.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003; Ley 25.326, art. 9
- `modulos/acceso/src/aplicacion/criterios.ts`

## Notas

- **Sensible, prioridad media, antes de cargar datos reales.** Al cerrarla lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Pedida por la sesión de revisión al leer la PR #641, 2026-12-31.

### Lo hecho (2026-12-31)

- `auditarConRastro`, en `modulos/acceso/src/aplicacion/criterios.ts`: si la auditoría falla, escribe una línea de error en el log del pedido y deja salir el mismo error. La línea lleva `usuario` (el id), `versiones` (los ids) y un mensaje fijo que dice qué se intentó. No lleva nombres, textos ni el motivo de la falla: ese lo escribe el manejador común de la API, en el mismo pedido.
- Es el patrón de `auditarLoVisto`, de bienes (`lecturaDeLosPdf.ts`): el caso de uso recibe el log del pedido y anota ahí lo que no pudo auditar. Acá el log es obligatorio, para que una ruta no se lo olvide.
- Vale para cualquier falla de la auditoría, no solo para la ocupada: con otro error el rastro también se perdía.
- No hizo falta tocar `plataforma/` ni `apps/api`. `SPEC.md` del módulo decía que el módulo no escribe en el log: quedó corregido.

### Qué se revisó

En el módulo solo los criterios auditan algo que no es una escritura. Son cinco casos, y todos tienen el mismo tratamiento:

| Pedido | Contesta con la auditoría libre | Qué queda en el log si no se pudo auditar |
| --- | --- | --- |
| Publicar un borrador sin poder hacerlo | 403 o 404 | Quién y qué versión |
| Leer por id un borrador ajeno | 404 | Quién y qué versión |
| Pedir los borradores del listado sin poder leerlos | 200, lista vacía | Quién; no hay versión, porque no se le muestra ninguna |
| Leer por id un borrador propio | 200 | Quién y qué versión; no se mostró |
| Listar los borradores propios | 200 | Quién y qué versiones; no se mostraron |

**Sin cambios:**

- **Las escrituras** (altas, cambios de marca, solicitudes, convenios, adendas, versiones, y crear o publicar criterios pudiendo hacerlo) se auditan en su misma transacción. Con la auditoría ocupada no se guarda nada, así que no falta ningún registro.
- **Los demás rechazos** (el 403 al crear criterios, los 404 de un id que no existe, los 409 y los 422, y los de operadores, solicitudes, convenios y versiones) no se auditaban y siguen sin auditarse.

### Lo que queda afuera

- **Las consultas de la CNRT** las audita `apps/api` (`auditarConsultasEn`) antes de llegar al módulo, en todos los módulos. Si la auditoría está ocupada contesta 503 y el log no dice quién preguntó (leído en el código, sin probar). Es de `apps/api`: **falta la tarea.**

### Verificación

- `modulos/acceso/src/http/auditoriaOcupada.test.ts` (7), por las rutas y con `crm_app`. Seis toman la cabeza de la auditoría de verdad, desde otra conexión, durante todo el pedido. Comprueban el 503 con `Retry-After: 2`, que no se guarda ningún registro, evento, publicación ni constancia, y el contenido exacto de la línea del log. Repetido con la auditoría libre, el pedido queda auditado y no escribe en el log. El séptimo hace fallar la auditoría por otra causa.
- Los siete se vieron en rojo antes, por la línea del log que faltaba. **Ningún assert existente cambió.** El entorno de los tests del módulo ahora guarda el log y pone `Retry-After`, como `apps/api`.
- Node 24, dos procesos: `modulos/acceso` entero (301 tests) y los archivos de `apps/api` y `apps/worker` que usan acceso (169 tests), en verde. También lint, límites, trazabilidad y los tipos de acceso, `apps/api` y `apps/worker`. La corrida completa de `pnpm verificar` queda para el CI.

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** media
- **Qué cambió:** Cuando alguien intenta publicar o leer un borrador de los criterios de asignación, queda anotado en la auditoría. Si la auditoría está ocupada, el pedido se rechaza y antes no quedaba en ningún lado quién lo había hecho. Ahora queda en el log del sistema: el id de la persona y el de la versión.
- **Por qué es sensible:** Los borradores son reservados hasta que se publican para todos a la vez (contrato 7.2.10.1 y 7.2.10.2), y un intento de verlos o publicarlos tiene que dejar rastro (REQ-PLA-003). El log no puede llevar datos de personas de más (Ley 25.326, art. 9).
- **Qué mirar:** El log no es la auditoría: no está encadenado, puede borrarse y no sale en la exportación final. ¿Alcanza como rastro para estos casos, que solo se dan si la auditoría está ocupada más de 2 segundos o falla? Las consultas de la CNRT tienen el mismo problema en otra parte del sistema y falta cargar esa tarea.
- **Si está mal:** Se quita `auditarConRastro` de `modulos/acceso/src/aplicacion/criterios.ts` y todo vuelve a contestar igual, sin la línea en el log. Ningún dato guardado depende de esto.
