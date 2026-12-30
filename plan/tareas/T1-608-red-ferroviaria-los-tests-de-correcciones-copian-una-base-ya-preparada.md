---
id: T1-608
titulo: Red ferroviaria: los tests de correcciones copian una base ya preparada
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-420]
requisitos: []
requiere_humano: false
---

## Objetivo

La suite pasó los 20 minutos del CI. En `correccionesDeCapas.test.ts` y `particionDeSegmentos.test.ts` cada caso crea su base, corre todas las migraciones y carga la misma red. Con una base preparada una vez por archivo y copiada para cada caso, los dos bajaron de unos 118 a 44 segundos en una máquina local.

## Criterio de aceptación

- `crearEntorno` acepta una plantilla, con la opción que `crearBaseDePrueba` ya tiene. Si la preparación falla, la base de la plantilla se borra igual.
- Mismos casos: igual cantidad, títulos completos idénticos y los mismos asserts. Cada caso sigue con su propia base.
- Tres roturas a propósito en el código de producción las detectan los mismos casos antes y después.
- La nota lleva el tiempo total de la suite completa con la cantidad de procesos del CI: al menos tres vueltas alternadas, con y sin el cambio. Se integra si baja más que la diferencia entre vueltas iguales. Si no, se cierra como «no conviene».
- Los archivos que en la máquina local fallan por el entorno (`cargar.test.ts` y los de `plataforma/archivos`) se ven en verde en el CI de la PR.
- Solo cambian archivos de test. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Notas

- No es sensible. Prioridad media. Condiciones de la sesión de revisión, 2026-12-29.
