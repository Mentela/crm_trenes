---
id: T1-495
titulo: Sucesos: prioridad alta: la CNRT ve solo los documentos con un envío registrado
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-474]
requisitos: [REQ-SUC-014, REQ-SUC-018]
requiere_humano: true
---

## Objetivo

Hoy la CNRT ve y baja un documento apenas se emite, aunque nadie registró todavía que se envió (`exigirLectura`, en `documentosALaCnrt.ts`; viene de T1-72). Puede leer un corte que después se descarta. **Tiene que estar antes del primer envío real.**

## Criterio de aceptación

- La CNRT y los demás roles externos ven y bajan solo los documentos con algún envío registrado, también si ese envío se anuló después.
- Un documento emitido y sin envío no figura en sus listados. Pedido por su id, responde igual que uno que no existe.
- El concesionario lo sigue viendo desde que se emite.
- Si un assert existente fija que la CNRT lo ve apenas emitido, se nombra en la PR con el motivo del cambio.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.5.1; REQ-SUC-014 y REQ-SUC-018.

## Notas

- **Sensible, prioridad alta:** cambia qué ve la autoridad.
- Pedida por la sesión de revisión en la PR #505, 2026-12-25.

### Qué se hizo

- La condición está en un solo lugar, `src/aplicacion/documentosEnviados.ts`: ve lo emitido sin enviar el `concesionario` sin otro rol incompatible (`rolesDelConcesionarioValidos`, de `@crm/identidad`). Todos los demás, los roles externos y cualquiera que se agregue, ven solo los documentos con algún envío registrado, también anulado.
- Va en la misma consulta que lee el documento. Uno sin envío y uno que no existe siguen el mismo camino y dan el mismo 404.
- No hay migración. OpenAPI y `SPEC.md`, al día.
- La pantalla le decía a la CNRT «No hay ningún parte emitido». Ahora podría haber uno sin enviar, así que a quien no es del concesionario le dice que no hay ninguno «con un envío registrado».

### Los caminos que se revisaron

| Camino | Qué ve ahora un rol externo |
| --- | --- |
| Listado, con sus páginas y su cursor | Solo los que tienen un envío registrado |
| Detalle, PDF y verificación, por id | El mismo 404 que uno que no existe, con el mismo cuerpo. La consulta de la CNRT se audita antes de buscarlo, igual en los dos casos |
| Registrar un envío | Igual con uno sin envío y con uno inexistente: 403 la CNRT, 404 un subcontratista o un operador |
| Validación, anulación y archivo de un envío | No cambian: si hay un envío, el documento ya se ve |
| Exportación del módulo | Sin su fila en `documentos_a_la_cnrt` ni en `informes_registrados`, que lleva el mismo id y decía que se había emitido |
| Revisión de ubicaciones (`figuraEn`) | No lo cuenta. La alcanza un subcontratista o un operador que ve todas las empresas; la CNRT recibe 403 |
| Estado de situación por id, que lee la misma tabla de informes | Ya respondía 404 a otro tipo de informe: ahora tiene test |
| Expediente de un suceso y exportación completa | No cambian: son del concesionario, y el expediente no lleva estos documentos |
| Parte diario, registro semestral, tablero e indicadores | No cambian: salen de los sucesos y no leen lo emitido |
| Alertas de remisión | No cambian: miran los envíos, no lo emitido |

### Carrera entre el listado y el envío

- Mientras el envío no se confirma, el documento no se ve y la lectura no espera. Confirmado, se ve con su envío. Tiene test con la transacción abierta.
- Los envíos no se borran, así que el documento que entró en una página por tener uno lo conserva cuando después se leen sus envíos.
- El listado sigue ordenado por la hora de emisión. Si se envía un documento viejo mientras alguien recorre las páginas, puede quedar en una que ya pasó: aparece al volver a pedir el listado.

### Queda abierto

- **El evento `sucesos.documento-para-la-cnrt-emitido` sale al emitir, antes del envío.** Si alguien da de alta una suscripción externa con `*`, `sucesos.*` o ese tipo, el webhook lo manda. Lleva el id, la línea, el período, el corte, la huella del PDF y cuántos sucesos tiene; no lleva el contenido. No se cambió. Mientras no se decida, no hay que dar de alta para la CNRT una suscripción con esos filtros.
- `apps/datos-de-prueba` no depende de que se vea antes: emite y lee como concesionario. El parte que deja a propósito sin enviar, el de dos días antes de la carga, ya no lo ve la CNRT de prueba.

### Tests

- **Ningún assert existente cambió.** Los que leen como la CNRT, un subcontratista o un operador lo hacen sobre documentos con un envío.
- Nuevos: `src/http/documentosSinEnvio.test.ts`, por ruta y con `crm_app`, para la CNRT, un subcontratista y un operador con todo el alcance; dos en `revisionDeUbicaciones.test.ts` y uno en `RemisionALaCnrt.test.tsx`. `entorno.test-utils.ts` suma la opción de recibir las consultas auditadas.
- En rojo antes del código: 21. Los otros nuevos fijan lo que no cambia: que la API atiende con `crm_app` y que con un envío, también anulado, el documento se ve.
- Con la base y S3 reales, Node 24 y `--maxWorkers=2`: `modulos/sucesos`, `apps/api` y `apps/worker`, 178 archivos y 2852 tests en verde. `pnpm lint`, tipos, `pnpm limites` y `pnpm trazabilidad`, en verde. Playwright, solo `remision-a-la-cnrt.spec.ts`: 12 en verde. La corrida completa queda para CI.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** la CNRT, los subcontratistas y los operadores ya no ven un parte diario ni un registro semestral apenas se emite. Lo ven y lo bajan desde que alguien del concesionario registra que lo envió, y lo siguen viendo si ese envío se anula. Antes de eso, el sistema les responde como si el documento no existiera, también en la exportación. El concesionario lo ve desde que se emite, como antes. No cambió ningún assert existente.
- **Por qué es sensible:** cambia qué ve la autoridad. Antes podía leer un documento que el concesionario todavía no había presentado y que podía descartar (contrato 7.6.5.1).
- **Qué mirar:** si el concesionario manda el parte y se olvida de registrar el envío, la CNRT no lo encuentra en el sistema. Además, el aviso automático de que se emitió un documento todavía sale a cualquier sistema externo suscripto a ese evento, sin el contenido. ¿Se deja así, sin suscribir a la CNRT, o hay que frenarlo hasta el envío?
- **Si está mal:** se revierte el código y la CNRT vuelve a ver todo lo emitido. No cambia nada de lo guardado. Lo que un externo haya visto antes de este cambio no se puede deshacer.
