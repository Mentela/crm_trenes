# CRM ferroviario

Sistema de gestión para la concesión de las líneas Belgrano, San Martín y Urquiza (licitación 504/2-0004-LPU26): tráfico, acceso abierto, peaje, mantenimiento, obras, sucesos y cumplimiento ante la CNRT. Cubre lo que los pliegos piden registrar, controlar, calcular, informar o publicar.

- **Plan y estado**: [plan/PLAN.md](plan/PLAN.md) · `pnpm tareas`
- **Arquitectura**: [docs/arquitectura.md](docs/arquitectura.md) y [docs/adr/](docs/adr/)
- **Cómo se construye** (agentes, revisión, integración): [docs/automatizacion.md](docs/automatizacion.md)
- **Fuentes del pliego**: [docs/fuentes/](docs/fuentes/)

## Arrancar

Requiere Node 24, pnpm 10 y Docker.

```bash
pnpm install
pnpm infra        # PostgreSQL 17 + PostGIS
pnpm verificar    # lint, tipos, límites, trazabilidad y tests
pnpm dev          # API en :4100
```
