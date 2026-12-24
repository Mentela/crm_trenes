---
id: T1-359
titulo: Sucesos: el expediente para la autoridad reserva, salvo con incluirReservados, los textos libres y los datos personales que todavía salen completos
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-189]
requisitos: [REQ-SUC-016, REQ-SUC-017]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #389 (T1-189), 2026-12-18. T1-189 reserva en la exportación general los textos libres que faltaban y deja el resto para después. Sin `incluirReservados`, el expediente para una autoridad (`POST /sucesos/:id/exportacion`) todavía saca completos textos libres y datos personales que la exportación general ya reserva o debería reservar. Los campos, a verificar con los nombres exactos de tablas y columnas en el código al tomarla:

- `sucesos.magnitud` → ruta `detalle`, y `sucesos.no_aplica` → ruta `[].fundamento` (jsonb: se reservan por ruta, el resto del objeto sale);
- `medidas_del_suceso.descripcion` y `medidas_del_suceso.evaluacion_de_eficacia`;
- los fundamentos de las normalizaciones (la columna es `fundamento_sin_precaucion`);
- `informes_de_investigacion`: `causas` (jsonb, array de textos: ruta `causas[]`, cada elemento), `conclusiones`, `fundamento_sin_medidas` y `huella`;
- `demandas_del_suceso.copia_nombre`, `demandas_del_suceso.aviso_destinatario` y `demandas_del_suceso.constancia_referencia`;
- `comunicaciones_del_suceso.destinatario` y `constancia`;
- `versiones_de_documento.motivo`.

Son textos libres que pueden llevar nombres, documentos o datos de salud de las personas del suceso, y datos de contacto de los destinatarios (Ley 25.326, art. 2, 4 y 10: datos personales y sensibles, con el deber de confidencialidad). Los registros del suceso se conservan y se exportan con huellas verificables (técnico 8.4.1.1; contrato 7.6.5.2 y 24.3.3; REQ-SUC-016), y el expediente para una autoridad incluye los datos personales reservados solo si se registra la autoridad y el motivo del pedido, y queda auditado (técnico 8.4.2; contrato 7.6.4.2; REQ-SUC-017).

