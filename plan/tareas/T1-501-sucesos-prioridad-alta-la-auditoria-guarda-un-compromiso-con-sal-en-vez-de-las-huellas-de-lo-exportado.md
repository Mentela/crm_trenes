---
id: T1-501
titulo: Sucesos: prioridad alta: la auditoría guarda un compromiso con sal en vez de las huellas de lo exportado
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-471]
requisitos: [REQ-PLA-003, REQ-SUC-014]
requiere_humano: true
---

## Objetivo

La auditoría guarda la huella de cada exportación hecha con los datos reservados y la de los datos del registro semestral. Quien reciba la exportación final sin los reservados puede probar un nombre y ver si da la misma huella ([T1-469](T1-469-worker-prioridad-alta-la-exportacion-final-sin-reservados-no-lleva-datos-del-personal.md)). **Tiene que estar antes de la primera exportación con reservados sobre datos reales y antes del primer registro semestral real.**

## Criterio de aceptación

- Las huellas van a una tabla reservada e inalterable del módulo, con una sal aleatoria de 32 bytes distinta por registro.
- La auditoría lleva el id de esa fila y el SHA-256 de la sal más las huellas, en un formato fijo y documentado, como en el [ADR 0020](../../docs/adr/0020-anclas-con-registro-con-sal-sin-revelar-la-cola-de-depurados.md). No cambia la cadena ni el ADR 0015.
- Alcanza a las exportaciones hechas con los reservados y a `huellaDatos` del registro semestral. La huella del PDF emitido queda como está: prueba qué se mandó a la CNRT.
- Tests: con la sal, el compromiso se comprueba; si cambia una huella, falla; y ni la sal ni las huellas salen en la exportación pedida sin los reservados.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 4; contrato 7.6.4.2; técnico 9.2.6; REQ-PLA-003 y REQ-SUC-014.

## Notas

- **Sensible, prioridad alta:** es la prueba de qué se le entregó a la autoridad.
- T1-498 hace lo mismo en ambiente. Conviene hacer esta primero.
- Pedida por la sesión de revisión en la PR #514, 2026-12-25.

### Por qué la integra una persona

La PR sale de su módulo por dos archivos de `apps/worker/src/exportacion`, con el acuerdo de la sesión de revisión: sin ellos CI no puede quedar en verde, porque dos tests exigían en la auditoría las huellas que esta tarea quita. Por eso la integra una persona. Ningún otro archivo de `apps/` cambió.

- `exportacionCompleta.ts`: solo comentarios. El encabezado decía que esas huellas seguían en claro «hasta T1-501», y el de `RESERVADOS_POR_ESQUEMA`, que la de los datos emitidos «sigue en la auditoría».
- `textosDeSucesos.test.ts`: los dos tests, `REQ-PLA-011: …`.

| Test | Exigía | Exige ahora |
| --- | --- | --- |
| «los datos con que se emitió un informe…» | Que la huella de los datos de los dos documentos emitidos estuviera en la auditoría exportada sin los reservados | Siguen siendo dos, cada uno reconocido por su tipo. La del parte diario está solo en la auditoría. La del registro semestral no está en ningún archivo, y su compromiso está en la auditoría y se comprueba con la sal, que tampoco sale |
| «la auditoría sigue llevando la huella de cada archivo…», ahora «de una exportación de sucesos hecha con los reservados, la auditoría lleva un compromiso…» | Que la huella de `versiones_de_documento.csv` estuviera en la auditoría | Que el compromiso se compruebe con la sal exportada con los reservados y falle si cambia una huella; que la huella calculada desde el archivo sea la que se comprometió; y que ni la sal ni la huella estén en ningún archivo sin los reservados |

Los dos calculan el compromiso con el formato de `SPEC.md`, sin usar la función del módulo. Se vieron en rojo rompiendo el código: los dos con un compromiso hecho con otra sal, con la sal en la auditoría y sin la marca `reservado` en la tabla; el primero, con la huella del registro semestral en claro y con la del parte en la tabla; el segundo, con las huellas de las tablas en claro y con huellas guardadas que no son las del archivo.

### Plan y qué se hizo

