---
id: T1-551
titulo: Sucesos: declarar qué eventos puede recibir un sistema externo
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-495, T1-550, T1-573]
requisitos: [REQ-SUC-014]
requiere_humano: true
---

## Objetivo

Desde [T1-495](T1-495-sucesos-prioridad-alta-la-cnrt-ve-solo-los-documentos-con-un-envio-registrado.md) la CNRT ve un documento recién cuando se registra su envío. El evento de la emisión todavía le avisaría antes a un sistema externo suscripto, con el período, el corte y la cantidad de sucesos. **Tiene que estar antes de dar de alta la primera suscripción externa, de quien sea.**

## Criterio de aceptación

- `sucesos.documento-enviado-a-la-cnrt`, que se publica al registrar el envío, se declara externo ([T1-550](T1-550-eventos-un-evento-interno-no-sale-a-un-sistema-externo.md)), con su motivo.
- Se revisan los demás eventos del módulo. Se declaran externos solo los que tienen un destinatario concreto; en duda, no. `modulos/sucesos/SPEC.md` lista los externos y por qué.
- Un test lleva la lista cerrada de los externos del módulo: sumar uno es una decisión que se ve en la PR.
- Test con una suscripción externa con `*`: al emitir un documento no recibe nada y al registrar el envío, sí. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.5.1; técnico 8.4.1; Ley 25.326, art. 4; REQ-SUC-014.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC).
- Decidida por la sesión de revisión en la PR #564, 2026-12-28, por delegación. «Interpretación: validar con el asesor».

### Qué se hizo (2026-12-29)

- `sucesos.documento-enviado-a-la-cnrt`, versión 1, se declara con `eventoExterno` en `src/contratos.ts`. Es el único. Su contenido no cambia y no hay migración.
- `SPEC.md` suma la sección «Cuáles salen a un sistema externo» y corrige el límite que decía que la emisión también salía.
- **Hoy no sale nada:** ninguna ruta da de alta suscripciones.

### Todos los eventos del módulo

«Recurso» es `sucesoId`, `numero`, `empresaId`, `linea`, `ramal` y `km`. «Ninguno» quiere decir que ningún artículo pide avisarle a alguien de afuera por este medio. «No visto»: la CNRT no lo recibió todavía por un documento enviado.

