---
id: T1-209
titulo: Plan: seguimientos de las revisiones de las PR 201, 214, 215, 219, 221 y 223
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar al plan los seguimientos de las revisiones de las PR #201 (T1-148), #202 (T1-102), #203 y #204 (T1-179 y T1-176), #214 (T1-187), #215 (T1-71), #219 (T1-87), #221 (T1-193) y #223 (T1-167), decididos en la sesión de revisión del 2026-12-02 por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación»). No toca código.

## Criterio de aceptación

- T1-210 (`modulos/red-ferroviaria`, humana): cargar la conformidad de BCyL o de la CNRT a una corrección propuesta del informe inicial (acta PDF en el almacén con su huella y comunicación fehaciente; ADR 0017, A + D).
- T1-211 (`modulos/red-ferroviaria`, humana): controles en la base para el `relevado_el` y el `cerrado_el` anteriores a la TdP, y profundidad acotada del `valorNuevo` de una corrección.
- T1-212 (`plataforma/auditoria`, humana): verificación de la cadena para terceros, solo con el estado, auditada y con tope de llamadas; `comprobarRegistro` queda interno.
- T1-213 (`plataforma/auditoria`, humana): `anclarCabeza` no publica la huella de una cabeza que el historial depura, y el test de usos de `historialDelModulo` cubre lo que hoy no mira.
- T1-214 (`apps/web`, humana): e2e del botón «Ver datos reservados» a 375 y 1280 px.
- T1-215 (`plataforma/ui`, humana): la cifra del reloj compacto parte entre grupos y la leyenda usa el interlineado del texto corrido.
- T1-216 (`modulos/bienes`, humana; depende de T1-167 y T1-187): la verificación del inventario inicial cruza el acta y las comunicaciones con sus registros de la auditoría (un registro sin fila o una fila desenganchada da `integro: false`), compara las columnas de la línea de base con el registro del congelamiento, responde `integro: false` ante una clave inválida y pone tope a las comunicaciones por inventario.
- T1-217 (`modulos/bienes`, humana; depende de T1-167, T1-205 y T1-206): intención de cada PDF del acta y de las comunicaciones, y conciliación que marca los huérfanos (sin borrarlos: COMPLIANCE).
- T1-218 (`apps/worker`, humana; depende de T1-207 y T1-217): registrar en el worker la conciliación de T1-217.
- `docs/adr/0017-firma-y-huella-de-las-actas.md`: nota (sin cambiar su estado ni sus opciones) de que el patrón A + D también cubre las correcciones del informe inicial de la red.
- `plan/requisitos/BIE.md`: el criterio de REQ-BIE-006 dice acta firmada fuera del sistema, con PDF y huella comunicada (ADR 0017), no «constancias de firma» (pendiente para una persona en las Notas de T1-167, línea 53 en `88ef35c`; confirmado por la revisión de la PR #223, sin duplicarlo en las tareas nuevas). Su línea `Estado` no cambia.
- `plan/decisiones.md`: filas del 2026-12-02 en «Aceptadas por delegación» (cinco de la PR #215, cuatro de la PR #214 y cuatro de la PR #223) y una en «Pendientes de revisar» (cierre o relevamiento anterior a la TdP, para el asesor).
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Revisiones del 2026-12-02 de las PR #201, #202, #203, #204, #214, #215, #219, #221 y #223; regla de delegación de Lorenzo (`plan/decisiones.md`).
- Verificado contra `origin/desarrollo` (`91b15b7`, con la PR #215 integrada): `modulos/red-ferroviaria/src/aplicacion/inventarioDeInicio.ts` (`registrarDiscrepancia`, `cerrarInformeInicial`, `estadoDeLaCorreccion: "propuesta"`), `src/dominio/inventarioDeInicio.ts` (`PROFUNDIDAD_MAXIMA_DE_LA_ENTRADA`, `camposQueLaBaseNoAdmite`, `ESTADOS_DE_LA_CORRECCION`), `db/migraciones/0016-inventario-de-inicio-y-discrepancias.sql`; `plataforma/auditoria/src/comprobar.ts` y `verificar.ts` (`anclarCabeza`); `plataforma/ui/src/logica/plazo.ts` (`formatearDuracion`), `src/componentes/reloj.css`, `RelojDePlazo.tsx` y `reloj-compacto.test.tsx`; `plataforma/ui/src/estilo/tokens.css` (`--interlinea`, `--interlinea-dato`); `modulos/exportacion/src/aplicacion/pedidos.test.ts` (línea 83); `modulos/bienes/src/web/bienes.css` (línea 187) y `src/aplicacion/capa.ts` (línea 54); `apps/web/e2e/`. Para la PR #223 (sin integrar), `origin/tarea/T1-167` (`88ef35c`): `modulos/bienes/src/aplicacion/actaDelInventario.ts` (`subirPdf`, `registrarComunicacionDeLaHuella`, `contraElRegistro`, `contraElAlmacen`, `pruebaDelInventario`), `src/aplicacion/inventarioInicial.ts` (registro `congelar`, `verificarInventarioInicial`), `src/db/esquema.ts` y `db/migraciones/0009-acta-del-inventario-inicial.sql`. Otras ramas abiertas: `origin/tarea/T1-187` (`ba10156`: `historial.ts`, `historial-usos.test.ts`, `SPEC.md`) y `origin/tarea/T1-87` (`481e590`: `LecturaReservada.tsx`, ruta `POST /sucesos/:id/datos-reservados/lecturas`).

## Notas

- Creada el 2026-12-02; `hecha` al integrarse.
- Ya cubiertos, sin tarea nueva: la PR #201 por T1-192 (`lista`: el `sub` fuera de formato da 403 en el caso de uso y el test del 422 comprueba que no registra nada; el código sigue igual en `91b15b7`); la PR #202 por T1-190 (`lista`: tramos cortos legibles, rombos dentro de la tira y `ubicar` sin reusar otro km) y T1-191 (`lista`, `apps/web`: bien fuera de la concesión en la API de prueba); las PR #203 y #204 por T1-191 (reloj por vencer normal y compacto en `/sistema-de-diseno`, medido con axe a 375 y 1280 px en los dos temas) y T1-194 (`hecha`: el test de `vencido=true` ya discrimina la regresión). La PR #221 la cubría en parte T1-193 (la leyenda que parte en renglones); lo que sigue abierto (la cifra en `nowrap` y el interlineado de la leyenda) va en T1-215.
- T1-210 y T1-211 son humanas porque tocan el inventario de inicio y las correcciones del informe inicial, que fijan el escudo del contrato 9.6.7 (datos con efecto legal; T1-71 ya era humana por eso). T1-212 y T1-213 son de `plataforma/auditoria`, siempre humana; T1-213 además depende de T1-187 (humana, PR #214 abierta). T1-214 depende de T1-87 (humana, PR #219 abierta; ADR 0012). T1-215 cambia asserts de un test existente (`reloj-compacto.test.tsx`), autorizado por la sesión de revisión: eso lo integra una persona.
- La revisión de la PR #215 llamó `camposConNulo` a la función que en `origin/desarrollo` se llama `camposQueLaBaseNoAdmite` (`src/dominio/inventarioDeInicio.ts`); T1-211 la cita por su nombre real.
- Corrección de una premisa de la revisión de la PR #214: no hay forma hoy de que un tercero verifique la cadena «con `comprobarRegistro`, auditado y sin contenido». `comprobarRegistro` no llama a `auditar` y devuelve el registro completo (en `coincide`, `huella-distinta` y `cadena-rota`), y dice si una huella candidata coincide: es interno y es un oráculo de huellas. La verificación para terceros es T1-212.
- PR #223 (T1-167, «Lista para integrar» sobre `88ef35c`): los dos medios y los dos bajos de la verificación y de la comunicación van juntos en T1-216 (tocan los mismos archivos); los PDF huérfanos, en T1-217 (bienes) y T1-218 (worker, aparte por la regla de un módulo por tarea). Todas humanas: dependen de T1-167 (humana, PR #223 abierta) y el acta del inventario inicial tiene efecto legal; T1-216 además depende de T1-187 por `historialDelModulo`, y T1-218 de T1-207, que suma el almacén al worker. Ninguna automática depende de ellas. Las citas de T1-216 y T1-217 son contra `origin/tarea/T1-167`: si la PR #223 cambia antes de integrarse, se revisan las líneas.
- No toca código, archivos de control ni `docs/fuentes/`.
