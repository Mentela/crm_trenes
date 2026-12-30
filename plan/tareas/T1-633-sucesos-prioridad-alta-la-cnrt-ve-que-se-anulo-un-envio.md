---
id: T1-633
titulo: Sucesos: prioridad alta: la CNRT ve que se anuló un envío, sin ver el documento
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-553]
requisitos: [REQ-SUC-014]
requiere_humano: true
---

## Objetivo

Desde [T1-553](T1-553-sucesos-prioridad-alta-un-documento-que-nunca-se-mando-no-lo-ve-un-externo.md) la CNRT deja de ver un documento si todos sus envíos se anularon por `cargado_por_error` o `documento_equivocado`. El sistema le cree a quien anula: un documento que sí llegó puede salir de su vista, y el período pasa de cumplido a vencido sin explicación. **Tiene que estar antes del primer envío real.**

## Criterio de aceptación

- Por línea, tipo y período, un externo ve que se registró un envío, cuándo se registró, cuándo se anuló y la causa de la lista.
- **No ve** el id del documento ni del envío, la huella, el corte, el destinatario, el motivo escrito ni quién anuló. El documento sigue respondiendo 404, con la misma auditoría.
- Lo ve también cuando al período no le queda ningún documento visible, y sale en la exportación del módulo.
- Lo ven los mismos externos que hoy ven los documentos de esa línea, con el mismo alcance. Con test de uno sin alcance.
- El listado vacío ya no dice que no hay ninguno «con un envío registrado» cuando lo hubo y se anuló.
- Tests por ruta, atendidos con `crm_app`, vistos en rojo antes, para cada causa. La pantalla lo muestra, con su e2e. `SPEC.md` y OpenAPI al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.5.1 y 24; Ley 25.326, art. 4; REQ-SUC-014.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC).
- Decidida por la sesión de revisión en la PR #623, 2026-12-30, por delegación. Con el rastro a la vista de la CNRT no hace falta que otra persona apruebe la anulación; sin esta tarea, sí haría falta.

### Qué se hizo

- **Una consulta nueva, `GET /sucesos/envios-a-la-cnrt/anulados`**, por tipo, línea y período: cuándo se registró cada envío, cuándo se anuló y la causa. Solo de los documentos que quien pregunta no ve.
- **La regla de T1-553 no cambia.** Es la misma condición, negada, en `documentosEnviados.ts`. Sin migración.
- **En la exportación del módulo**, `envios_anulados_sin_documento.json`, con los mismos datos y su huella en el manifiesto. Va siempre, en JSON también si las tablas salen en CSV.
- **La alerta del período, en esa exportación**, ya no le da el id de la anulación a quien no ve el documento: `alertas_de_remision.anulacion_id` sale en null, y el manifiesto lista la columna en `columnasTratadas`. La condición es la de la tabla de anulaciones. Al concesionario le sale igual que antes.
- **En la pantalla**, la lista «Envíos anulados», haya o no otro documento a la vista. Sin ninguno dice «a la vista: el envío registrado se anuló», y no que no lo hubo.
- **El formulario de anulación** avisa que la CNRT ve siempre que hubo un envío, cuándo se anuló y la causa.
- `SPEC.md` y OpenAPI, al día.

### Qué ve la CNRT, según la causa

| Los envíos del documento | El documento | La anulación |
| --- | --- | --- |
| Todos anulados por `cargado_por_error` o `documento_equivocado` | 404, como uno que no existe | Aparte, sin nada que lo nombre |
| Alguno anulado por `rebotado`, `otra` o sin causa | A la vista, con todos sus envíos | En el documento, con su causa. Aparte no figura: no parece que el documento desapareció |
| Alguno sin anular | A la vista, con todos sus envíos | En el documento |
| Ninguno | 404 | No hay: responde igual que un período sin documentos, y no dice que se emitió |

### Lo que no se puede deducir

- Los tests buscan, en la respuesta, sus encabezados, los errores 400 y **todos** los archivos de la exportación, con la alerta del día sin parte ya dada, los ids del documento, del envío y de la anulación, la huella, el corte, el destinatario, la constancia, el motivo y quién anuló. No aparece ninguno.
- **Sin páginas:** un cursor llevaría un id. Los topes por período y por documento acotan la lista.
- **Los ids son al azar** (`randomUUID`): ni la hora ni el orden llevan a uno.
- El OpenAPI declara seis campos y un test los fija. No están la hora declarada, el canal ni si se había decidido sobre la hora.

### Lo que hay que saber