| Evento (`sucesos.…`) | Qué lleva | Datos personales, texto libre o algo que la CNRT no vio | Destinatario | Externo |
| --- | --- | --- | --- | --- |
| `suceso-registrado` | Recurso y foto: estado, clase, categoría, subtipo, gravedad, registro, horas, terceros, víctimas (cantidades), interrupción, vía principal, marcas, datos que faltan, motivos sugeridos de hecho relevante | Km, hora y víctimas pueden identificar a alguien. La CNRT todavía no lo vio | Boletín, ambiente | No |
| `suceso-actualizado` | La misma foto y qué campos cambiaron | Lo mismo | Boletín, ambiente | No |
| `suceso-normalizado` | Recurso, hora, interrupción, número del boletín de precaución | Texto libre corto (`boletinDePrecaucion`). No visto | Boletín | No |
| `cruce-irregular-cerrado` | Recurso, cruce, hora, id del acta | No visto | Red ferroviaria | No |
| `no-conformidad-registrada` | Recurso sin número, tipo, gravedad, subtipo, hora | No visto: va al SGSO | SGSO | No |
| `arrollamiento-registrado` | Recurso, hora, legajo del conductor | **Dato personal.** El legajo está reservado, pero el resto ya dice que hubo un arrollamiento | Personal | No |
| `version-del-pre-registrada` | Versión, número, fechas, cargo responsable, cambios atendidos | No visto: todavía no se comunicó | Ninguno | No |
| `version-del-pre-comunicada` | Versión, número, fecha de la comunicación, vigencia | Nada personal | **La CNRT (contrato 7.6.2.1). En duda:** ver abajo | No |
| `coordinacion-del-pre-registrada` | Versión, coordinación, operador, fecha | Texto libre (`operador`) | El operador (contrato 7.6.2.2); no se le avisa por acá | No |
| `cambio-significativo-registrado` | Cambio, tipo, fecha | No visto | Ninguno | No |
| `simulacro-registrado` | Simulacro, ubicación, fecha, tipos de participante, acciones pendientes | No visto | Ninguno | No |
| `simulacro-actualizado` | Lo mismo y qué cambió | No visto | Ninguno | No |
| `personal-del-pre-actualizado` | Id de la persona en el padrón, categoría, si está activa | **Dato de una persona**, sin nombre ni legajo | Ninguno | No |
| `capacitacion-registrada` | Capacitación, fecha, cargo del instructor, cantidad de asistentes | El cargo puede señalar a una persona | Ninguno | No |
| `capacitacion-actualizada` | Lo mismo y qué cambió | Lo mismo | Ninguno | No |
| `alerta-del-pre` | Reloj, estado, vencimiento, año, cuántos sin capacitar | Dice un incumplimiento que la CNRT no vio | Ninguno | No |
| `expediente-abierto` | Recurso, expediente, si hay operador, daños o paso a nivel, empresa operadora | No visto. Puede ser texto libre (`empresaOperadora`) | Ninguno | No |
| `expediente-actualizado` | Lo mismo y qué cambió | Lo mismo | Ninguno | No |
| `expediente-presentado` | Recurso, expediente, hora, vencimiento, si fue en plazo | Se presenta a Seguridad Operacional, no a la CNRT | Interno (técnico 8.3.2 y 8.3.3) | No |
| `documento-registrado` | Recurso, documento, tipo, si es reservado, versión | Dice que hay una denuncia o un informe reservado | Ninguno | No |
| `documento-corregido` | Lo mismo | Lo mismo | Ninguno | No |
| `documento-firmado` | Lo mismo, la firma, el cargo y quién firmó | **Dato personal** (`firmadoPor`, `cargoOcupado`) | Ninguno | No |
| `evidencia-registrada` | Recurso, evidencia, huella del archivo, tipo, horas | No visto | Ninguno | No |
| `persona-registrada` | Recurso, id de la persona, rol | **Dato de una persona**: hubo una víctima o un testigo | Ninguno | No |
| `pedido-de-informe-notificado` | Recurso, pedido, horas | Actuación sobre un agente | Ninguno | No |
| `descargo-recibido` | Recurso, pedido, descargo, horas, si fue en plazo | Actuación sobre un agente | Ninguno | No |
| `orden-de-paso-a-nivel-emitida` | Recurso, orden, área, tipo de paso, hora, norma | No visto | Mantenimiento | No |
| `aviso-registrado` | Recurso, aviso, tipo, destino, canal, hora, si es obligatorio y si se validó | Dice a quién se avisó; no visto | Boletín | No |
| `difusion-validada` | Recurso, validación, destino, hora | No visto | Ninguno | No |
| `hecho-relevante-descartado` | Recurso, hora, motivos | La CNRT no lo vio, y es delicado que se entere por acá | Ninguno | No |
| `alerta-de-reloj` | Recurso, reloj, estado, vencimiento | Dice un incumplimiento que la CNRT no vio | Ninguno | No |
| `contacto-de-emergencia-registrado` | Contacto, ramal, tipo, jurisdicción, si está activo | Texto libre (`departamento`, `municipio`) | Ninguno | No |
| `contacto-de-emergencia-actualizado` | Lo mismo y qué cambió | Lo mismo | Ninguno | No |
| `recurso-de-auxilio-registrado` | Recurso de auxilio, ramal, tipo, km de la base, estado | No visto | Ninguno | No |
| `recurso-de-auxilio-actualizado` | Lo mismo y qué cambió | No visto | Ninguno | No |
| `informe-de-investigacion-firmado` | Recurso, informe, hora, cuántas causas, ids de medidas | No visto | Ninguno | No |
| `medida-registrada` | Recurso, medida, origen, cargo responsable, vencimiento, informe | El cargo puede señalar a una persona. No visto | Ninguno | No |
| `medida-actualizada` | Recurso, medida, estado, horas | No visto | Ninguno | No |
| `alerta-de-medida` | Recurso, medida, origen, cargo, vencimiento | Dice un incumplimiento que la CNRT no vio | Ninguno | No |
| `suceso-cerrado` | Recurso, hora, informe | No visto | Ninguno | No |
| `planilla-de-costos-firmada` | Recurso, daño, fechas, huella, importes y renglones | Texto libre (`rubro`, `unidad`) e importes de un reclamo | El ERP (contrato 9.3.3). En duda: con `*` lo recibiría también otro | No |
| `convenio-de-pasajeros-vinculado` | Recurso, convenio, operador, tren, plazo | Texto libre (`tren`) | SOFSE se entera por el informe, no por acá | No |
| `demanda-registrada` | Recurso, demanda, convenio, tipo, horas, plazo | Dice que alguien demandó | Ninguno | No |
| `demanda-avisada` | Lo mismo, medio, huellas de la copia y la constancia, si fue en plazo | Lo mismo | SOFSE lo recibe por un medio fehaciente, no por acá | No |
| `alerta-de-remision` | Empresa, línea, documento, período, estado, vencimiento, última anulación | Dice que falta remitir algo, antes de que se remita | Ninguno | No |
| `comunicacion-enviada` | Recurso, tipo, comunicaciones con su destino, canal, hora, reloj | Nada personal, pero lleva juntos envíos a la CNRT, al Concedente, a la ART y a SOFSE | **CNRT y Concedente (contrato 24.3.1). En duda:** ver abajo | No |
| `constancia-de-comunicacion-asociada` | Recurso, comunicación, destino, evidencia, reloj | Trámite interno de la constancia | Ninguno | No |
| `comunicacion-validada` | Recurso, comunicación, destino, decisión, hora, reloj | Decisión interna | Ninguno | No |
| `estado-de-situacion-emitido` | Informe, empresa, línea, corte, plantilla, huellas | Emitir no es enviar (REQ-SUC-034) | Ninguno | No |
| `documento-para-la-cnrt-emitido` | Documento, empresa, línea, período, plantilla, corte, huella, cuántos sucesos, hora | **La CNRT todavía no lo vio** y se puede descartar | Ninguno hasta el envío | No |
| `documento-enviado-a-la-cnrt` | Ids del envío y del documento, empresa, línea, tipo, período, huella, canal, hora declarada y de registro, cómo quedó la remisión | Nada personal ni texto libre; la CNRT ya lo ve | **La CNRT (contrato 7.6.5.1; técnico 8.4.1)** | **Sí** |
| `envio-a-la-cnrt-validado` | Los ids, el documento, la decisión, la hora, el rechazo anterior, la remisión | Nada personal; la CNRT lo ve en el sistema | La CNRT. **En duda:** ver abajo | No |
| `envio-a-la-cnrt-anulado` | Los ids, el documento, la hora, la causa, la remisión | Nada personal; la CNRT lo ve en el sistema | La CNRT. **En duda:** ver abajo | No |

