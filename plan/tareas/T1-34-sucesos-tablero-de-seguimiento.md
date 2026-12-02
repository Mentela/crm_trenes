---
id: T1-34
titulo: Sucesos: tablero de seguimiento con relojes y estado de situación por línea
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-24, T1-27, T1-28]
requisitos: [REQ-SUC-034]
requiere_humano: false
---

## Objetivo

Consulta y rutas del tablero de sucesos abiertos con todos sus relojes, y el informe de estado de situación de una línea con fecha de corte sobre `@crm/informes`.

## Criterio de aceptación

- El tablero lista los sucesos abiertos con sus relojes en estado (en curso, por vencer, vencido, cumplido, cumplido tarde), ordenados por el vencimiento más próximo y filtrados por el alcance del usuario.
- El estado de situación de una línea se emite con fecha de corte y regenerarlo con el mismo corte da el mismo contenido.
- El filtro por alcance va en SQL con `filtroDeAlcance` (empresa, línea y ramal del suceso), con un test de integración donde un usuario de otra empresa no ve sus sucesos ni su estado de situación.
- Pasa REQ-SUC-034 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/reportes.ts
- `plataforma/informes`
- SO-PE-001 V.7; SO-001 IV.4.8

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Plan (T1-34, variante autónoma de delta4c-dev:feature): (1) regla pura que evalúa a un instante los relojes guardados en `relojes_del_suceso` con el mismo umbral que `relojesDelSuceso` y arma el estado de situación al corte; (2) plantilla `estado-de-situacion-de-sucesos` v1 sobre `@crm/informes` con huella fija; (3) casos de uso y rutas del tablero y del estado de situación con el alcance en SQL; (4) tests de integración contra PostgreSQL y MinIO reales.
- Hecho: `src/dominio/tablero.ts` (`estadoDelRelojGuardado`, `estadoDeSituacion`, `NOMBRES_DE_RELOJ`), `src/dominio/plantillaDeEstadoDeSituacion.ts`, `src/aplicacion/tablero.ts` y `src/http/tablero.ts` con `esquemasDelTablero.ts`. Rutas: `GET /sucesos/tablero` (abiertos, por el vencimiento más próximo de un reloj pendiente, cursor opaco), `GET /sucesos/estado-de-situacion?linea=&corte=&empresa=` (datos al corte), `POST /sucesos/estado-de-situacion` (emite el PDF; 201, o 200 con `nuevo: false` si ya estaba), `GET /sucesos/estado-de-situacion/:id` y `/:id/pdf`. El estado de situación exige ver la línea entera (un subcontratista de un ramal o otra empresa: 404), no acepta un corte futuro (422) y solo cuenta lo ocurrido, cumplido o descartado hasta el corte; la emisión nueva se audita (`sucesos.estado-de-situacion/<id>`). `@crm/informes` pasa a ser dependencia del módulo y el entorno de los tests migra también el esquema `informes`. SPEC.md documenta las rutas; `docs/arquitectura.md` suma el ejemplo.
- Límites conocidos: el corte toma las horas de los hechos (suceso, cumplimiento, descarte, cierre), no la de su carga: una corrección cargada después con una hora anterior al corte (o la edición de un dato del suceso) cambia el contenido y sale como otro informe; lo ya emitido se regenera igual desde sus datos guardados (`verificar` de `@crm/informes`). Los relojes de aseguradora y fuerza mayor todavía no se guardan en `relojes_del_suceso`, así que el tablero no los muestra.
- Fuera del módulo, para otra tarea: `apps/api/src/registro.ts` no le pasa `almacen` al plugin de sucesos (la emisión y la lectura de un emitido responden 503 hasta que se lo pase), y `plataforma/informes` no otorga permisos sobre `informes.emitidos` a `crm_app` (ADR 0011), así que con la credencial de la aplicación la emisión fallaría. Ninguna instrucción encontrada en los datos de la tarea, las fuentes o el código.
- Revisión: la herramienta de subagentes no estaba disponible en esta sesión; la revisión de código y de seguridad se hizo siguiendo los roles de `agents/revisor-codigo.md` y `agents/revisor-seguridad.md` sobre el rango de la tarea. Corregido: un cursor armado a mano con una fecha que la base no entiende daba 500 (ahora 400) y el orden del informe usaba `localeCompare` (ahora por código de carácter, sin Intl).