- **La empresa no figura en la consulta, la pantalla ni el archivo nuevo**, porque el criterio pide línea, tipo y período. En la exportación sí se puede saber: `alertas_de_remision` la lleva y se une por esos tres datos. Queda así: ya salía ahí y no nombra el documento.
- **La alerta no se ve en otro lado:** no hay ruta ni pantalla que la muestre, y su evento (`sucesos.alerta-de-remision`) no sale a un sistema externo.
- **Queda un id de T1-553, que no se tocó:** `rechazo_anterior_id`, en la decisión sobre otro documento del período que sí se ve. Es el de una decisión que no sale, no el del envío, el documento ni la anulación.
- **Quien recibió el aviso externo del envío** (T1-551) ya tiene los ids del documento y del envío, con la hora del registro: puede reconocer cuál se anuló. No es nuevo: su documento ya respondía 404.
- **La causa la elige quien anula** y el sistema no la comprueba. La pantalla lo dice así: «según la causa que eligió».
- **Entre las dos lecturas de la pantalla** puede cambiar algo, y se corrige en la siguiente:
  - Si un envío se anula, se puede ver dos veces.
  - Si el documento se vuelve a enviar, las dos listas pueden volver vacías. Antes de decir que no hubo ningún envío, la pantalla relee los documentos, una sola vez y sin mostrar nada en el medio. Para quien no es del concesionario es un pedido más en cada período sin envíos.
  - Si lo vuelven a enviar y además lo anulan de nuevo en ese instante, todavía puede no verse. Si hay otro documento a la vista, el reenviado puede faltar en la lista, pero la pantalla no dice que no hubo envíos.
- El e2e de T1-451 «la CNRT ve el documento, el envío y la causa de la anulación» usa una API de prueba que muestra un documento con su único envío anulado por `documento_equivocado`. Desde T1-553 la API de verdad no lo muestra. No se tocó: la regla se prueba contra la base.

### Asserts existentes

Cambia uno, porque hay una ruta más: en `src/http/plugin.test.ts`, el inventario de rutas exigía la lista sin `GET /sucesos/envios-a-la-cnrt/anulados` y ahora la exige con ella, con el permiso de leer. En `RemisionALaCnrt.test.tsx`, la API de prueba suma la respuesta de esa ruta, sin cambiar ningún assert.

### Verificación

- Los tests de la API, por ruta y con `crm_app`, se escribieron antes del código: 36 en rojo. Los de la pantalla también: 7 en rojo. El e2e se escribió junto con la pantalla.
- Los de la segunda lectura, también antes: 18 en rojo en la exportación, porque el id de la anulación estaba en `alertas_de_remision`, y 3 en la pantalla.
- Con Node 24, la base y S3 reales (MinIO local) y `--maxWorkers=2`: `modulos/sucesos`, `apps/api` y `apps/worker`, 200 archivos y 3498 tests en verde, con `desarrollo` unido (be5f37b9). Lint, límites, trazabilidad y los tipos de `@crm/sucesos`, `@crm/web`, `@crm/api` y `@crm/worker`, en verde. Playwright, solo `remision-a-la-cnrt.spec.ts`: 14 en verde. La corrida completa queda para CI.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** cuando el envío de un parte diario o de un registro semestral se anula porque se cargó por error o porque el documento era otro, la CNRT deja de ver ese documento. Ahora ve que en ese período hubo un envío, cuándo se registró, cuándo se anuló y la causa, en la pantalla y en la exportación. No ve qué documento era, a quién se mandó, el motivo escrito ni quién lo anuló, y la alerta del período que sale en su exportación ya no lleva el número interno de esa anulación. De qué empresa era se puede saber por esa alerta, como antes. Lo mismo ven los subcontratistas y los operadores que ya veían los documentos de esa línea. Si el envío rebotó o se anuló por otra causa, el documento sigue a la vista, con la anulación.
- **Por qué es sensible:** decide qué sabe la autoridad cuando un período pasa de cumplido a vencido (contrato 7.6.5.1 y 24). Con esto a la vista se resolvió que anular no necesita la aprobación de otra persona.
- **Qué mirar:** el sistema le sigue creyendo a quien anula. Si el documento sí le llegó, la CNRT ve que se anuló y puede reclamar, pero no puede señalar cuál era desde el sistema: ¿alcanza con la hora del registro y la causa? ¿Está bien que lo vean también los subcontratistas y los operadores con todas las empresas en su alcance?
- **Si está mal:** se revierte el código y la CNRT deja de ver que se anuló. No cambia nada de lo guardado. La alerta de su exportación vuelve a llevar el número interno de la anulación. Lo que un externo ya leyó no se puede deshacer.