### Los que quedaron en duda, internos

- **`envio-a-la-cnrt-anulado` y `envio-a-la-cnrt-validado`.** Quien recibió «enviado» no se entera por este medio de que ese envío rebotó, se cargó por error o se rechazó. Lo ve al volver a leer el documento con su `documentoId`. **Queda para la sesión de revisión:** si conviene declarar también la anulación, para que el aviso no quede desmentido en silencio. No se decidió acá porque el criterio nombra solo el envío y dice «en duda, no».
- **`version-del-pre-comunicada`.** La CNRT es la destinataria, pero es una fecha que se anota y ningún artículo pide otro aviso.
- **`comunicacion-enviada`.** El mismo tipo sirve para la CNRT, el Concedente, la ART y SOFSE: con una suscripción que no distingue, cada uno vería lo de los otros.
- **`planilla-de-costos-firmada`.** Cuando se conecte el ERP hay que decidir cómo le llega: declararla la abre a cualquier suscripción con `*`.

### El contenido del que sale, campo por campo

La CNRT lee todos en `GET /sucesos/documentos-a-la-cnrt/:id` desde que se registra el envío; el test compara el evento entero con esa respuesta, así que un campo de más lo hace fallar.

- **No están en el PDF, solo en el sistema:** `envioId`, `documentoId`, `huella`, `canal`, `enviadoEn`, `registradoEn` y `remision`. Los ids no dicen nada por sí solos y sirven para buscar el documento.
- **`remision` es lo más delicado:** dice si el período venció, si se cumplió tarde o si la hora declarada está a validar (`a_validar`). La CNRT ya lo ve, pero otro externo suscripto también lo recibiría. No se sacó: es una decisión sobre el contenido. Ningún módulo consume hoy este evento.
- No lleva quién lo registró, a quién se mandó, la constancia ni cuántos sucesos tiene.

