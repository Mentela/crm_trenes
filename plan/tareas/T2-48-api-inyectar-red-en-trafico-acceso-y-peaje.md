---
id: T2-48
titulo: API: inyectar ConsultasDeRed en tráfico, acceso y peaje
etapa: 2
modulo: apps/api
estado: lista
depende: [T2-08, T2-09, T2-30, T2-118]
requisitos: []
requiere_humano: false
---

## Objetivo

Completar en `apps/api/src/composicion.ts` (ADR 0009 §2) la inyección de `crearConsultasDeRed()` en las fábricas de tráfico, acceso y peaje, que lo piden desde T2-09, T2-08 y T2-30.

## Criterio de aceptación

- `composicion.ts` pasa la implementación del puerto a las fábricas de los tres plugins; ningún módulo recibe la implementación de otro salvo por el puerto inyectado (revisión de imports).
- Un test compara lo que contestan la red real y la red en memoria de los tests de tráfico (`redEnMemoria`) ante los mismos datos: si se separan, falla.
- Test de arranque: un caso de uso de cada módulo que usa el puerto responde con datos de la red (ya no con el error de puerto faltante), toda ruta declara `config.permiso` y el OpenAPI incluye las rutas nuevas.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2
- `apps/api/src/composicion.ts`

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada el 2026-12-31 por [T2-116](T2-116-plan-seguimientos-de-las-pr-662-671-y-676.md): suma la comparación con la red en memoria y espera a [T2-118](T2-118-trafico-corregir-un-horario-mal-cargado-y-ajustes-de-los-surcos.md) (revisión de la PR #662).
