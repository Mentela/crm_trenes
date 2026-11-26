---
id: T0-05
titulo: Plazos: feriados, días hábiles y relojes
etapa: 0
modulo: plataforma/plazos
estado: hecha
depende: [T0-01]
requisitos: [REQ-PLA-005]
requiere_humano: false
---

## Objetivo

Paquete `@crm/plazos`, dominio puro: feriados nacionales (Ley 27.399) con trasladables cargables por año, días hábiles administrativos, hábiles bancarios y corridos, y `Reloj` con inicio, plazo, vencimiento, umbral de aviso y estado (en curso, por vencer, vencido, cumplido).

## Criterio de aceptación

- REQ-PLA-005: suma N días hábiles salteando fines de semana y feriados
- REQ-PLA-005: hábiles bancarios usan su propio calendario
- REQ-PLA-005: un reloj de 24 h corridas avisa en el umbral configurado
- Cobertura del dominio ≥ 90%

## Fuentes

- C:/Users/loren/Proyectos/demo_trenes/domain/plazos.ts y C:/Users/loren/Proyectos/demo_trenes/domain/reglas.ts (migrar con sus tests de C:/Users/loren/Proyectos/demo_trenes/domain/dominio.test.ts)
- Contrato 7.4.3; anexo IV 7; fideicomiso (días hábiles bancarios)

## Notas

### Plan (variante autónoma: este archivo es la spec)

Paquete `@crm/plazos` en `plataforma/plazos`, dominio puro (sin base, sin HTTP). Depende solo de `@crm/nucleo` (errores).

1. `src/fechas.ts`: fecha civil `AAAA-MM-DD` en hora argentina (UTC−3 fijo, sin horario de verano desde 2009), sumar días, día de la semana, inicio y fin del día. Migrado de `demo_trenes/domain/fechas.ts`.
2. `src/feriados.ts`: feriados nacionales de la Ley 27.399 (inamovibles, Carnaval y Viernes Santo calculados desde Pascua, trasladables con la regla de la ley) y una `CargaAnual` por año que fija los trasladables que decida el decreto, los puentes turísticos y los inhábiles extra. Migrado de `demo_trenes/domain/feriados.ts`, sin el `Set` global mutable de la demo: la carga se pasa explícita.
3. `src/calendarios.ts`: `Calendario` con `esHabil(fecha)`. Tres: corridos (todos los días), hábiles administrativos (contrato 1.2.1.15, Ley 19.549 art. 1 bis inc. f) y hábiles bancarios (fideicomiso art. 1.1: días hábiles bancarios en CABA), con su propio calendario: suma Jueves Santo, el Día del Bancario (6/11) y los inhábiles bancarios cargados por año.
4. `src/computo.ts`: `sumarDiasHabiles`, `sumarDiasCorridos` (si vence en inhábil pasa al hábil siguiente, contrato 1.2.1.15) y `sumarHoras`. Migrado de `venceEnDiasHabiles` de `demo_trenes/domain/plazos.ts`.
5. `src/reloj.ts`: `RelojDePlazo` (inicio, plazo, vencimiento, umbral de aviso, cumplido) y `evaluarReloj(reloj, ahora)` → en curso, por vencer, vencido o cumplido (con `aTiempo`). Migrado de `evaluarPlazo` de la demo, con el umbral configurable en vez del 25 % fijo.
6. Tests por criterio de aceptación con `REQ-PLA-005` en el título, migrando los de `demo_trenes/domain/dominio.test.ts` (Pascua, trasladables 2026, días hábiles, 5 DH, medianoche argentina, estados del reloj). Cobertura del paquete ≥ 90 %.

Fuera de alcance: `calcularPlazos`, `cumplidoPorEnvios` y todo `reglas.ts` de la demo (derivaciones y hecho relevante) son reglas de sucesos, no de la plataforma: van en la tarea del módulo de sucesos, que usará este paquete para sus relojes. Tampoco la persistencia de las cargas anuales ni el worker que dispara avisos (otras tareas).

### Qué se hizo

- `plataforma/plazos` (`@crm/plazos`, depende solo de `@crm/nucleo`): `fechas.ts`, `feriados.ts`, `calendarios.ts`, `computo.ts`, `reloj.ts`, `errores.ts` (`plazo-invalido`, 422, con el campo). Tests: `feriados.test.ts` y `plazos.test.ts`, 30 casos, los de los criterios con `REQ-PLA-005` en el título. Cobertura del paquete: 100 % de líneas, ramas y funciones.
- Diferencias con la demo: la carga anual reemplaza al `Set` global `diasInhabilesExtra`; el umbral de aviso es configurable (`{ horasAntes }` o `{ fraccionConsumida }`, por defecto 0,75 como el 25 % de la demo); el estado `cumplido` lleva `aTiempo` en lugar de un estado `cumplido_tarde`, para quedar en los cuatro estados de la tarea; los días corridos pasan al hábil siguiente si se les da calendario (contrato 1.2.1.15).
- El tipo se llama `RelojDePlazo` (no `Reloj`) porque `@crm/nucleo` ya exporta `Reloj` para la hora inyectable y un módulo va a importar los dos.
- Revisión propia del diff (no había subagentes revisores disponibles en esta corrida): corregidas la validación tardía de cargas anuales y la unidad de plazo desconocida.
- `pnpm verificar` en verde contra la base `crm_t0_05`. No hay pantallas: no aplica e2e.

### Para validar con una persona

- Calendario bancario: suma Jueves Santo (día no laborable de la Ley 27.399, sin atención bancaria) y el 6 de noviembre (Día del Bancario, convenio colectivo bancario). Conviene confirmarlo con el área legal o el fiduciario; cualquier otro día sin atención se carga por año en `inhabilesBancarios`.
- Güemes (17/06) cuando cae martes queda en martes, como en la demo; si el decreto del año lo mueve, se carga en `trasladables.guemes`.
- Las cargas anuales (decreto de feriados de cada año, comunicaciones del BCRA) no se persisten todavía: el módulo que las administre y el worker que dispare los avisos de los relojes son otras tareas.