### Límites

- **Una suscripción no dice de quién es.** Un externo que no sea la CNRT y pida `*`, `sucesos.*` o este tipo también lo recibe, de cualquier empresa y línea: `empresaId` y `linea` van en los datos, pero el sistema no filtra. Es de T2-86. Hasta entonces, no dar de alta con esos filtros a un operador o a un subcontratista.
- **El aviso sale también si el envío se anula enseguida**, antes de despacharlo o entre reintentos. No muestra nada de más: la CNRT ve un documento con el envío anulado (T1-495).
- Lo registrado antes de esta tarea no sale nunca, ni reenviándolo (decisión de la PR #577).

### Tests y verificación

- `src/http/eventosExternos.test.ts` (2, menos de 1 s sin contar la preparación): por ruta, con `crm_app`, despachado como `crm_worker` a un receptor local, con una suscripción `*`. Carga un accidente, un testigo, una evidencia y una medida, emite un parte, registra el envío, lo rechaza y lo anula: llega un solo aviso. El segundo publica los 53 eventos: sale uno. La cola es una lista en memoria, porque el módulo no depende de pg-boss; con pg-boss lo prueba `plataforma/eventos`.
- `src/contratos.test.ts`: la lista cerrada, que además tiene que coincidir con la tabla de `SPEC.md`.
- Los tres en rojo antes de declarar el evento. **Mutación:** declarar la emisión, la anulación o la persona registrada hace fallar los tres; agregar un campo al evento, el primero.
- **Ningún assert existente cambió.**
- En verde con Node 24: lint, límites, trazabilidad, los tipos de `@crm/sucesos`, `@crm/eventos`, `@crm/api`, `@crm/worker` y `@crm/web`, y Vitest sobre `modulos/sucesos`, `plataforma/eventos`, `apps/api` y `apps/worker` (206 archivos, 3379 tests). `pnpm verificar` entero queda para el CI.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** media
- **Qué cambió:** de los 53 avisos automáticos del módulo de sucesos, uno solo puede salir a un sistema externo: el de que el concesionario registró que le mandó un parte o un registro a la CNRT. Los demás quedan adentro, también el de que se emitió. Hoy no hay ningún sistema externo dado de alta, así que no sale nada. No cambió ningún assert existente.
- **Por qué es sensible:** decide de qué se entera la autoridad por un aviso automático, y cuándo (contrato 7.6.5.1; Ley 25.326, art. 4).
- **Qué mirar:** si después el envío se anula o se rechaza, ese aviso no se corrige: hay que volver a leer el documento. ¿Se avisa también la anulación? Además, el aviso dice si el documento salió tarde, y lo recibe cualquier sistema dado de alta que lo pida, no solo el de la CNRT. «Interpretación: validar con el asesor».
- **Si está mal:** un sistema externo recibiría un aviso que no le corresponde, y lo ya enviado no vuelve; o la CNRT no recibiría uno que espera, aunque lo ve en el sistema. Se corrige cambiando la declaración, y vale para lo que se registre después.
