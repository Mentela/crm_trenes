# Plan raíz del CRM ferroviario

Lo leen las personas y los agentes. El orden sale de los plazos del pliego, no de la comodidad técnica: todo se cuenta desde la toma de posesión (TdP, circular 5, consulta 52), estimada hacia mediados de 2027, y la transición dura solo 120 días. Las etapas 0 a 3 tienen que estar listas para la TdP.

- **Requisitos**: [plan/requisitos/](requisitos/), un archivo por módulo, cada obligación del pliego con identificador `REQ-<MOD>-NNN`.
- **Tareas**: [plan/tareas/](tareas/), una por archivo, con estado y dependencias. Formato en [plan/tareas/README.md](tareas/README.md).
- **Decisiones**: [docs/adr/](../docs/adr/). Arquitectura: [docs/arquitectura.md](../docs/arquitectura.md). Ciclo de agentes: [docs/automatizacion.md](../docs/automatizacion.md).

## Módulos

| Código | Módulo                                                          | Carpeta                          | Etapa | Fuente principal                            | Desde la demo                 |
| ------ | --------------------------------------------------------------- | -------------------------------- | ----- | ------------------------------------------- | ----------------------------- |
| PLA    | Plataforma común                                                | `plataforma/*`                   | 0     | Técnico 9.1.4, 9.2, 9.3.2                   | Auditoría, outbox, plazos, km |
| SUC    | Sucesos y emergencias                                           | `modulos/sucesos`                | 1     | Técnico 8; contrato 7.6 y 24.3.1            | Hecho: se migra               |
| RED    | Red ferroviaria (ramales, tramos, pasos a nivel, obras de arte) | `plataforma/red` + `modulos/red-ferroviaria` (ADR 0009) | 1     | Técnico anexo III, 25.2.14.2                | Ramal F1 de ejemplo           |
| BIE    | Bienes e inmuebles (inventario inicial)                         | `modulos/bienes`                 | 1     | Contrato 6, 9.5 y 10                        | —                             |
| AMB    | Ambiente y social (línea de base con fotos)                     | `modulos/ambiente`               | 1     | Contrato 19                                 | —                             |
| BOL    | Boletines y avisos operativos                                   | `modulos/boletines`              | 2     | Técnico 5.4.4.3, 9.3.1 inc. 2; contrato 7.3 | Novedades hecho               |
| TRA    | Planificación y supervisión del tráfico                         | `modulos/trafico`                | 2     | Técnico 3.1, 9.1, 9.2                       | Posición simulada             |
| STC    | Integración con el control de trenes (adaptador + simulador)    | `modulos/stc`                    | 2     | Técnico 9.3.1 inc. 3                        | Simulado                      |
| ACC    | Acceso abierto y operadores                                     | `modulos/acceso`                 | 2     | Contrato 7.2; técnico 5.4 a 5.6             | Fiscalización hecha           |
| PEA    | Peaje y servicios                                               | `modulos/peaje`                  | 1 (REQ-PEA-001) y 2 | Contrato 13; técnico 6                      | —                             |
| REG    | Regulatorio (informes, inspecciones, sumarios)                  | `modulos/regulatorio`            | 3     | Contrato 24, 25, 32; anexo IV               | Informe mensual parcial       |
| PER    | Personal y habilitaciones                                       | `modulos/personal`               | 3     | Contrato 20; convenios del anexo 4          | Parcial                       |
| SGS    | SGSO y calidad                                                  | `modulos/sgso`                   | 3     | Contrato 7.5; Res. 170/2018                 | Capacitación y simulacros     |
| FIN    | Finanzas de la concesión (garantías, seguros, fideicomiso)      | `modulos/finanzas`               | 3     | Contrato 8.11, 12, 22, 24.1.3               | —                             |
| MAN    | Mantenimiento de vía                                            | `modulos/mantenimiento`          | 4     | Técnico 10, 26 a 28; contrato 9             | Pasos a nivel                 |
| OBR    | Obras e inversiones (libros de obra, BIM)                       | `modulos/obras`                  | 4     | Técnico 13 a 23; contrato 8                 | Trabajos programados          |
| ERP    | Integración con el ERP argentino                                | `modulos/erp`                    | 4     | Técnico 9.3.1                               | Evento `costos.suceso`        |
| WEB    | Publicación web                                                 | `modulos/publicacion`            | 5     | Técnico 5.5.1; contrato 7.3.8               | —                             |
| MRO    | Material rodante                                                | `modulos/material-rodante`       | 5     | PBCG 3.3 y anexo 6                          | —                             |

## Etapas

| Etapa | Nombre               | Qué tiene que quedar andando                                                                                                                                                                                 | Ventana estimada    | Estado    |
| ----- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------- | --------- |
| 0     | Fundaciones          | Plataforma común, shell web con design system Impeccable, CI, entornos, requisitos de las etapas 1 y 2                                                                                                       | dic 2026 – ene 2027 | en curso  |
| 1     | Transición           | Sucesos migrado a la nueva base, red real de las tres líneas, inventario inicial de bienes y línea de base ambiental con app de campo (son el escudo de los primeros 2 años: contrato 9.6.7, circular 5 C68) | ene – mar 2027      | pendiente |
| 2     | Toma de posesión     | Tráfico, adaptador del STC con simulador, boletines de vía, acceso abierto y operadores, peaje. Operativos el día 1 (técnico 9.1.3)                                                                          | feb – jun 2027      | pendiente |
| 3     | Cumplimiento mensual | Informes de la cláusula 24 a 5 días hábiles, hechos relevantes, personal y habilitaciones, SGSO, seguros y garantías                                                                                         | abr – jun 2027      | pendiente |
| 4     | Año 1                | Mantenimiento de vía con acceso de la CNRT, obras con libros digitales y BIM, integración ERP                                                                                                                | 2027 – 2028         | pendiente |
| 5     | Año 2                | Publicación web, material rodante, clase de vía exigida a los 2 años                                                                                                                                         | 2028 – 2029         | pendiente |

Cerrar una etapa exige: todas sus tareas `hecha`, requisitos de la etapa en `hecho` con su test, demo a una persona y PR `desarrollo → master` aprobada por Lorenzo.

## Decisiones pendientes para una persona

- [x] Aprobar el stack (2026-11-26).
- [x] Backlog en el repo; hasta 6 agentes en paralelo (2026-11-26).
- [ ] Dónde se aloja: nube en Argentina o país adecuado para la Ley 25.326.
- [ ] Aceptar los ADR en estado `Propuesta` (0002, 0006, 0008): se aceptan al integrar la PR del plan raíz.
- [x] `desarrollo` como rama por defecto (2026-11-26).
- [ ] Protección en GitHub: requiere GitHub Pro (repo privado en cuenta personal) u organización con plan Team; después, identidad propia para los agentes y rulesets de `master`, `desarrollo` y `tarea/*` (ver `docs/automatizacion.md`).
- [ ] Persona que aprueba cada etapa y cada pase a producción (por defecto, Lorenzo).
- [ ] Conseguir el manual del STC y el texto de la Res. MEC 1984/2026.
