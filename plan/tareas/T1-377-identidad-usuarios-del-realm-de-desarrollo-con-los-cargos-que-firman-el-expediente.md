---
id: T1-377
titulo: Identidad: usuarios del realm de desarrollo con los cargos que firman el expediente de un suceso
etapa: 1
modulo: plataforma/identidad
estado: lista
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Seguimiento de T1-375 (datos de prueba), 2026-12-22. Con los usuarios del realm de desarrollo no se puede completar ningún expediente que lleve firmas. Solo hay dos cargos: `jefe_via_y_obras@belgrano` (`jefe-via-belgrano`) y `responsable_operador` (`responsable-operador`). Todo documento firmado (`DOCUMENTOS_DEL_EXPEDIENTE`, `modulos/sucesos/src/dominio/expediente.ts`) pide al menos uno de los que faltan.

## Criterio de aceptación

- `plataforma/identidad/keycloak/realm-crm.json` suma un usuario por cargo, con rol `concesionario`, para `jefe_transporte`, `jefe_mecanica`, `jefe_up`, `referente_so` y `responsable_concesionario`. Alcanza con la línea Belgrano, donde ya está `jefe-via-belgrano`. Los nombres son genéricos, como los que hay.
- `USUARIOS_CON_CARGO` (`plataforma/identidad/src/pruebas.ts`) suma los mismos, y `realm.test.ts` sigue comparando los dos.
- Ninguno tiene `administracion` ni `datos_reservados`.
- Ningún test existente cambia de título ni de asserts. `pnpm verificar` en verde.

## Fuentes

- SO-PE-001 V.1.6 a V.1.10, V.2.5, V.3.7 y V.5; SO-001 IV.4.5; [ADR 0013](../../docs/adr/0013-cargos-firmantes-como-roles-funcionales.md).

## Notas

- **Humana:** toda tarea de `plataforma/identidad` lo es (T0-30). Es solo el realm de desarrollo.
- Los usa [T1-380](T1-380-datos-de-prueba-la-red-y-un-expediente-completo-y-firmado.md).
