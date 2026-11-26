# Tareas

Una tarea por archivo: `T<etapa>-<NN>-<slug>.md`. Cada una se termina en menos de un día de agente y toca **un solo módulo** (una carpeta de `plataforma/`, `modulos/` o `apps/`).

## Formato

```markdown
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

Qué tiene que existir al terminar, en 2 a 4 frases.

## Criterio de aceptación

- Comportamientos verificables; cada uno termina en un test que nombra el requisito.

## Fuentes

- Artículos del pliego, archivos de la demo a migrar, ADR que aplican.

## Notas

- Lo que el agente agrega al trabajar: decisiones menores, motivo de bloqueo, PR.
```

## Estados

| Estado      | Significa                                                                                            | Quién lo pone          |
| ----------- | ---------------------------------------------------------------------------------------------------- | ---------------------- |
| `pendiente` | Falta definirla o depende de algo externo                                                            | Persona o planificador |
| `lista`     | Definida; se toma cuando sus `depende` estén `hecha`                                                 | Persona o planificador |
| `en-curso`  | Un agente la tomó (anotá la rama en Notas)                                                           | Agente                 |
| `hecha`     | PR integrada a `desarrollo`                                                                          | Agente                 |
| `bloqueada` | Necesita a una persona: ADR, dato externo o 3 fallas seguidas de la compuerta. El motivo va en Notas | Agente                 |

`requiere_humano: true` marca tareas cuya PR no se integra sola (STC, boletines de vía, migración de datos reales, textos con efecto legal).

Para ver qué se puede tomar ahora: `pnpm tareas`.
