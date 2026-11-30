---
id: T1-40
titulo: Sucesos: pantallas del parte diario, el registro semestral y el plan de respuesta
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-33, T1-36]
requisitos: []
requiere_humano: false
---

## Objetivo

Pantallas de consulta del parte del día, del registro del semestre y del plan de respuesta con simulacros y capacitaciones, migradas de la demo sobre `@crm/ui`.

## Criterio de aceptación

- Usa los componentes, tokens y el cliente `pedir` de `@crm/ui` (nunca `apps/web`); se diseña y pule con la skill `impeccable` y `/delta4c-dev:ui`, con `apps/web/PRODUCT.md` y `apps/web/DESIGN.md` como contexto.
- Tests de componentes (`// @vitest-environment jsdom`) que cubren cargando, vacío, error y éxito, el recorrido con teclado y los roles y nombres ARIA; funciona a 375 y 1280 px.
- Exporta sus páginas como descriptores (`DescriptorDePagina`: ruta, tramo del breadcrumb, ancho, permiso y componente diferido) desde `src/web/index.ts`. Montarlas en `apps/web` y el e2e son otra tarea.
- El envío con constancia no está en esta tarea (T1-72): la pantalla muestra el contenido y el estado del reloj.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- C:/Users/loren/Proyectos/demo_trenes/web/src/paginas/ParteDiario.tsx
- C:/Users/loren/Proyectos/demo_trenes/web/src/paginas/Registro.tsx
- C:/Users/loren/Proyectos/demo_trenes/web/src/paginas/PlanRespuesta.tsx

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Plan (T1-40, modo autónomo): (1) un modelo puro `src/web/informes.ts` con los tipos de las rutas, las rutas, el reloj del parte (D+1) y del registro (desde el cierre del semestre) y los textos; (2) las tres páginas sobre `@crm/ui` con tests de componentes (cargando, vacío, error con reintento y sin permiso, éxito, teclado y ARIA); (3) los descriptores en `src/web/index.ts`; (4) revisión y verificación.
- La demo (`C:/Users/loren/Proyectos/demo_trenes`) no está accesible desde el entorno de la corrida: las pantallas se armaron con las rutas de T1-36 y del plan, `apps/web/DESIGN.md` y las pantallas ya migradas del módulo (tablero, detalle y expediente) como referencia.
- Hecho:
  - `GET /api/sucesos/registro-semestral/semestres` (nuevo, en el módulo): los semestres de la TdP a hoy, el más reciente primero, con `cerrado`. La pantalla necesita elegir el semestre y la TdP solo la conoce la configuración del servidor. Dominio `semestresHasta` con test; ruta con test de integración contra la base (REQ-SUC-014).
  - `ParteDiario.tsx` (`/parte-diario`, completo, leer): día con «Día anterior», campo de fecha (máximo hoy, hora oficial) y «Día siguiente»; novedades del día, anteriores abiertas, ampliaciones y cortes de vía; reloj de remisión del parte que corre durante D+1 (SO-PE-001 V.1.5 y V.1.12), o el aviso de cuándo empieza si es el parte de hoy. Pide por la línea elegida en la barra; el 422 de «demasiados sucesos» se muestra con su detalle.
  - `RegistroSemestral.tsx` (`/registro-semestral`, completo, leer): arranca en el último semestre cerrado; los siete campos de cada suceso, la fecha de corte (la hora en que se abre la página), la huella SHA-256 y el reloj de remisión (técnico 8.4.1; contrato 7.6.5.1); del semestre en curso dice desde cuándo corre.
  - `PlanDeRespuesta.tsx` (`/plan-de-respuesta`, lectura, leer): PRE vigente (propio o anexo 1), relojes anuales de revisión y simulacro con su norma, cambios significativos sin atender, simulacros, capacitación por año con el personal que falta y versiones. Cada sección carga y falla por su cuenta.
  - Ningún reloj se da por cumplido: el envío con constancia es de T1-72. Montarlas en `apps/web` y su e2e a 375 y 1280 px son otra tarea (ADR 0010); no se tocó `apps/web`.
  - REQ-SUC-014 y REQ-SUC-018 siguen `en-curso` (les falta el envío de T1-72); REQ-SUC-019 a 022 ya estaban `hecho`.
