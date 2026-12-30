---
id: T1-553
titulo: Sucesos: prioridad alta: un documento que nunca se mandó no lo ve un externo
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-494, T1-495]
requisitos: [REQ-SUC-014]
requiere_humano: true
---

## Objetivo

Desde [T1-495](T1-495-sucesos-prioridad-alta-la-cnrt-ve-solo-los-documentos-con-un-envio-registrado.md) la CNRT ve un documento cuando tiene un envío registrado, también si después se anuló. Si el envío se cargó por error, el documento nunca se mandó y la CNRT lo lee igual, aunque después se haya reservado a mano un texto que lleva en claro ([T1-494](T1-494-sucesos-prioridad-alta-reservar-a-mano-una-causa-o-una-medida-al-emitir.md)). **Tiene que estar antes del primer envío real.**

## Criterio de aceptación

- Un externo no ve un documento si todos sus envíos están anulados por `cargado_por_error` o `documento_equivocado`: el mismo 404 y la misma auditoría que un id que no existe.
- Lo sigue viendo si tiene un envío sin anular, o uno anulado por `rebotado` u `otra`.
- Vale en el listado, el detalle, el PDF, la verificación, las tres tablas de envíos de la exportación del módulo, `informes_registrados` y el conteo de la revisión de ubicaciones. La condición sigue en un solo lugar (`documentosEnviados.ts`).
- El concesionario ve todo, como hoy. La exportación final no cambia.
- Tests por ruta, atendidos con `crm_app`, para cada causa y cada lugar. Si un assert de T1-495 exige lo contrario, cambia porque cambió la decisión, y la nota dice qué exigía y qué exige. `SPEC.md` y OpenAPI al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.5.1; Ley 25.326, art. 4; REQ-SUC-014.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC). Dice que cambia lo decidido en T1-495.
- Decidida por la sesión de revisión en la PR #567, 2026-12-28, por delegación. «Interpretación: validar con el asesor».

### Qué se hizo

- **La condición, en `documentosEnviados.ts`:** un documento consta como mandado con al menos un envío que no esté anulado por `cargado_por_error` ni por `documento_equivocado`. Si no, lo ve solo el concesionario. Va en la misma consulta que lee el documento. Sin migración ni cambio en los eventos.
- **Cambia lo decidido en T1-495**, que lo dejaba a la vista con cualquier envío registrado, también anulado.
- **Si después se registra otro envío, se vuelve a ver**, con todos sus envíos, también los anulados.
- `SPEC.md` y OpenAPI, al día. Que esas dos causas quieran decir que nunca se mandó: «Interpretación: validar con el asesor».

### Los lugares

| Lugar | Qué recibe un externo si nunca se mandó |
| --- | --- |
| Listado, con sus páginas | No figura |
| Detalle, PDF y verificación | El mismo 404 y la misma auditoría que un id que no existe |
| Exportación del módulo | Sin sus filas en `documentos_a_la_cnrt`, `informes_registrados` ni en las tres de los envíos |
| Conteo de la revisión de ubicaciones | No lo cuenta |
| El envío pedido por su id: archivo, validación y anulación | Lo mismo que uno que no existe. No estaba en la lista: T1-495 lo dejaba pasar porque, con un envío, el documento siempre se veía |
| `rechazoAnterior`, en otro documento del período | Que hubo un rechazo, cuándo y con qué fundamento; `envioId` y `documentoId`, en null. Tampoco estaba en la lista: nombraba el documento que ahora no ve. El rechazo no se le oculta (contrato 24) |

La exportación final no se tocó.

### Lo que hay que saber

