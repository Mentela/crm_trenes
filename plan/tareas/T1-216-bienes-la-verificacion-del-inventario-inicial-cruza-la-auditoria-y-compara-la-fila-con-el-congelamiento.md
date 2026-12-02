---
id: T1-216
titulo: Bienes: la verificación del inventario inicial cruza la auditoría y compara la fila con el registro del congelamiento
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-167, T1-187]
requisitos: [REQ-BIE-006, REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Seguimientos de la revisión de la PR #223 (T1-167, «Lista para integrar» sobre `88ef35c`), sesión del 2026-12-02, decididos por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación»). `verificarInventarioInicial` (`src/aplicacion/inventarioInicial.ts`) parte de las filas del módulo y va a la auditoría; no al revés, y del congelamiento compara solo la huella:

- **Medio: fila borrada o desenganchada.** `pruebaDelInventario` (`src/aplicacion/actaDelInventario.ts`) recorre el acta y las comunicaciones que encuentra en `bienes.actas_de_inventario_inicial` y `bienes.comunicaciones_de_la_huella`, y comprueba cada una contra su registro con `contraElRegistro` (`comprobarRegistro` de `@crm/auditoria`, interno, T1-182). Si alguien borra una fila saltando los triggers de `0009-acta-del-inventario-inicial.sql` (`rechazar_borrado`), la verificación no lo ve: sin acta dice `actaCargada: false`, y sin una comunicación la saca de `comunicadaA` y da `integro: true`. Un registro `cargar-acta` o `comunicar-huella` del recurso `bienes.inventario-inicial/<id>` sin su fila es justo la alteración que el ADR 0017 (D) pide detectar.
- **Medio: columnas del inventario contra el congelamiento.** El registro `congelar` (`congelarInventarioInicial`) guarda en su `despues` la empresa, la línea, el informe conjunto, `fechaDelActa`, `referenciaDelActa`, `finDeLaLineaDeBase`, la huella, la cantidad de bienes y de bienes en discrepancia, `congeladoPor` y `congeladoEn`. La verificación solo compara `huella`. Reescribir `fecha_del_acta` (saltando el trigger de la fila) corre la ventana de dos años de la línea de base (contrato 9.6.7, REQ-BIE-007) sin tocar el contenido ni su huella, y la verificación da `integro: true`.
- **Bajo: clave inválida.** `contraElAlmacen` devuelve el problema ante 404 o `huella-no-coincide`, y relanza cualquier otro error. Una clave que no pasa `validarClaveComun` (`clave-invalida` o `clave-de-otro-almacen`, 400, `plataforma/archivos/src/validacion.ts`) solo puede venir de una fila reescrita (la clave se valida al cargar), y hoy da 500 en vez de `integro: false`.
- **Bajo: tope de comunicaciones.** `registrarComunicacionDeLaHuella` no tiene tope por inventario. Cada comunicación suma un PDF que la verificación lee del almacén y un registro que `comprobarRegistro` comprueba recorriendo la cadena (T1-167, Notas, «Riesgo»): sin tope, la verificación se puede volver tan lenta como se quiera.

## Criterio de aceptación

- **Registros sin fila.** La verificación lee los registros `cargar-acta` y `comunicar-huella` del recurso del inventario con una lectura pública de `@crm/auditoria` atada al módulo de bienes: `historialDelModulo` (T1-187), sin leer el esquema `auditoria` ni tocar `plataforma/auditoria` (CLAUDE.md: un módulo no lee tablas de otro esquema). Cada registro tiene que tener su fila y cada fila su registro, el mismo que guarda (`auditoria_secuencia` y `auditoria_huella`), comprobado con `comprobarRegistro` como hoy. Un registro sin fila, una fila sin registro y una fila que apunta a otro registro dan una comprobación nueva con `coincide: false` e `integro: false`, con la secuencia en el `detalle`. Si `historialDelModulo` no sirve para esto (el inventario es por línea, no por ramal, y la función pide `ramal` en cada recurso; o el depurado de T1-187 esconde algo que la verificación necesita), la tarea no lo resuelve en bienes: escribe el motivo en Notas, abre una tarea de `plataforma/auditoria` (humana) y pasa a `bloqueada`.
- **Fila contra el congelamiento.** La comprobación del contenido contra el registro del congelamiento compara, además de la huella, cada columna de la línea de base que el registro guarda: `empresa_id`, `linea`, `informe_conjunto_id`, `fecha_del_acta`, `referencia_del_acta`, `bienes`, `en_discrepancia`, `congelado_por` y `congelado_en`; y `finDeLaLineaDeBase` recalculado desde la `fecha_del_acta` de la fila con la misma función. El `detalle` nombra las columnas distintas, como ya hace `contraElRegistro` con `esperado`. Cita en el código: contrato 9.6.7 y 5.4.2.
- **Clave inválida.** `contraElAlmacen` devuelve el problema (y la verificación da `integro: false`) también ante `clave-invalida` y `clave-de-otro-almacen`; sigue relanzando un error del almacén que no dice nada del archivo (por ejemplo, sin conexión).
- **Tope de comunicaciones.** Una constante con su motivo (por ejemplo 30 por inventario: las tres partes del 34.3 con reenvíos de sobra) que `registrarComunicacionDeLaHuella` controla antes de subir el PDF (así no deja un PDF huérfano) y otra vez con `candadoDelActa` tomado, dentro de la transacción. Pasado el tope, 422 con código propio (por ejemplo `tope-de-comunicaciones`) sin subir nada. Va en `SPEC.md`.
- Tests contra PostgreSQL y MinIO reales, con `REQ-BIE-006` en el título (y `REQ-BIE-007` en el de la fecha del acta): borrar el acta saltando los triggers da `integro: false`; borrar una comunicación, igual; poner nula la secuencia de una comunicación, igual; reescribir `fecha_del_acta`, `referencia_del_acta` o `en_discrepancia` sin tocar el contenido da `integro: false` y nombra la columna; una clave inválida en la fila del acta da `integro: false` y no 500; la comunicación que pasa el tope da 422 y no sube nada al almacén. Ningún test existente se afloja; los de `http/actaDelInventario.test.ts` e `http/inventarioInicial.test.ts` siguen pasando.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #223 (T1-167), sesión del 2026-12-02: dos seguimientos medios y dos bajos.
- REQ-BIE-006 y REQ-BIE-007; contrato 5.4.2, 9.6.7 y 34.3; ADR 0017 (A + D); ADR 0002.
- Verificado contra `origin/tarea/T1-167` (`88ef35c`, PR #223 sin integrar en `origin/desarrollo`): `modulos/bienes/src/aplicacion/actaDelInventario.ts` (`registrarComunicacionDeLaHuella`, línea 401; `contraElRegistro`, línea 527; `contraElAlmacen`, línea 556; `pruebaDelInventario`, línea 593; `leerArchivos`, línea 679), `src/aplicacion/inventarioInicial.ts` (`congelarInventarioInicial`, el `despues` del registro `congelar` en la línea 293; `verificarInventarioInicial`, línea 368), `src/db/esquema.ts` (`bienes.inventarios_iniciales`) y `db/migraciones/0009-acta-del-inventario-inicial.sql` (triggers `rechazar_borrado` y `constancia_inmutable`). `plataforma/archivos/src/validacion.ts` (`validarClaveComun`). En `origin/tarea/T1-187` (`ba10156`): `plataforma/auditoria/src/historial.ts` (`historialDelModulo`, `RecursoDelHistorial`).

## Notas

- Creada por T1-209 (2026-12-02). Humana: depende de T1-167 y T1-187 (humanas, PR #223 y #214 abiertas) y la verificación del inventario inicial sostiene el escudo de los dos primeros años (contrato 9.6.7), un dato con efecto legal.
- `comprobarRegistro` sigue interno (`plan/decisiones.md`, fila del 2026-12-02 de la PR #214): esta tarea lo usa desde bienes como ya lo hace T1-167, no lo expone.
- Los PDF que quedan en el almacén si la transacción falla van en T1-217 (bienes) y T1-218 (worker).
