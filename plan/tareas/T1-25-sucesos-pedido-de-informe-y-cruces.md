---
id: T1-25
titulo: Sucesos: pedido de informe y descargo, relevamiento del paso a nivel y cierre del cruce irregular
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-24]
requisitos: [REQ-SUC-007, REQ-SUC-032]
requiere_humano: false
---

## Objetivo

Completar el expediente con los pedidos de informe al personal (confidenciales, con su reloj de 48 h por agente) y el circuito del paso a nivel o cruce irregular, que publica el evento del que dependen mantenimiento y red-ferroviaria.

## Criterio de aceptación

- Cada pedido de informe notificado abre un reloj de 48 h por agente que se cumple al recibir el descargo firmado; pedido y descargo quedan con su huella y son reservados (confidenciales). Se pueden cargar, pero **ninguna ruta de esta tarea los devuelve** a ningún rol (tampoco al concesionario): viven en tablas propias marcadas `reservado` en la migración (T1-56 las deja fuera de las exportaciones) y las rutas de consulta y los listados no las leen. Test: un concesionario, un subcontratista, un operador y la CNRT dentro del alcance no reciben esos campos por ninguna ruta. Las rutas devuelven solo el estado del reloj de cada agente. Su lectura auditada es T1-87. La auditoría de lo reservado guarda solo el id del registro, o una huella HMAC con una clave del servidor que nunca se exporta; nunca el valor ni un SHA-256 simple de un dato chico (un DNI o un nombre se recuperan probando candidatos). El SHA-256 simple queda para los archivos. Test que lee la fila de `auditoria.registro` y no encuentra ni el dato ni su SHA-256. Una ruta devuelve, por suceso, solo cuántos pedidos y descargos hay (la usa T1-37).
- Un accidente en un paso a nivel o cruce irregular publica el evento de orden de relevamiento (o de cierre); el expediente no se presenta sin el relevamiento adjunto.
- El cierre de un cruce irregular exige la constancia de escribano y publica `sucesos.cruce_irregular_cerrado` con ramal, km, fecha y referencia al PaN si la hay, con la forma documentada en `SPEC.md`.
- Toda ruta que cuelga de un suceso (por su id o por el id de un pedido de informe o un descargo) carga el suceso en el caso de uso y llama `exigir(usuario, accion, { tipo: "suceso", id, empresa, linea, ramal })` antes de leer o escribir; los listados filtran en SQL con `filtroDeAlcance`. Test de integración: un usuario de otra empresa y uno de otro ramal reciben 404 al leer o registrar un pedido de informe o un descargo, y no ven nada de ese suceso en los listados.
- Deja REQ-SUC-007 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-87 (la lectura por roles autorizados).
- Pasa REQ-SUC-032 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-20), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- SO-PE-001 V.1.11, V.3.3.2 a V.3.3.4, V.3.4 a V.3.7 y formularios /06 y /07

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): pedidos y descargos no salen por ninguna ruta automática; su lectura queda en T1-87.
- Ajustada por la tercera revisión de la PR #40 (sesión principal): la auditoría no copia el valor, ruta de conteos para T1-37 y REQ-SUC-007 lo cierra T1-87.
- Ajustada por la cuarta revisión de la PR #40 (sesión principal): la auditoría de lo reservado no guarda un SHA-256 simple del valor (reversible por fuerza bruta).
- Plan (T1-25): 1) dominio puro con tests (`dominio/pedidoDeInforme.ts`: agente identificado, notificación entre el suceso y ahora, descargo firmado después de notificado y recibido después de firmado, huellas canónicas; `dominio/pasoANivel.ts`: órdenes de relevamiento y de cierre, validación del cierre; `relojDePedidoDeInforme` exportado de `dominio/relojes.ts`); 2) migración `0008-pedidos-de-informe-y-cruces.sql`; 3) casos de uso; 4) rutas con `config.permiso` y OpenAPI; 5) tests de integración por criterio; 6) SPEC.md y `docs/arquitectura.md`.
- Hecho (T1-25): migración `0008-pedidos-de-informe-y-cruces.sql` con seis tablas inalterables (sin DELETE ni UPDATE salvo extender la conservación): `pedidos_de_informe` y `descargos_de_pedido` (solo ids y horas) y `pedidos_de_informe_reservados` y `descargos_reservados` (agente, contenido y huella SHA-256, con el comentario `reservado`), `ordenes_de_paso_del_suceso` (una por suceso y orden) y `cierres_de_cruce_del_suceso` (uno por suceso, con la constancia de escribano del expediente por clave foránea compuesta). Casos de uso en `aplicacion/pedidosDeInforme.ts` y `aplicacion/pasoANivel.ts`; la carga y autorización del suceso pasó de `aplicacion/expediente.ts` a `aplicacion/delSuceso.ts` para compartirla sin import circular. Nueve rutas en `http/pedidosYPaso.ts` (`sucesos.pedido-de-informe` y `sucesos.paso-a-nivel`). Eventos nuevos (SPEC.md): `sucesos.pedido-de-informe-notificado`, `sucesos.descargo-recibido` y `sucesos.orden-de-paso-a-nivel-emitida`; `sucesos.cruce-irregular-cerrado` se publica con la forma documentada y `actaDeCierre` = id de la constancia de escribano.
- Decisiones: cada pedido es por un agente y abre su reloj `pedido_de_informe:<id>`; la edición del suceso lo recalcula con los demás (antes lo habría descartado). Las rutas, el reloj, los conteos y los listados leen solo las tablas públicas; las reservadas solo se escriben. La auditoría guarda ids y horas con `reservado: true`. Las órdenes se emiten al alta, a la edición del suceso y al abrir o editar el expediente, si es un accidente en el paso (subtipo `paso_nivel` o `pasoANivel`); el cruce irregular abre relevamiento y cierre; una reclasificación posterior no retira una orden emitida. El cierre exige el expediente abierto con `cruce_irregular` (409 sin expediente, 422 si no), la constancia de escribano completa (422 `constancia-faltante`) y una fecha entre el suceso y ahora. Que el expediente no se presente sin el relevamiento ya lo exigía `requisitosDelExpediente` (T1-24); acá se prueba por la ruta.
- Requisitos: REQ-SUC-032 pasa a `hecho`; REQ-SUC-007 queda `en-curso` (lo cierra T1-87). Tests: `dominio/pedidoDeInforme.test.ts`, `dominio/pasoANivel.test.ts`, `db/pedidosYCruces.test.ts`, `http/pedidosDeInforme.test.ts` y `http/pasoANivel.test.ts`; `http/plugin.test.ts` suma las rutas nuevas a su inventario.
- Sin pantallas (las hacen T1-37 y T1-39), así que no hay e2e. La revisión se hizo en esta sesión con los criterios de `revisor-codigo` y `revisor-seguridad` (la sesión no tiene herramienta para lanzar subagentes).