**Regla** (la que ya vale para el historial, decisión de la PR #205 en [`plan/decisiones.md`](../decisiones.md), «Aceptadas por delegación», 2026-12-01; precisa la fila del 2026-12-01 «Textos libres con datos personales», sin reemplazarla): los campos de la lista se reservan **salvo** con `incluirReservados`, que exige el rol `datos_reservados`, la autoridad y el motivo, y queda auditado. Con `incluirReservados` el expediente sale completo, «sin omisiones» (REQ-SUC-017). Sin `incluirReservados`, «[reservado]».

## Criterio de aceptación

- **Sin `incluirReservados`** (con el rol o sin él), el expediente para la autoridad saca como «[reservado]» cada uno de los campos de la lista; los jsonb, por ruta (`magnitud.detalle`, `no_aplica[].fundamento`, `causas[]`), sin cambiar la forma del objeto. **Con `incluirReservados: true`,** que ya exige el rol `datos_reservados` (403 sin él), la autoridad y el motivo (422 sin paquete si faltan, `validarPedido`), salen completos y la exportación queda auditada (técnico 8.4.2; contrato 7.6.4.2; REQ-SUC-017: «sin omisiones»).
- **Huellas:** sin `incluirReservados`, tampoco sale la huella individual de un campo reservado (decisión del 2026-12-01, [`plan/decisiones.md`](../decisiones.md), «Aceptadas por delegación»: huellas de textos reservados); la integridad se verifica con la huella de la tabla ya redactada en el manifiesto, como en la exportación general.
- **Un solo criterio:** la lista de campos reservados es la misma para la exportación general y para el expediente (una constante del dominio, citada con su artículo de la Ley 25.326), así un campo nuevo no queda reservado en una y abierto en la otra. Si alguno de estos campos todavía sale completo en la exportación general, se reserva también ahí.
- **Tests `REQ-SUC-017`** sin `incluirReservados` (con el rol y sin él) y con `incluirReservados: true` (completo y auditado), uno por cada campo de la lista (o uno que los recorra todos con un valor conocido y compruebe que no aparece en ningún archivo del paquete sin `incluirReservados`).
- Ningún test existente se afloja. `modulos/sucesos/SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Revisión de la PR #389 (T1-189), 2026-12-18.
- Ley 25.326, art. 2, 4 y 10; técnico 8.4.1.1 y 8.4.2; contrato 7.6.4.2, 7.6.5.2 y 24.3.3; [plan/requisitos/SUC.md](../requisitos/SUC.md) (REQ-SUC-016 y REQ-SUC-017).

## Notas

- Creada el 2026-12-18 por [T1-355](T1-355-plan-seguimientos-de-las-pr-375-a-389.md). Humana: datos personales (Ley 25.326), como T1-189.
- Depende de T1-189 (PR #389, abierta), que trae los límites del expediente y la reserva de la exportación general. Las Notas de T1-189 no se editan desde este plan (su PR está abierta): esta tarea es la que cubre lo que T1-189 deja para después.
- **Requisitos:** REQ-SUC-017 es el que gobierna qué datos reservados salen en el expediente para una autoridad (autoridad y motivo registrados, auditado); REQ-SUC-016 (conservación con huellas verificables) se mantiene como en T1-189, que lleva los dos. REQ-SUC-024 (campos reservados de testigos y víctimas, consulta auditada) se evaluó y no se suma: lo cierra otra tarea y esta no cambia quién ve esos campos en la pantalla, solo lo que sale en el paquete.
- **Revisión de la #390 (2026-12-18), resuelta por delegación:** la regla es la de la decisión de la PR #205 (reservado salvo `incluirReservados`, que exige rol, autoridad y motivo, y queda auditado), así que no contradice la fila del 2026-12-01: la precisa (anotado en `plan/decisiones.md`). Se sacó el caso «con el rol, sin autoridad o motivo», que no se puede dar (`validarPedido` responde 422), y se completó la lista de campos.
- **Implementada (2026-12-24), solo en `modulos/sucesos`.** Plan seguido, con TDD: tests con un valor conocido en cada campo (en rojo), la lista única con rutas de jsonb, el expediente sin `incluirReservados` pasando por la misma reserva que la general, la clasificación de columnas y la documentación.
  1. Los nombres de la lista se verificaron contra la base migrada: existen todos (`informes_de_investigacion`, `demandas_del_suceso`, `normalizaciones_del_suceso.fundamento_sin_precaucion` y los demás). Todos quedan reservados en las dos exportaciones, igual que los que T1-189 ya reservaba solo en la general.
  2. `COLUMNAS_RESERVADAS` (`src/dominio/exportacion.ts`) es la única lista. Un jsonb cuyo valor no tiene la forma de la ruta se reserva entero.
  3. Con el rol `datos_reservados` pero sin `incluirReservados`, el expediente también sale reservado, como pide el criterio.
- **Campo agregado que no estaba en la lista:** `medidas_del_suceso.responsable`. Es texto libre, y el módulo ya no lo publica en los eventos si no es un cargo del catálogo porque puede ser el nombre de una persona (T1-129). Se reserva entero, también cuando es un cargo.
- **Otro campo agregado, por los revisores de la PR #464:** `medidas_del_suceso.autoridad`, la autoridad que ordenó la medida. Se escribe a mano, hasta 200 caracteres, y puede nombrar a un juez o a un fiscal.
- **Agregados por la sesión de revisión de la PR #464:** `evidencias_del_suceso.autor` (lo escribe quien carga, y el formato acepta `testigo:Ramon_Ortiz`; `cargada_por`, que pone el servidor, sigue saliendo) y `demandas_del_suceso.referencia` (una carátula nombra al actor, y la ruta no lo valida).
- **Dudosas, sin cambiar** (salen completas; la sesión de revisión las decidió el 2026-12-24):
  - En el expediente, siguen saliendo: quién hizo cada cosa (`registrado_por`, `firmado_por` y las demás de `QUIEN_LO_HIZO`: ids que pone el servidor y prueban la autoría); y los textos cortos `sucesos.tren`, `locomotora`, `origen`, `destino`, `clima` y `magnitud.vagones[].estado`, y `costos_del_dano.rubro`, que se clasificaron como datos operativos.
  - En el expediente, fuera de las tablas: el contenido de los documentos no reservados (`contenidos_de_documentos.json`), y los archivos de las evidencias. Salen sin `incluirReservados` desde T1-75, y los tests existentes lo exigen. Los archivos son la prueba y siguen saliendo. El contenido hay que reservarlo: la constancia de escribano lleva su nombre, el formulario /02 pide conductores, jefe de tren, guardas e inspectores, y el /05, conductor y ayudante con legajo (PETG, 06-221 y 06-224). Lo hace T1-455, antes del primer expediente real que se entregue a una autoridad.
  - Solo en la exportación general (plan de respuesta): las de `COLUMNAS_POR_DECIDIR`, que revisa T1-456, entre ellas `capacitaciones_del_pre.instructor`, `contactos_de_emergencia.telefono` y `simulacros_del_pre.participantes`.
- **Excepción que sigue vigente:** con `incluirReservados`, el fundamento de la validación de un envío, quién la decidió y su cargo salen como «[reservado]» si quien exporta no los puede ver (T1-358, decisión del 2026-12-22). No se tocó.
- **Cruce con T1-72 (PR #454, abierta):** agrega columnas de texto a la exportación general. Cuando las dos estén juntas, el test de clasificación va a fallar hasta clasificar las que no llevan el comentario `reservado`: en `documentos_a_la_cnrt`, `tipo`, `periodo`, `plantilla`, `huella`, `sucesos` y `textos_reservados`; en `envios_a_la_cnrt`, `huella`, `canal`, `archivo_clave`, `archivo_version`, `archivo_huella` y `archivo_tipo`; en `validaciones_de_envio_a_la_cnrt`, `decision` y `envio_id`. La que se integre segunda las suma a `COLUMNAS_PUBLICAS` y a `UBICACION_E_IDS` de `src/dominio/columnasDeLaExportacion.ts`. Además, git puede marcar conflicto en el final de `docs/arquitectura.md`: van las dos entradas.
- **Asserts existentes que cambiaron:**
  - `src/dominio/exportacion.test.ts`: las listas exactas de `TEXTOS_LIBRES`, de `HUELLAS_DE_TEXTOS_RESERVADOS` y de lo reservado en `comunicaciones_del_suceso` exigían los campos de T1-189; ahora exigen esos y los nuevos.
  - `src/http/exportacion.test.ts`, expediente sin `incluirReservados`: exigía el texto de las comunicaciones y el destinatario del aviso completos; ahora exige «[reservado]» y que el destinatario no aparezca en ningún archivo. Lo que exigía antes pasó al test con `incluirReservados: true`.
- **Requisitos:** REQ-SUC-017 sigue `en-curso` (falta el historial de auditoría, T1-188). REQ-SUC-016 ya estaba `hecho`.
- **Verificación:** con la base real, por separado y con código de salida 0: `pnpm lint`, `pnpm -r --workspace-concurrency=1 typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest sobre `modulos/sucesos` y `modulos/exportacion` (115 archivos, 1501 tests). La corrida completa con cobertura queda para el CI. Sin pantallas tocadas, no se corrió Playwright.
- **Revisión:** la sesión no tenía herramienta de subagentes; la revisión de código y de seguridad la hizo el mismo agente sobre el diff, así que no es independiente.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** el expediente que se entrega a una autoridad (JST u otra) sale con los textos escritos a mano como «[reservado]», salvo que se pidan los datos reservados. Antes salían completos. La exportación general reserva ahora los mismos campos. Cambiaron asserts en dos archivos de tests: `src/dominio/exportacion.test.ts` exigía la lista de campos de T1-189 y ahora exige esa más los nuevos; `src/http/exportacion.test.ts` exigía los textos completos en el expediente sin pedir los reservados y ahora los exige reservados ahí, y completos cuando se piden.
- **Por qué es sensible:** es lo que recibe la autoridad. Si se reserva de más, el expediente puede parecer incompleto (técnico 8.4.2 y contrato 7.6.4.2: colaborar sin omisiones); si se reserva de menos, salen datos personales sin registro de que se pidieron (Ley 25.326).
- **Qué mirar:** ¿está bien que, sin pedir los datos reservados, la autoridad reciba tapadas también las causas y conclusiones de la investigación y el responsable de cada medida, y que los archivos de las evidencias salgan completos? El contenido de los documentos no reservados (formularios /02 y /05, con nombres y legajos del personal) todavía sale completo: ¿T1-455 está integrada antes de entregar el primer expediente real?
- **Si está mal:** se saca o se agrega el campo en `TEXTOS_LIBRES` de `modulos/sucesos/src/dominio/exportacion.ts`. No hay datos que migrar: lo guardado no cambia, y un expediente ya entregado se puede volver a exportar.
