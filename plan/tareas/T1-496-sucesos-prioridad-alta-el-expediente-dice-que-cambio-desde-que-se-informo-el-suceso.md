---
id: T1-496
titulo: Sucesos: prioridad alta: el expediente dice qué cambió desde que se informó el suceso
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-442]
requisitos: [REQ-SUC-008, REQ-SUC-017]
requiere_humano: true
---

## Objetivo

El expediente ya dice si se corrigió la marca «fuera de la concesión» de un suceso informado ([T1-442](T1-442-sucesos-revisar-los-registrados-antes-de-cargar-la-red.md)). Pero `PATCH /sucesos/:id` también puede cambiar el km, el ramal, la hora y otros datos, y el expediente no lo dice. La autoridad recibiría datos distintos de los informados, sin aviso. **Tiene que estar antes de entregar el primer expediente real.**

## Criterio de aceptación

- El expediente lista, aunque se pida sin los reservados, cada dato del suceso que cambió desde que se informó, con el valor anterior, el nuevo y la fecha del cambio.
- Un texto reservado figura como cambiado, sin ninguno de los dos valores.
- No lleva el motivo ni quién lo cambió.
- Se guarda en la misma transacción que el cambio, en una tabla del módulo a la que solo se agrega.
- Se saca la cita «técnico 8.3» de la regla de que un suceso cerrado no cambia: es una decisión nuestra. Está en `investigacion.ts`, `sucesos.ts`, `hechoRelevante.ts` y `db/esquema.ts`. La migración 0012 no se toca.
- La cabecera de `src/dominio/columnasDeLaExportacion.ts` dice que las columnas públicas incluyen también textos escritos a mano que se decidió no reservar.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.4.2 y 24.3.3; REQ-SUC-008 y REQ-SUC-017.

## Notas

- **Sensible, prioridad alta:** es lo que se entrega a la autoridad.
- Pedida por la sesión de revisión en la PR #510, 2026-12-25. Lo de la cabecera viene de [T1-469](T1-469-worker-prioridad-alta-la-exportacion-final-sin-reservados-no-lleva-datos-del-personal.md) (PR #514).

### Qué se hizo (2026-12-28)

- `sucesos.cambios_del_suceso_informado` (migración 0039): una fila por dato que cambió, con la versión, el campo, el valor anterior, el nuevo y la hora. `crm_app` lee y agrega, nada más; ni la dueña cambia o borra una fila. No tiene motivo ni autor. Sale en el expediente con y sin los reservados, en la exportación general y en la completa.
- **«Informado»** es el estado del suceso (`EstadoDelSuceso` de `src/contratos.ts`; SO-PE-001 V.1.1.1), al que pasa con `POST /sucesos/:id/informar`. Es el que usa T1-442 en `impedimentoDeLaCorreccion` (`src/dominio/revisionDeUbicaciones.ts`). Cuenta lo que cambia en ese estado o en uno posterior.
- `src/aplicacion/cambiosDelInformado.ts` compara la fila entera como quedó en la base con la de antes, en la misma transacción. Una columna nueva entra sola, sin valores, y un test falla hasta que se la clasifique.
- La base tiene la misma lista de campos con valores y rechaza el valor de cualquier otro: si el código fallara, un texto reservado no entra.
- `manifiesto.json` lleva `notas`: una lista vacía no prueba que no hubo cambios, y qué quiere decir una fila sin valores.
- Se sacó «técnico 8.3» de la regla de que un suceso cerrado no cambia, en los cuatro archivos. La cita sigue donde habla de la investigación y del cierre. La 0012 no se tocó.
- La cabecera de `columnasDeLaExportacion.ts` dice que hay columnas públicas escritas a mano. OpenAPI y `SPEC.md` al día.

### Todo lo que cambia un suceso después de informado

Se siguió cada `insertInto` y `updateTable` de `src/aplicacion/`.

| Escritura | Queda en la lista | Por qué |
| --- | --- | --- |
| `PATCH /sucesos/:id` | Sí | También lo que se recalcula con ella: el registro, los motivos del hecho relevante, el tramo y la marca de la concesión |
| El conductor y el jefe de tren, por el mismo `PATCH` | Sí, sin valores | Son datos del aviso y se guardan en la tabla reservada |
| Víctimas y heridos informados (los afectados) | Sí | Son cantidades del suceso y cambian por el `PATCH` |
| Corrección de ubicaciones (T1-442) | Sí | Deja su fila también en `correcciones_de_ubicacion`: esta lista tiene que estar completa por sí sola |
| Descarte del hecho relevante | Sí, sin valores | El fundamento es reservado. Los motivos de la calificación se recalculan con el `PATCH` |
| Inicio de los trabajos y normalización | Sí | Cambian la hora de inicio, el estado y la hora de normalización |
| Cierre | Sí | Cambia el estado y la hora. Quién cerró no figura |
| `POST /sucesos/:id/informar` | No | Es el momento desde el que se cuenta |
| Relojes | No | Se calculan con los datos del suceso y tienen su tabla, con sus horas |
| Testigos y víctimas (`POST /sucesos/:id/personas`) | No | Solo se agregan, a la tabla reservada, con su hora |
| Expediente (`conOperador`, `conDanos`, paso a nivel, operadora) | No | Dicen qué documentos hacen falta; no son datos del suceso. Tienen su versión y no cambian una vez presentado |
| Documentos, versiones y firmas | No | Cada corrección es una versión nueva y la anterior queda |
| Investigación y medidas | No | Tienen su tabla. Sus textos son reservados y se pueden reservar a mano (T1-494): ninguno puede aparecer en esta lista |
| Daños, bienes y costos | No | Bienes y costos solo se agregan; la reconstrucción avanza con su fecha |
| Comunicaciones, constancias, validaciones, avisos, difusión, documentos a la CNRT, arrollamientos, pedidos de informe, convenios y demandas, órdenes y cierre del paso | No | Son registros propios que cuelgan del suceso, con su fecha |
| Evidencias, cargas, conciliaciones, alertas del worker y plan de respuesta | No | No tocan ningún dato del suceso |

