---
id: T1-58
titulo: Peaje: esqueleto y SPEC.md, peaje máximo por línea con historial, causa y vigencia, y UP a una fecha
etapa: 1
modulo: modulos/peaje
estado: hecha
depende: []
requisitos: [REQ-PEA-001]
requiere_humano: false
---

## Objetivo

Crear `modulos/peaje` con el peaje máximo vigente de cada línea, su historial y su causa, y el valor de la UP a una fecha. REQ-PEA-002 es de la etapa 2.

## Criterio de aceptación

- Crea `modulos/peaje` con `package.json` (`@crm/peaje`, script `typecheck`), `SPEC.md` y las carpetas `src/dominio`, `src/aplicacion`, `src/http`, `src/db` y `src/contratos.ts`. El `SPEC.md` lista los eventos que publica el módulo con su nombre, versión y forma (los suscriptores de otros módulos los validan por nombre con su propio esquema, ADR 0009 §3).
- Exporta desde `src/http/index.ts` una fábrica que devuelve el plugin de Fastify del módulo (sin rutas todavía o con las de esta tarea) y desde `src/worker.ts` las listas `suscriptores` y `tareas` (vacías si todavía no hay), para que `apps/api` y `apps/worker` lo monten una sola vez y las tareas siguientes solo sumen.
- La migración del esquema rechaza el DELETE en las tablas de registros (trigger) y cada registro lleva su fecha de conservación cuando el requisito la pide.
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2).
- El peaje máximo inicial se registra con el acto de adjudicación en US$ por TKM con 5 decimales y se rechaza fuera del piso y el tope del art. 7 del PBCP de la línea.
- Cada valor posterior es un registro nuevo con vigencia, causa (actualización anual, suba por OO, recomposición, incremento temporal de tramo, ramal C-14), acto y, en la recomposición, su componente discriminado.
- Para una línea, un tramo y una fecha se obtiene un único peaje máximo vigente; la UP a una fecha es 100 veces ese valor.
- Cada cambio publica un evento documentado en `SPEC.md`; rutas con `config.permiso` y OpenAPI. Leer filtra en SQL con `filtroDeAlcance` y registrar un valor llama `exigir(usuario, "escribir", { tipo, empresa, linea })` sobre la línea; test de integración con un usuario de otra empresa que no puede registrar un valor. **Separación de funciones:** registrar un valor exige además, en el caso de uso, el rol `concesionario` en `usuario.roles`; un operador o un subcontratista con la línea en su alcance recibe 403 (test).
- Pasa REQ-PEA-001 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/PEA.md](../requisitos/PEA.md)
- PBCG 2.1.1.108 a 2.1.1.110, 3.2.6 y 10.4; circular 3, consulta 51; PBCP de cada línea, art. 7; contrato 13; anexo IV 3

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la tercera revisión de la PR #40 (sesión principal): separación de funciones (hallazgo: un operador podía registrar el peaje máximo).
- Plan (2026-11-27, agente autónomo): 1) dominio puro con tests (`dominio/peajeMaximo.ts`: montos en cienmilésimos, piso y tope del PBCP, causas, secuencia, vigente, UP); 2) migraciones con inalterabilidad y su test contra base efímera; 3) casos de uso con auditoría, outbox, `exigir` y separación de funciones; 4) rutas con `config.permiso`, OpenAPI y test de integración con varios usuarios; 5) `SPEC.md`, `contratos.ts` con su test y `worker.ts`; 6) `pnpm verificar`.
- Hecho (2026-11-27): `modulos/peaje` con `SPEC.md`, `contratos.ts` (evento `peaje.peaje-maximo-registrado` v1), `http/index.ts` (`crearPluginDePeaje({ db })`: historial paginado, alta, vigente por línea, tramo y fecha, un valor por id y UP a una fecha), `worker.ts` (listas vacías) y migraciones `0001-inalterabilidad.sql` y `0002-peaje-maximo.sql`. REQ-PEA-001 pasa a hecho. Sin pantallas.
- Decisiones propias: (a) un tramo es `ramal` + `kmDesde` inclusive + `kmHasta` exclusive, y sus incrementos (`incremento_temporal_tramo`, `ramal_c14`) llevan `vigenteHasta` obligatorio; un valor de la línea rige hasta el siguiente; (b) el historial no se reescribe hacia atrás: un valor de la línea empieza después del último; (c) el piso y el tope del art. 7 solo limitan la adjudicación; (d) la UP sale del valor de la línea: los incrementos de tramo no la mueven; (e) la empresa de cada valor es la de la adjudicación de la línea, así `exigir` frena a un usuario de otra empresa (404); el rol `concesionario` se exige antes de mirar el recurso, por eso el operador y el subcontratista reciben 403; (f) el aumento del C-14 se ata a la línea Belgrano, no a un id de ramal (la red todavía no fija los ids); (g) sin `conservar_hasta`: REQ-PEA-001 no lo pide y los valores no se borran nunca; (h) un usuario con los ramales restringidos no ve los valores de toda la línea (no tienen ramal), con la misma semántica de `exigir`.
- Pendiente fuera del alcance (otro módulo o archivo de control): montar `crearPluginDePeaje` en `apps/api/src/registro.ts` y `suscriptores`/`tareas` en `apps/worker/src/registro.ts`; SUC (`modulos/sucesos/src/dominio/penalidades.ts`) puede leer la UP del evento `peaje.peaje-maximo-registrado` en lugar de sus escenarios fijos.
- Riesgo anotado: la primera adjudicación de una línea la puede registrar cualquier usuario con rol `concesionario` y la línea en su alcance; la limita el alcance que asigna Keycloak.
- Revisión: no hubo herramienta para lanzar subagentes revisores en esta sesión; se hizo una revisión propia con los criterios de `revisor-codigo` y `revisor-seguridad` (ver la PR).
