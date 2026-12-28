---
id: T1-542
titulo: Archivos: el MinIO de prueba espera antes de probar otro puerto
etapa: 1
modulo: plataforma/archivos
estado: lista
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

`correrEnUnPuertoLibre` (`plataforma/archivos/src/pruebas.ts`) reintenta cinco veces cuando el puerto que eligió Docker está ocupado, pero sin esperar entre un intento y otro. En la PR #543 los cinco se agotaron en unos dos segundos y el CI quedó en rojo por algo ajeno al cambio (corrida 52326078290: 1 archivo de 622).

## Criterio de aceptación

- Entre un intento y otro espera un poco más cada vez, o elige un puerto fuera del rango que usan las conexiones salientes. El tope de intentos sigue, y el tiempo total entra en el plazo de los `beforeAll` que lo llaman.
- Solo reintenta ante «address already in use». Cualquier otro error sale enseguida, tal cual.
- Los tests que ya existen siguen iguales; se suma uno de la espera, sin tardar de verdad. `pnpm verificar` en verde.

## Fuentes

- `docs/automatizacion.md` (el CI en verde es condición para integrar).

## Notas

- Prioridad baja. No cambia nada del producto: es un ayudante de tests.
- Acordada con la sesión de revisión, 2026-12-28.