### Cómo se clasificó cada campo

- **Con los dos valores:** `linea`, `ramal`, `km`, `fuera_de_la_concesion`, `tramo_id`, `estado`, `clase`, `categoria`, `subtipo`, `gravedad`, `registro`, `no_conformidad`, `hora_suceso`, `hora_conocimiento`, `con_terceros`, `victimas_fatales`, `heridos_graves`, `heridos_leves`, `interrumpe`, `afecta_via_principal`, `incendio`, `derrame`, `dano_ambiental`, `danos_via_m`, `acceso_vehicular`, el dato de cada «no aplica», `datos_faltantes`, `motivos_de_hecho_relevante`, `inicio_trabajos`, `normalizado_en` y `cerrado_en`. Son catálogos, códigos, números, fechas y marcas.
- **Sin valores, por reservados:** `otros_datos`, `descarte_de_hecho_relevante`, el fundamento de cada «no aplica», `magnitud`, `conductor` y `jefe_tren`. `magnitud` va entera sin valores: su detalle es reservado, y el número y el estado de cada vagón se escriben a mano.
- **Sin valores, por duda:** `tren`, `locomotora`, `origen`, `destino` y `clima`. El valor vigente sale en el expediente, pero se escriben a mano sin ningún control y el que se corrigió pudo nombrar a alguien.
- **No se listan:** `id`, `numero`, `empresa_id`, `registrado_por`, `registrado_en`, `version`, `actualizado_en`, `conservar_hasta` y `cerrado_por`.

### Límites

- **Lo cambiado antes de la 0039 no se puede reconstruir** en esta tabla. Hoy no hay datos reales. El expediente no lo afirma: lo dice el manifiesto.
- Volver a cargar el conductor o el jefe de tren deja fila aunque sea el mismo dato, porque el módulo ya lo trata como una corrección: si no, el expediente sin reservados confirmaría un dato reservado (Ley 25.326, arts. 9 y 10; T1-485). La nota del manifiesto dice «se modificó o se volvió a cargar».
- La lista no dice quién, pero el id de quien guardó un texto sale, como antes, en su fila de `textos_de_la_auditoria`.
- Sumar un campo con valores pide una migración, además de la lista del dominio. Es a propósito.
- La API devuelve `notas` en el manifiesto; las pantallas no cambian.

### Asserts existentes que cambiaron

Ninguno.

### Verificación

Con Node 24, la base y el almacén reales: lint, tipos, límites y trazabilidad en verde; Vitest sobre `modulos/sucesos` (131 archivos, 2246 tests), `apps/api` y `apps/worker` (53, 694). Los tests por ruta se vieron en rojo antes del código (12 de 13; el otro solo comprueba que atiende `crm_app`). Los del dominio y la migración se escribieron también antes, pero no se corrieron hasta tener el código.

- En `apps/datos-de-prueba` pasan 10 de los 11 archivos. Fallan 8 tests de `cargar.test.ts`, que esperan que su bucket no exista: en el MinIO compartido de esta máquina ya existe. Es lo mismo que anotaron T1-527 y T1-532.
- `pnpm verificar` entero, con cobertura, y Playwright quedan para el CI. No hubo una revisión independiente en contexto limpio: queda para la sesión de revisión.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** el expediente de un suceso dice, aunque se pida sin los datos reservados, cada dato que cambió desde que se informó: cuál, qué decía, qué dice y cuándo. No dice quién ni por qué. Un texto reservado o escrito a mano figura como cambiado, sin los valores. Cuentan la edición, la corrección de ubicaciones, el descarte del hecho relevante, el inicio de los trabajos, la normalización y el cierre. La aplicación (`crm_app`) recibe un permiso nuevo en la base: leer y agregar en `cambios_del_suceso_informado`, sin cambiar ni borrar. El manifiesto aclara que una lista vacía no prueba que no hubo cambios. Ya no se cita un artículo para decir que un suceso cerrado no cambia: es una decisión nuestra. No cambió ningún assert existente.
- **Por qué es sensible:** es lo que se entrega a una autoridad. Antes podía recibir un km, una hora o una cantidad de heridos distintos de los informados, sin aviso.
- **Qué mirar:** el tren, la locomotora, el origen, el destino y el clima figuran como cambiados sin los valores, aunque el dato vigente sí sale, porque el anterior pudo nombrar a alguien. ¿Está bien, o la autoridad tiene que ver también qué decían? ¿Y está bien que las correcciones de la investigación, las medidas y los daños no estén en esta lista?
- **Si está mal:** lo guardado no se puede cambiar ni borrar. Si un campo tenía que ir con valores, se agrega para adelante con una migración; los ya guardados sin valores quedan así, y lo que decía antes está en la auditoría o en su tabla reservada. Si un campo no tenía que llevarlos, se tapa en la exportación. Los plazos, los avisos y los partes no cambian en ningún caso.
