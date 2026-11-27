---
id: T1-03
titulo: Red ferroviaria: progresivas normalizadas, descendentes y con versión por acto, y la red a una fecha
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-02]
requisitos: [REQ-RED-003, REQ-RED-033]
requiere_humano: false
---

## Objetivo

Dejar resuelto cómo se leen y cambian las progresivas: normalización de los km de los listados, ramales descendentes y versiones con el acto que las ordena. Fija el patrón de vigencia que usan todas las tareas siguientes del módulo: fecha de vigencia, acto o fundamento, autor, marca de retroactivo y consulta a una fecha.

## Criterio de aceptación

- Una función pura de `dominio/` normaliza km con separador de miles con punto, coma decimal y espacios, sin perder las milésimas, y rechaza los que no son km.
- Un ramal con progresivas descendentes (km desde mayor que km hasta) da las mismas longitudes y búsquedas que uno ascendente.
- Un cambio de progresivas exige acto y fecha, conserva la versión anterior y traduce una ubicación guardada antes del cambio a la versión nueva.
- Todo cambio deja fecha de vigencia, acto o fundamento y autor, y queda en la auditoría; uno retroactivo exige fundamento y queda marcado.
- La consulta de un tramo a una fecha pasada devuelve exactamente lo que regía ese día (test con dos cambios sucesivos).
- Pasa REQ-RED-003 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-RED-033 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-14.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- Técnico 24.1.3, 25.3.7.10 y anexo III (ramal F1 de Belgrano, descendente)
- C:/Users/loren/Proyectos/demo_trenes/domain/km.ts

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Plan (T1-03, autónomo): 1) dominio puro `km.ts` (normalizar km, longitud y búsqueda por rango con progresivas descendentes), `vigencia.ts` (patrón de cambio con vigencia, retroactivo y versión a una fecha) y `progresivas.ts` (validar el cambio y traducir un km entre versiones), con sus tests; 2) migración `0003-cambios-y-versiones-de-tramos.sql` (tabla `cambios` inalterable, `tramo_id` y `cambio_id` en `tramos`, exclusión de versiones por vigencia) con `db/cambios.test.ts`; 3) caso de uso `cambiarProgresivas` y lecturas `tramosALaFecha`, `versionesDelTramo` y `traducirUbicacion` contra la base; 4) evento `red-ferroviaria.progresivas-cambiadas` v1 en `contratos.ts` y `SPEC.md`.
- Hecho: todo lo del plan. REQ-RED-003 pasa a `hecho` (tests en `dominio/km.test.ts`, `dominio/vigencia.test.ts`, `aplicacion/progresivas.test.ts` y `db/cambios.test.ts`); REQ-RED-033 queda `en-curso` con tests que lo nombran (lo cierra T1-14). Ejemplo del patrón anotado en `docs/arquitectura.md`.
- Decisiones dentro del módulo: (a) un texto sin coma con un solo punto y tres cifras detrás de un grupo de una a tres («1.200») se rechaza por ambiguo; con otro largo el punto es decimal. (b) Más de tres decimales se acepta solo si sobran ceros (no se redondea en silencio). (c) «Retroactivo» es que rija desde antes de hoy en Argentina (UTC−3, del `Reloj` inyectado). (d) La traducción entre versiones conserva la fracción del recorrido desde el km desde (corrimiento, inversión o remedición). (e) Las versiones de un tramo comparten `tramo_id` = id de la primera, que sigue siendo el `tramoId` de los eventos; `registrarTramo` no cambia su forma. (f) Las lecturas a una fecha viven en `src/aplicacion/redALaFecha.ts`; T1-04 las puede envolver en el puerto `ConsultasDeRed`.
- Pendiente para otras tareas: exponer el cambio de progresivas por HTTP (T1-15) y en pantalla (T1-16). `plataforma/red` (km de estaciones, puntos fijos) no se toca acá: si un cambio de progresivas tiene que mover también las estaciones del tramo, va en otra tarea.
- Revisión: en esta sesión no había herramienta para lanzar subagentes; se revisó el diff con el rol de `revisor-codigo` (requisitos, correctitud, concurrencia, zona horaria, redondeo, tests y reglas del repo), sin hallazgos críticos ni altos.
- Verificación: `pnpm verificar` en verde (136 archivos de test, 1257 tests; trazabilidad ok). Sin pantallas: no aplica e2e.
