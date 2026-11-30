---
id: T1-114
titulo: Ambiente: las pantallas muestran el motivo de rol reservado no habilitado
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-113]
requisitos: []
requiere_humano: false
---

## Objetivo

Que `modulos/ambiente/src/web/comun.tsx` traduzca el motivo `rol-reservado-no-habilitado` que distingue T1-113, en lugar de mostrar el mensaje genérico.

## Criterio de aceptación

- Ante ese motivo, la pantalla de ambiente muestra el aviso de asignación de roles. Test de componente.

## Fuentes

- Revisión de la PR #126 (sesión de revisión); T1-113.

## Notas

- Creada por T1-104 (2026-11-30).
