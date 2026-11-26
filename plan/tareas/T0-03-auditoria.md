---
id: T0-03
titulo: Auditoría encadenada e inalterable
etapa: 0
modulo: plataforma/auditoria
estado: lista
depende: [T0-02]
requisitos: [REQ-PLA-003]
requiere_humano: false
---

## Objetivo

Paquete `@crm/auditoria`: `auditar(trx, {actor, accion, recurso, antes, despues})` escribe en `auditoria.registro` (particionada por mes) con la huella del registro anterior; triggers que rechazan UPDATE/DELETE; `verificarCadena()` recorre la cadena.

## Criterio de aceptación

- REQ-PLA-003: cada registro guarda la huella SHA-256 del anterior y la propia
- REQ-PLA-003: UPDATE y DELETE sobre la auditoría fallan en la base
- REQ-PLA-003: la verificación detecta una alteración hecha saltando el trigger como superusuario
- Concurrencia: dos transacciones simultáneas no rompen la cadena (lock o secuencia)
- Las consultas de la CNRT se auditan con acción `consulta`

## Fuentes

- Técnico 9.1.4, 9.2.5; contrato 7.2.9.1
- C:/Users/loren/Proyectos/demo_trenes/api/src/db.ts y C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/gestion.ts (auditoría encadenada de la demo)

## Notas

- (sin notas)
