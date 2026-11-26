---
id: T0-09
titulo: Informes: plantillas versionadas a PDF reproducible
etapa: 0
modulo: plataforma/informes
estado: lista
depende: [T0-08]
requisitos: [REQ-PLA-009]
requiere_humano: false
---

## Objetivo

Paquete `@crm/informes`: plantilla versionada (HTML + datos tipados) → PDF generado en el servidor, guardado en archivos con su huella, versión de plantilla y fecha de corte. Si elegir el motor de PDF cambia la arquitectura, abrir ADR `Propuesta` y bloquear.

## Criterio de aceptación

- REQ-PLA-009: misma plantilla, versión y datos → mismo PDF (misma huella)
- REQ-PLA-009: el PDF guarda versión de plantilla y corte en sus metadatos
- Plantilla de ejemplo: parte diario de la demo

## Fuentes

- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/plantillas.ts y C:/Users/loren/Proyectos/demo_trenes/web/src/paginas/ParteDiario.tsx

## Notas

- (sin notas)