- **Una anulación sin causa**, de antes de T1-474, no oculta: no se sabe cuál fue.
- **Si se anula mientras alguien lee**, esa respuesta puede llevar el documento, que se veía al pedirlo. La siguiente ya no.
- **La CNRT deja de ver también la causa.** Un período puede pasar de cumplido a vencido sin que el sistema le explique por qué, que es lo que T1-474 quería evitar.
- **El aviso a un sistema externo de que se registró el envío ya salió** (T1-551) y nada lo corrige: su documento pasa a responder 404.
- En la exportación del módulo quedan dos ids que no llevan a ninguna fila: `rechazo_anterior_id` de la decisión siguiente y `anulacion_id` de la alerta de remisión. No nombran el documento.

### Asserts existentes

Cambian tres, en `src/http/documentosSinEnvio.test.ts`, porque cambió la decisión:

| Test | Exigía | Exige |
| --- | --- | --- |
| Con un envío registrado lo ve, también anulado | Que se vea con el envío anulado por `documento_equivocado` | Que se vea con `rebotado` y con `otra`; con `cargado_por_error` y `documento_equivocado`, que no |
| Las páginas dan los que ve, sin huecos | Todos los documentos con algún envío | Todos los que tienen uno sin anular, o anulado por `rebotado` u `otra` |
| La exportación del módulo, con el envío anulado | Que lleve el documento con `documento_equivocado` | Que lo lleve con `rebotado`; con las otras dos, que no lleve nada de él |

### El formulario de anulación

Decía «La ve la CNRT.» para cualquier causa, y con esta tarea dejaba de ser cierto en dos. Ahora avisa, antes de anular, con cuáles la CNRT deja de ver el documento, porque anular no se deshace. Lo encontraron las dos revisiones aparte. Con test visto en rojo.

### Sin cubrir

- El listado vacío le dice a la CNRT que no hay ninguno «con un envío registrado». Si lo hubo y se anuló por error, la frase no es exacta. No se cambió: solo se ajustó un tipo de la pantalla.

### Verificación

- Los tests, por ruta y con `crm_app`, se escribieron antes del código: 26 en rojo. Recorren cada causa para la CNRT, un subcontratista y un operador; el conteo, para los dos últimos, porque la CNRT ahí recibe 403.
- Con Node 24, la base y S3 reales (MinIO local) y `--maxWorkers=2`: `modulos/sucesos`, `apps/api` y `apps/worker`, 197 archivos y 3342 tests en verde. `pnpm lint`, tipos, `pnpm limites` y `pnpm trazabilidad`, en verde. Playwright, solo `remision-a-la-cnrt.spec.ts`: 12 en verde. La corrida completa queda para CI.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** si el envío de un parte diario o de un registro semestral se anula porque se cargó por error o porque el documento era otro, y no tiene ningún otro envío, la CNRT, los subcontratistas y los operadores dejan de ver ese documento. El sistema les responde como si no existiera, también en la exportación. Cambia lo decidido en T1-495, que lo dejaba a la vista aunque el envío se hubiera anulado. Si el envío rebotó o se anuló por otra causa, lo siguen viendo. El concesionario ve todo.
- **Por qué es sensible:** decide qué ve la autoridad (contrato 7.6.5.1). Antes podía leer un documento que nunca se le mandó, con un nombre que después se reservó (Ley 25.326, art. 4). Ahora el concesionario puede sacar de su vista un documento que ya había visto.
- **Qué mirar:** el sistema le cree a quien anula. Si el documento sí llegó a la CNRT y se anula como «documento equivocado», ella deja de verlo aunque lo tenga: ¿alcanza con que quede registrado quién lo anuló y por qué, o tiene que aprobarlo otra persona? La CNRT tampoco ve la causa: un período puede pasar de cumplido a vencido sin explicación. ¿Hay que mostrarle que hubo un envío anulado, sin nombrar el documento? La pantalla todavía no avisa este efecto a quien elige la causa.
- **Si está mal:** se revierte el código y la CNRT vuelve a ver esos documentos. No cambia nada de lo guardado. Para que vuelva a ver uno solo, se registra otra vez su envío, que cuenta como cargado a esa hora. Lo que un externo ya leyó no se puede deshacer.
