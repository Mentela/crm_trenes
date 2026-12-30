---
id: T2-90
titulo: Datos de prueba: conectar la toma de posesión de tráfico
etapa: 2
modulo: apps/datos-de-prueba
estado: lista
depende: [T2-89]
requisitos: [REQ-TRA-001]
requiere_humano: false
---

## Objetivo

El montaje de los datos de prueba arma los módulos por su cuenta. Sin el puerto, la base de demostración no tiene las rutas de tráfico que sí tiene la API.

## Criterio de aceptación

- `montaje.ts` le pasa a tráfico el mismo puerto que a bienes (test).
- La demostración carga la hora de la toma de posesión de una línea, con datos ficticios y por la ruta pública, con dos personas. Volver a cargar no la duplica (test).
- `pnpm verificar` en verde.

## Fuentes

- ADR 0009 §2

## Notas

- Pedida por la sesión de revisión, 2026-12-30, por delegación, al partir [T2-05](T2-05-trafico-circulaciones-y-toma-de-posesion.md).
