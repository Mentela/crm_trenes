---
id: T1-35
titulo: Sucesos: indicadores, recurrencia por km y paso a nivel, y exposición de referencia
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-10, T1-34]
requisitos: [REQ-SUC-035, REQ-SUC-036]
requiere_humano: false
---

## Objetivo

Indicadores del módulo y marca de recurrencia, usando los PaN cercanos del puerto `ConsultasDeRed` (método agregado en T1-10), y la exposición de referencia de los relojes vencidos en el tablero.

## Criterio de aceptación

- Los indicadores cuentan sucesos por tipo, gravedad, línea, ramal y período.
- Un suceso en un km o paso a nivel con sucesos en los 12 meses anteriores queda marcado recurrente con sus antecedentes (test con la implementación en memoria del puerto).
- Cada reloj vencido muestra la multa de referencia en UP y en US$ con el escenario de peaje elegido; cambiar el escenario recalcula los US$ y no las UP.
- Los indicadores y la recurrencia cuentan solo los sucesos dentro del alcance de quien consulta (`filtroDeAlcance` en SQL), con un test donde un usuario de otro ramal no ve los conteos ni los antecedentes ajenos.
- Pasa REQ-SUC-035 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-036 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-19), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/domain/penalidades.ts
- SO-PE-001 V.1.12, V.2.1, V.2.6 y V.3.3.7; anexo IV 3

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).

### Plan (T1-35)

1. Dominio puro con tests: `dominio/indicadores.ts` (suma por clase, categoría, tipología, gravedad, línea, ramal y mes del período), `dominio/recurrencia.ts` (ventana de 12 meses, mismo km entero, mismo paso a nivel) y en `dominio/exposicion.ts` la exposición de un reloj guardado (`MULTA_DEL_RELOJ` por tipo, comparada con `relojesDelSuceso`) y el escenario por omisión.
2. Casos de uso de lectura en `aplicacion/indicadores.ts` (`indicadoresDelPeriodo`, `recurrenciaDelSuceso`) con `filtroDeAlcance` en SQL y el puerto `ConsultasDeRed.pasosANivelCercanos` a la fecha del suceso; el tablero suma la exposición con `?escenario=`.
3. Rutas `GET /sucesos/indicadores`, `GET /sucesos/:id/recurrencia` y `GET /sucesos/escenarios-de-peaje`, con esquemas y tests de integración contra la base real; la red en memoria suma los pasos a nivel.
4. SPEC.md, arquitectura y requisitos.

### Hecho (T1-35)

- Indicadores (`GET /sucesos/indicadores?desde=&hasta=&linea=&ramal=`): cuentan los sucesos del período por la fecha en Argentina que el usuario ve, con todas las clases, categorías y gravedades del catálogo y todos los meses (cero donde no hay); período al revés o de más de 120 meses, 422.
- Recurrencia (`GET /sucesos/:id/recurrencia`): antecedentes del mismo ramal en los 12 meses anteriores, visibles para el usuario, por `km` (km entero de la progresiva) o `paso_a_nivel` (el paso de la red más cercano, a 100 m o menos, si el suceso fue en un paso a nivel; un cruce irregular no cuenta). Sin el método opcional del puerto, solo cuenta el km.
- Exposición de referencia en el tablero: cada reloj vencido o cumplido tarde con multa propia lleva `exposicion` (UP y US$, `exigible: false`) con `?escenario=` o, sin él, el tope de la línea del suceso; la página trae el escenario y la advertencia «Interpretación: validar con el asesor». `GET /sucesos/escenarios-de-peaje` publica los escenarios.
- Decisiones (lecturas propias a validar con Seguridad Operacional, sin ADR porque no cambian la arquitectura): «mismo km» = km entero; tolerancia del paso 100 m; la recurrencia se calcula al leer, no se guarda; el escenario por omisión es el tope de la línea (no subestima la exposición).
- Verificación: `pnpm verificar` en verde (342 archivos, 3216 tests; trazabilidad ok). Sin pantallas (la del tablero es T1-38): no aplica e2e.
- Revisión: en esta sesión no hay herramienta para lanzar subagentes; la revisión con los criterios de `revisor-codigo` y `revisor-seguridad` la hizo el mismo agente sobre el diff (alcance en SQL en indicadores y antecedentes, 404 del suceso ajeno, entradas validadas con esquema, sin escrituras), sin hallazgos graves.
- REQ-SUC-035 y REQ-SUC-036 pasan a hecho.