- `src/dominio/compromisoDeHuellas.ts`: función pura que arma y comprueba el compromiso. El formato está en su encabezado y en `SPEC.md`; el vector del test se calculó aparte, con `sha256sum`. Para T1-498: ambiente no puede importar el dominio de sucesos, así que copia la función y el vector, o alguien la lleva a la plataforma.
- Migración `0036-huellas-de-la-auditoria.sql`: la tabla, marcada entera `reservado`, inalterable, con `select` e `insert` para `crm_app`. El `select` hace falta porque la exportación del expediente con los reservados recorre todas las tablas del esquema; de esta no saca filas.
- `src/aplicacion/huellasDeLaAuditoria.ts`: genera la sal, guarda la fila y devuelve lo que va en la auditoría (`despues.huellasGuardadas`: `id` y `compromiso`), todo en la transacción que audita.
- «Exportación con los reservados» son dos casos: el expediente con `incluirReservados`, y la exportación general de quien tiene el rol `datos_reservados`, que sale con los textos completos aunque su manifiesto diga `incluyeReservados: false`.
- `SPEC.md`, «Huellas que la auditoría compromete con sal»: qué va a cada lado, el formato y la consulta SQL que comprueba el compromiso. Un test corre esa consulta tal como está escrita. Si el registro tiene un compromiso y su fila falta o no es la que se comprometió, `coincide` es falso; nulo queda solo para los registros sin compromiso.
- OpenAPI no cambia: ninguna respuesta ni descripción habla de las huellas auditadas.

### Qué se hizo con cada huella que entra a la auditoría o a un evento

| Huella | Dónde | Qué se hizo |
| --- | --- | --- |
| Archivos del expediente exportado con los reservados | Auditoría | Compromiso |
| Archivos de la exportación general con el rol `datos_reservados` | Auditoría | Compromiso |
| Datos del registro semestral | Auditoría | Compromiso |
| Archivos de las dos exportaciones sin los reservados | Auditoría | En claro: son de lo que ya salió tapado |
| PDF del registro semestral y del parte diario | Auditoría y eventos de emisión y de envío | En claro, por decisión |
| Datos del parte diario | Auditoría | En claro: no lleva textos escritos a mano ni personas |
| PDF y datos del estado de situación | Auditoría y evento | En claro: no lleva textos ni personas |
| Archivos de evidencia | Auditoría y evento | En claro: es la prueba de que el archivo no cambió, y también está en su tabla |
| Archivo que prueba un envío a la CNRT, copia y constancia de una demanda, evidencia de una acción de simulacro | Auditoría; la demanda, también el evento | En claro: son de un archivo entero |
| Planilla de costos firmada | Auditoría y evento | En claro: es de fechas, rubros e importes |
| Contenido de un documento del expediente, y su firma | No entran | Ya no entraban desde T1-471 |

### Lo que queda sin cubrir

- **La huella del PDF del registro semestral deja abierto un camino parecido.** El PDF se regenera igual a partir de sus datos, así que quien tenga la plantilla y el resto del documento puede probar un texto contra esa huella, que queda en claro por decisión. Lo que lo limita: las causas y las medidas que nombran a una persona cargada en el suceso ya salen como «[reservado]» en el PDF.
- **Las filas de auditoría anteriores no se tocan**: son inalterables y siguen con las huellas en claro. Las dos formas se distinguen por `huellasGuardadas`, y la consulta de `SPEC.md` lee las dos (con test). Ningún código del módulo lee esas huellas.
- No hay pantalla ni ruta para comprobar una entrega: se hace con la consulta, desde la base.

### Verificación

- Los tests por ruta se vieron en rojo antes del código: 7 de los 11 que había entonces en `src/http/huellasDeLaAuditoria.test.ts`. Los otros 4 fijan lo que no tenía que cambiar. En el módulo no cambió ningún assert existente.
- Con `origin/desarrollo` traída, y con `--maxWorkers=2`: `modulos/sucesos` completo, 2043 tests en verde; `apps/worker/src/exportacion`, 171 en verde. Lint, tipos, límites y trazabilidad, en verde.
- La corrida completa de `pnpm verificar` no se terminó: el equipo es compartido y estaba cargado. Hasta donde llegó, fallaron 3 tests de `apps/datos-de-prueba/src/cargarConRed.test.ts` por el tope de 60 s; corridos solos, pasan. La completa, con la cobertura, queda para CI.
- `git merge-tree` no da conflictos con las ramas de T1-451, T1-404 ni T1-400.

