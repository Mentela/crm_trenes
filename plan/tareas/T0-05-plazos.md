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

- (sin notas)
