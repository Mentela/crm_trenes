// Casos de uso del módulo de sucesos: toda escritura pasa por acá, en una transacción que también audita
// (`auditar` de @crm/auditoria) y publica el evento en el outbox (`publicar` de @crm/eventos), con los eventos y sus
// formas del SPEC.md. Los usan las rutas HTTP, el worker y los agentes por igual. El primero es el alta (T1-22).
export {};
