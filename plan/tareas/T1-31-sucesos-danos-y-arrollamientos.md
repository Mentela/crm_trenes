---
id: T1-31
titulo: Sucesos: daños de terceros y arrollamientos con costos de la planilla 04, reconstrucción y eventos
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-24]
requisitos: [REQ-SUC-026, REQ-SUC-027]
requiere_humano: false
---

## Objetivo

Registrar los bienes afectados, los recursos y costos de la planilla /04 y la reconstrucción de un daño por terceros, y el circuito interno de un arrollamiento. Las comunicaciones al registro de la CNRT y a la ART con constancia son T1-73.

## Criterio de aceptación

- Un daño por terceros registra los bienes afectados por ramal y km, los costos por área de la /04 y el estado de la reconstrucción hasta su cierre; al firmarse la planilla se publica el evento de costos del suceso para el ERP.
- Una colisión con persona con conductor identificado publica el evento que abre el seguimiento del conductor (PER, etapa 3) y el historial de arrollamientos por trabajador se consulta desde sus sucesos.
- Rutas con `config.permiso` y OpenAPI.
- Toda ruta que cuelga de un suceso (por su id o por el id de un daño o un arrollamiento) carga el suceso en el caso de uso y llama `exigir(usuario, accion, { tipo: "suceso", id, empresa, linea, ramal })` antes de leer o escribir; los listados filtran en SQL con `filtroDeAlcance`. Test de integración: un usuario de otra empresa y uno de otro ramal reciben 404 al leer o registrar un daño o un arrollamiento de ese suceso, y no ven nada de ese suceso en los listados.
- Deja REQ-SUC-026 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-73.
- Pasa REQ-SUC-027 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- Contrato 9.3.3 a 9.3.5; SO-PE-001 V.1.3.9 y formulario /04
- CCT LF art. 34 y CCT UF (anexo 4 de los PBCP)

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Plan y ejecución (T1-31, agente autónomo):
  1. Dominio puro `modulos/sucesos/src/dominio/danos.ts` (áreas de la planilla /04, tipos de bien, total al centavo en enteros, firma de la planilla, avance de la reconstrucción y `abreArrollamiento`) con su test.
  2. Migración `0013-danos-y-arrollamientos.sql`: `danos_de_terceros` (uno por suceso; firma de la /04 con huella; reconstrucción que solo avanza), `bienes_afectados_del_dano` (ramal y km), `costos_del_dano` (total comprobado por la base) y `arrollamientos_del_suceso` (apunta a la fila reservada del conductor, sin copiar el legajo). Todas sin DELETE/TRUNCATE, con conservación que no se acorta.
  3. Casos de uso `aplicacion/danos.ts` y `aplicacion/arrollamientos.ts`; el alta y la edición del suceso registran el arrollamiento cuando corresponde. Rutas `http/danos.ts` con `config.permiso` (`sucesos.dano-de-terceros`, `sucesos.arrollamiento`) y OpenAPI; evento nuevo `sucesos.planilla-de-costos-firmada` y publicación de `sucesos.arrollamiento-registrado` (legajo en `reservados`). SPEC.md actualizado.
  4. Tests de integración `http/danos.test.ts` contra PostgreSQL real, incluido el 404 a otra empresa y otro ramal en cada ruta y los listados vacíos.
- Decisiones (dentro de lo que ya fija el módulo, sin ADR nuevo): el daño por terceros solo va en un suceso con terceros; el conductor está «identificado» cuando tiene legajo («Interpretación: validar con el asesor»); registrado el arrollamiento, el legajo del conductor de ese suceso no cambia (409); el historial por trabajador es por legajo dentro de la empresa del suceso, filtrado por el alcance y sin exponer el legajo; la /04 la firma un `concesionario` de la empresa del suceso hasta que haya roles funcionales (ADR 0013, Propuesta). El suceso cerrado no impide seguir la reconstrucción.
- REQ-SUC-026 queda `en-curso` (las comunicaciones a la CNRT y a la ART con constancia son T1-73); REQ-SUC-027 pasa a `hecho`.
- Pendiente fuera de alcance: una reclasificación del suceso a «sin terceros» no retira un daño ya registrado (como las órdenes de paso a nivel).
- Verificación: `pnpm verificar` en verde (332 archivos, 3150 tests). Sin pantallas: no aplica e2e.
