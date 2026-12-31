---
id: T1-687
titulo: API: una consulta de la CNRT con la auditoría ocupada deja rastro en el log
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-669]
requisitos: []
requiere_humano: true
---

## Objetivo

Las consultas de la CNRT y las de una ruta reservada se auditan antes de llegar al módulo. Si la auditoría está ocupada, contestan 503 y el log no dice quién preguntó.

## Criterio de aceptación

- En ese caso el log dice el id de la persona, el motivo y la ruta, sin la consulta de la URL ni nombres (test por ruta, con la cabeza tomada de verdad).
- El pedido sigue contestando 503 con su espera, sin mostrar nada.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003; Ley 25.326, art. 9
- `apps/api/src/auditoria.ts` (`auditarConsultasEn`) y, como ejemplo, `modulos/acceso/src/aplicacion/criterios.ts` (`auditarConRastro`)

## Notas

- **Sensible, prioridad media, antes de cargar datos reales.** Al cerrarla lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Propuesta al hacer [T1-669](T1-669-acceso-un-intento-rechazado-de-publicar-criterios-deja-rastro-en-el-log.md) (PR #675), 2026-12-31. Sale de leer el código: primero se reproduce.

### Lo hecho (2026-12-31)

- **Se reprodujo antes de tocar nada.** Con la cabeza de la auditoría tomada desde otra conexión, los ocho pedidos de la tabla contestaron 503 y el id de la persona no estaba en ninguna línea del log. Solo quedaban la ruta y «solicitud rechazada», con el código `auditoria-ocupada`.
- `auditarConsultasEn`, en `apps/api/src/auditoria.ts`: si la auditoría falla, escribe una línea de error en el log de la API y deja salir el mismo error. La línea lleva `usuario` (el id), `motivo`, `ruta` (la declarada, con `:id`), el `traceId` del pedido y un mensaje fijo. No lleva la dirección, la consulta, nombres, correo, alcance ni el error.
- El plugin de identidad no le pasa el log del pedido a la auditoría. Por eso se usa el log de la API con el `traceId` puesto a mano, sin tocar `plataforma/identidad`. El método está en la línea «incoming request», con el mismo `traceId`.
- `auditarConRastro` (T1-669) no se exporta de `modulos/acceso` ni existe en una plataforma. Acá queda el mismo patrón, en unas pocas líneas.
- **Un error que no es «auditoría ocupada»** (un permiso que falta, la base caída) también perdía el rastro. Ahora también lo deja. Sigue contestando lo mismo que antes: 500 `error-interno`, sin `Retry-After`.
- La prioridad pasa de media a alta: `herramientas/pr.mjs` la exige en toda PR que toca `apps/api/src/app.ts`, donde se arma el modo degradado. Acá cambia una sola línea, que le da el log a la auditoría.

### Qué rutas pasan por ahí

Contadas al armar la API con los módulos del arranque. Cada fila tiene su test. Las lecturas por HEAD son las que Fastify agrega a los GET.

| Clase | Motivo en el log | Rutas |
| --- | --- | --- |
| Consulta de la CNRT | `consulta-cnrt` | Toda ruta de lectura no reservada, de todos los módulos: 189 GET y 185 HEAD |
| Lectura de la CNRT por POST | `consulta-cnrt` | 4: verificar y exportar el expediente de un suceso, verificar un inventario inicial y verificar un reclamo de bienes |
| Lectura de administración | `administracion` | 4 GET y sus HEAD: los pedidos de exportación (lista, uno y su descarga) y los avisos de operación |
| Escritura de administración | `administracion` | 4 POST: pedir, aprobar y rechazar una exportación, y cerrar un aviso de operación |
| Lectura de datos reservados | `datos_reservados` | 3 POST: los datos reservados de un suceso, la identidad de un ocupante y el documento del informe conjunto |
| Escritura con datos reservados | `datos_reservados` | 1 POST: cerrar el informe conjunto |

Un test compara los casos con las rutas montadas: si aparece una clase nueva sin su caso, falla.

### Lo que queda igual

- Los 401 y 403 que da el plugin de identidad no se auditaban y siguen sin auditarse.
- La línea «incoming request» de cada pedido ya llevaba el camino de la dirección, con el id que vino en él y sin la consulta (T1-538). No cambia.
- Si la auditoría de la API sale bien y falla después la del módulo, el uso ya quedó en la cadena con quién y qué ruta.

### Verificación

- `apps/api/src/consultasConAuditoriaOcupada.test.ts` (11), por las rutas, con los módulos del arranque y con `crm_app`. Ocho toman la cabeza de verdad durante todo el pedido y comprueban el 503 con `Retry-After: 2` y su cuerpo exacto, que no se guarda ningún registro ni evento, y la línea exacta del log, una sola vez. También que ni el log ni la respuesta repiten el nombre del token, los datos personales puestos en la consulta o el texto del cuerpo. Repetido con la auditoría libre, el pedido queda en la cadena y el log no agrega nada.
- Nueve se vieron en rojo antes, por la línea que faltaba. Los otros dos son la lista de clases y una lectura que no se audita. **Ningún assert existente cambió.**
- Node 24, dos procesos: `apps/api` entero (532 tests; los cinco archivos que usan el almacén, contra un MinIO local) en verde. También lint, límites, trazabilidad y los tipos de `apps/api`. `apps/worker` no usa este código. La corrida completa de `pnpm verificar` queda para el CI.

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** alta
- **Qué cambió:** Cada consulta de la CNRT y cada uso de una ruta reservada (exportaciones, avisos de operación, datos personales) se anota en la auditoría antes de contestar. Si la auditoría está ocupada, el pedido se rechaza y antes no quedaba en ningún lado quién lo había hecho. Ahora queda en el log del sistema: el id de la persona, el motivo y la ruta.
- **Por qué es sensible:** El pliego pide que las consultas de la CNRT queden auditadas (técnico 10.2), y el registro de quién accede es parte del control (REQ-PLA-003). El log no puede llevar datos de personas de más (Ley 25.326, art. 9).
- **Qué mirar:** El log no es la auditoría: no está encadenado, puede borrarse y no sale en la exportación final. ¿Alcanza como rastro para pedidos que no se atendieron, y que solo se dan si la auditoría está ocupada más de 2 segundos o falla?
- **Si está mal:** Se quita el `try` de `auditarConsultasEn`, en `apps/api/src/auditoria.ts`, y todo vuelve a contestar igual, sin la línea en el log. Ningún dato guardado depende de esto.
