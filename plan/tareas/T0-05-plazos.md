---
id: T0-05
titulo: Plazos: feriados, días hábiles y relojes
etapa: 0
modulo: plataforma/plazos
estado: lista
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
2. `src/feriados.ts`: feriados nacionales de la Ley 27.399 (inamovibles, Carnaval y Viernes Santo calculados desde Pascua, trasladables con la regla del art. 6) y una `CargaAnual` por año que fija los trasladables que decida el decreto, los puentes turísticos (art. 7) y los inhábiles extra. Migrado de `demo_trenes/domain/feriados.ts`, sin el `Set` global mutable de la demo: la carga se pasa explícita.
3. `src/calendarios.ts`: `Calendario` con `esHabil(fecha)`. Tres: corridos (todos los días), hábiles administrativos (contrato 1.2.1.15, Ley 19.549 art. 1 bis inc. f) y hábiles bancarios (fideicomiso art. 1.1: días hábiles bancarios en CABA), con su propio calendario: suma Jueves Santo, el Día del Bancario (6/11) y los inhábiles bancarios cargados por año.
4. `src/computo.ts`: `sumarDiasHabiles`, `sumarDiasCorridos` (si vence en inhábil pasa al hábil siguiente, contrato 1.2.1.15) y `sumarHoras`. Migrado de `venceEnDiasHabiles` de `demo_trenes/domain/plazos.ts`.
5. `src/reloj.ts`: `RelojDePlazo` (inicio, plazo, vencimiento, umbral de aviso, cumplido) y `evaluarReloj(reloj, ahora)` → en curso, por vencer, vencido o cumplido (con `aTiempo`). Migrado de `evaluarPlazo` de la demo, con el umbral configurable en vez del 25 % fijo.
6. Tests por criterio de aceptación con `REQ-PLA-005` en el título, migrando los de `demo_trenes/domain/dominio.test.ts` (Pascua, trasladables 2026, días hábiles, 5 DH, medianoche argentina, estados del reloj). Cobertura del paquete ≥ 90 %.

Fuera de alcance: `calcularPlazos`, `cumplidoPorEnvios` y todo `reglas.ts` de la demo (derivaciones y hecho relevante) son reglas de sucesos, no de la plataforma: van en la tarea del módulo de sucesos, que usará este paquete para sus relojes. Tampoco la persistencia de las cargas anuales ni el worker que dispara avisos (otras tareas).