### Revisión

La primera la hizo el mismo agente sobre el diff, porque la sesión no podía lanzar subagentes. Después lo leyeron dos revisores en contexto limpio, sobre `6ecce3f`. Encontraron cuatro cosas, ya corregidas:

- Los dos tests de `apps/worker` que exigían las huellas en claro, y los comentarios de `exportacionCompleta.ts` que habían quedado falsos.
- «Si está mal» nombraba una sola función para sacar la huella del PDF del registro semestral. También la escribe `registrarEnvioALaCnrt`, y está en dos eventos y en tres tablas.
- La consulta de `SPEC.md` daba nulo, que es lo normal en un registro sin compromiso, cuando faltaba la fila de uno que sí lo tiene. Ahora da falso, con su caso en el test, visto en rojo antes.
- La tarea seguía `bloqueada`.

La sesión de revisión, sobre `dc80dd2`, encontró una más: el control de `huellas` en la base aceptaba una lista donde va un texto. Se corrigió en la misma migración, con los dos casos en el test, vistos en rojo. La aplicación no lo producía.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** cuando se exportan sucesos con los datos reservados, o se emite el registro semestral para la CNRT, la auditoría ya no muestra las huellas de lo que salió. Guarda un código armado con esas huellas y un número al azar, y el id de una fila de una tabla reservada nueva, donde están las huellas y ese número. Con la fila se comprueba que las huellas son las de ese momento. La huella del PDF del registro sigue a la vista, y las exportaciones sin los reservados se auditan como antes. Las filas de auditoría anteriores no se tocaron y siguen con las huellas en claro. Cambiaron asserts en dos tests de `apps/worker/src/exportacion/textosDeSucesos.test.ts`. El de los datos de un informe emitido exigía que la auditoría exportada sin los reservados llevara la huella de los datos de los dos documentos; ahora exige la del parte diario, y del registro semestral exige que la huella no salga en ningún archivo y que el código de la auditoría se compruebe. El de las exportaciones de sucesos con los reservados exigía en la auditoría la huella de un archivo; ahora exige que el código se compruebe con el número al azar, que falle si cambia una huella, y que ni la huella ni ese número salgan sin los reservados. La PR sale de su módulo por ese archivo y por comentarios de otro de la misma carpeta, y por eso la integra una persona.
- **Por qué es sensible:** es la prueba de qué se le entregó a la autoridad (contrato 7.6.4.2). La auditoría sale entera en la exportación final de la concesión, y con la huella a la vista quien la reciba sin los reservados puede probar un nombre y ver si da la misma (Ley 25.326).
- **Qué mirar:** la huella del PDF del registro semestral queda a la vista porque prueba qué se mandó a la CNRT. Quien tenga la plantilla y el resto del documento podría probar con ella un texto del registro, aunque los que nombran a una persona cargada en el suceso ya salen tapados. ¿Se acepta ese resto, o esa huella también tiene que ir a la tabla reservada?
- **Si está mal:** sacar de la vista la huella del PDF del registro semestral toca dos funciones de `modulos/sucesos/src/aplicacion/documentosALaCnrt.ts`: `emitirDocumentoALaCnrt` y `registrarEnvioALaCnrt`. Las dos la escriben en la auditoría y cada una en su evento, `sucesos.documento-para-la-cnrt-emitido` y `sucesos.documento-enviado-a-la-cnrt`. Además está en tres tablas, que la exportación final saca aunque no lleve los reservados: `sucesos.documentos_a_la_cnrt`, `sucesos.envios_a_la_cnrt` e `informes.emitidos`. Hay que cambiar todo eso: con una sola que quede, la huella se sigue viendo. Alcanza solo a lo que se emita y se envíe después: la auditoría no se puede corregir. Si se pierde una fila de la tabla nueva, ya no se puede probar con la auditoría qué se entregó esa vez, y la consulta que lo comprueba lo marca; la base rechaza borrarla o cambiarla, y la aplicación solo puede agregar y leer.
