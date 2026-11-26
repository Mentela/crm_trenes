---
id: T1-58
titulo: Peaje: esqueleto y SPEC.md, peaje máximo por línea con historial, causa y vigencia, y UP a una fecha
etapa: 1
modulo: modulos/peaje
estado: lista
depende: []
requisitos: [REQ-PEA-001]
requiere_humano: false
---

## Objetivo

Crear `modulos/peaje` con el peaje máximo vigente de cada línea, su historial y su causa, y el valor de la UP a una fecha. REQ-PEA-002 es de la etapa 2.

## Criterio de aceptación

- Crea `modulos/peaje` con `package.json` (`@crm/peaje`, script `typecheck`), `SPEC.md` y las carpetas `src/dominio`, `src/aplicacion`, `src/http`, `src/db` y `src/contratos.ts`. El `SPEC.md` lista los eventos que publica el módulo con su nombre, versión y forma (los suscriptores de otros módulos los validan por nombre con su propio esquema, ADR 0009 §3).
- Exporta desde `src/http/index.ts` una fábrica que devuelve el plugin de Fastify del módulo (sin rutas todavía o con las de esta tarea) y desde `src/worker.ts` las listas `suscriptores` y `tareas` (vacías si todavía no hay), para que `apps/api` y `apps/worker` lo monten una sola vez y las tareas siguientes solo sumen.
- La migración del esquema rechaza el DELETE en las tablas de registros (trigger) y cada registro lleva su fecha de conservación cuando el requisito la pide.
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2).
- El peaje máximo inicial se registra con el acto de adjudicación en US$ por TKM con 5 decimales y se rechaza fuera del piso y el tope del art. 7 del PBCP de la línea.
- Cada valor posterior es un registro nuevo con vigencia, causa (actualización anual, suba por OO, recomposición, incremento temporal de tramo, ramal C-14), acto y, en la recomposición, su componente discriminado.
- Para una línea, un tramo y una fecha se obtiene un único peaje máximo vigente; la UP a una fecha es 100 veces ese valor.
- Cada cambio publica un evento documentado en `SPEC.md`; rutas con `config.permiso` y OpenAPI. Leer filtra en SQL con `filtroDeAlcance` y registrar un valor llama `exigir(usuario, "escribir", { tipo, empresa, linea })` sobre la línea; test de integración con un usuario de otra empresa que no puede registrar un valor. **Separación de funciones:** registrar un valor exige además, en el caso de uso, el rol `concesionario` en `usuario.roles`; un operador o un subcontratista con la línea en su alcance recibe 403 (test).
- Pasa REQ-PEA-001 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/PEA.md](../requisitos/PEA.md)
- PBCG 2.1.1.108 a 2.1.1.110, 3.2.6 y 10.4; circular 3, consulta 51; PBCP de cada línea, art. 7; contrato 13; anexo IV 3

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la tercera revisión de la PR #40 (sesión principal): separación de funciones (hallazgo: un operador podía registrar el peaje máximo).
