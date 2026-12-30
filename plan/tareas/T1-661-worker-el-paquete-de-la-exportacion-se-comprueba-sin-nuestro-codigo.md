---
id: T1-661
titulo: Worker: el paquete de la exportación se comprueba sin nuestro código
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-653]
requisitos: []
requiere_humano: true
---

## Objetivo

Quien recibe la exportación completa tiene que poder comprobar que llegó entera sin usar nuestro programa. Hoy las huellas están en los manifiestos del paquete, en un formato nuestro, y no hay un comando para compararlas. **Va antes de la primera entrega real.**

## Criterio de aceptación

- El paquete lleva un archivo de huellas SHA-256 en el formato común, que se comprueba con `sha256sum -c`. Cubre todos los archivos del paquete, también los adjuntos y los manifiestos, salvo ese mismo archivo. Si algo de hoy ya sirve para esto, alcanza con documentarlo y probarlo.
- El test arma un paquete de verdad y corre `sha256sum -c` sobre lo que se descomprimió: pasa entero, y falla si se cambia o se saca un archivo. Otro comprueba que no sobre ninguno sin huella.
- Los nombres con espacios, acentos o caracteres raros se comprueban bien (test).
- En una exportación sin los reservados, las huellas nuevas no dejan probar un valor que no salió (test).
- El `LEEME` del paquete, o lo que haga de guía, dice en castellano cómo comprobarlo y **cómo se sabe que ese archivo no lo cambiaron:** la huella del paquete entero, que ya se guarda en el pedido, va en el acta de entrega.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Técnico 9.2.6; ADR 0015
- `apps/worker/src/exportacion/empaquetado.ts` y `exportacionCompleta.ts`; `plataforma/db/src/exportacion.ts` (`verificarExportacion`)

## Notas

- **Sensible, prioridad media, antes de la primera entrega real.** Al cerrarla lleva la sección «Para la revisión final»: tema 7 (Exportación completa).
- `sha256sum` no viene en Windows: la guía dice también cómo hacerlo ahí con lo que trae el sistema.
- Pedida por la sesión de revisión al leer la PR #655, 2026-12-30.
