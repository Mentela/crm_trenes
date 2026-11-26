# 0001. Monolito modular en TypeScript

Estado: Aceptada · Fecha: 2026-11-26 · Decide: Lorenzo

## Contexto

Hay que construir 16 módulos y 3 integraciones en unos siete meses para las etapas 0 a 3, con un equipo chico y agentes trabajando en paralelo. La demo de sucesos ya está en TypeScript (Fastify + React) y su dominio está probado.

## Opciones consideradas

| Opción                                                                  | A favor                                                                                                                                          | En contra                                                                          | Costo de operar            |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- | -------------------------- |
| A. Monolito modular TypeScript (pnpm workspaces, un paquete por módulo) | Un despliegue; tipos del dominio compartidos entre API y web; los agentes trabajan un módulo sin pisar otro; el dominio de la demo migra directo | Exige disciplina de límites (la cubre CI)                                          | Bajo: una imagen, una base |
| B. Microservicios                                                       | Escalado independiente                                                                                                                           | Red, contratos y despliegues múltiples sin necesidad; un equipo chico no los opera | Alto                       |
| C. Varios lenguajes (por ejemplo Python para informes)                  | Librerías puntuales                                                                                                                              | Duplica tipos y reglas; los agentes rinden menos                                   | Medio                      |

## Decisión

Opción A. Node 24 con Fastify, TypeScript `strict` en todo el sistema, pnpm workspaces. Cada módulo es un paquete en `modulos/<nombre>` con su esquema de base, y solo expone `src/contratos.ts` a los demás.

## Consecuencias

- Positivas: un módulo puede pasarse a servicio aparte el día que haga falta, porque ya se comunica por eventos y contratos.
- Negativas o riesgos: un error de límites acopla módulos; `herramientas/limites.mjs` rechaza en CI cualquier import a código de otro módulo que no sea su `contratos`.
- Qué tiene que respetar el código: ningún import entre módulos salvo `@crm/<modulo>/contratos`; ninguna consulta a tablas de otro esquema.
- Cuándo revisar: si un módulo necesita escalar 10 veces más que el resto o un equipo independiente lo mantiene.
