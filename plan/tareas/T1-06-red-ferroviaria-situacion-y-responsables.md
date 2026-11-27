---
id: T1-06
titulo: Red ferroviaria: situación de cada tramo y responsables de mantenimiento y circulación
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-05]
requisitos: [REQ-RED-005, REQ-RED-006]
requiere_humano: false
---

## Objetivo

Registrar la situación vigente de cada tramo (con su historia) y quién mantiene y quién gestiona la circulación en cada km, con el instrumento que lo respalda. Implementa la consulta inversa que pide el ADR 0009 §4 para que la autorización de la plataforma limite a un subcontratista a sus ramales.

## Criterio de aceptación

- Cada tramo tiene una situación vigente con fecha desde, causa y acto; un tramo no operativo solo pasa a «en operación» con la habilitación de la obra registrada; la consulta a una fecha pasada devuelve la que regía; cada cambio publica un evento con el tramo y las situaciones anterior y nueva.
- Cada km concesionado tiene exactamente un responsable de mantenimiento y uno de circulación vigentes (por defecto, el concesionario de la línea), con instrumento y vigencia; asignar un subcontratista exige la autorización del Concedente registrada.
- `ramalesAsignados(conexion, { empresa, fecha })` devuelve la lista de `{ linea, ramal }` que esa empresa mantiene u opera a esa fecha, con la firma exacta del ADR 0009 §4 para que `apps/api` la inyecte sin adaptador (T1-84). Granularidad: ramal.
- El puerto `ConsultasDeRed` crece con `situacion` y `responsables` (campos nuevos, sin romper a los consumidores) y `SPEC.md` lo documenta.
- Pasa REQ-RED-005 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-RED-006 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-84.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §4
- [plan/requisitos/RED.md](../requisitos/RED.md)
- PBCP San Martín anexo 1, p. 24, notas 1 a 6
- Contrato 21.1 y 21.2

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Plan (T1-06): 1) dominio puro con tests: `dominio/situacion.ts` (situaciones, regla de la habilitación de la obra, patrón de vigencia con acto obligatorio) y `dominio/responsables.ts` (asignación con instrumento y autorización del Concedente, superposición por función, km dentro de la concesión, responsable del km, ramales de una empresa); 2) migración `0006-situacion-y-responsables.sql` (tablas inalterables con exclusión por vigencia); 3) casos de uso con auditoría y evento: `cambiarSituacion`, `asignarResponsable`, `darDeBajaResponsable`, y lecturas a una fecha; 4) puerto: `tramo` suma `situacion` y `responsables` (opcionales en la interfaz) y `crearAsignacionesDeRed()` da `ramalesAsignados`; 5) la importación de listados registra la primera situación de cada tramo; 6) SPEC.md y docs/arquitectura.md.
- Hecho: todo lo del plan. Eventos nuevos: `red-ferroviaria.situacion-cambiada`, `red-ferroviaria.responsable-asignado` y `red-ferroviaria.responsable-dado-de-baja` (v1). REQ-RED-005 pasa a `hecho`; REQ-RED-006 queda `en-curso` con sus tests (lo cierra T1-84).
- Decisiones dentro del módulo: el responsable por defecto no se guarda (es el concesionario, `EMPRESA_CONCESIONARIA = "concesionaria"`, configurable con `crearConsultasDeRed({ empresaConcesionaria })` y `crearAsignacionesDeRed(...)`); el instrumento de una asignación es el acto de su cambio (REQ-RED-033). «A la demanda» cuenta como operativa (volver a ella desde no operativa pide obra) y «en traspaso» no cuenta como no operativa: «Interpretación: validar con el asesor». La habilitación de la obra se registra con la situación (obra, acto y fecha); validarla contra el módulo de obras queda para cuando exista su puerto. Un tramo dado de alta por acto de afectación no tiene situación hasta su primer cambio (el puerto devuelve `situacion: null`).
- `situaciones` y `responsables` no tienen clave foránea a `tramos`/`cambios`: con ella el TRUNCATE de esas tablas falla por la referencia antes de llegar al trigger de inalterabilidad, que esperan los tests de T1-02 y T1-03.
- El test de T1-04 que compara la respuesta completa de `ConsultasDeRed.tramo` suma los dos campos nuevos al objeto esperado (sigue siendo `toEqual`, no se aflojó: la respuesta del puerto creció).
- Fuera de alcance: el tope del 30 % y el estado «no vigente» de un subcontrato sin autorización (REQ-RED-031, etapa 2); la autorización por rango de km (ADR 0009 §4).
- Revisión: la sesión no tiene herramienta para lanzar subagentes; la revisión de código y seguridad se hizo en la misma sesión con los roles de `agents/revisor-codigo.md` y `agents/revisor-seguridad.md`.
- Verificación: `DATABASE_URL=postgres://crm:crm@localhost:5432/crm_t1_06 pnpm verificar` en verde, también después de traer `origin/desarrollo` con T1-51 (191 archivos, 1841 tests; límites y trazabilidad ok). Sin pantallas: no corresponde e2e.
