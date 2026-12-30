---
description: Estima cuánto costaría una tarea con IA antes de correrla
argument-hint: <tarea y tamaño, ej. "resumir 200 mensajes al día">
model: haiku
---
Tarea: $ARGUMENTS

Método: tokens ≈ caracteres ÷ 4. Costo = (tokens de entrada × precio de entrada + tokens de salida × precio de salida) ÷ 1.000.000.

Precios por millón de tokens (entrada/salida), vistos el 2026-12-29 en la guía de la API que trae Claude Code [pueden haber cambiado; confírmalos en la página de precios de Anthropic]:
- Sonnet 5.6: 2 USD de entrada y 10 USD de salida
- Opus 5.6: 4 USD de entrada y 20 USD de salida
- Haiku 5.5: 0,10 USD de entrada y 0,50 USD de salida (0,50 USD y 2,50 USD si el pedido pasa de 100 mil tokens)

No leas archivos del computador para esto: usa solo estos precios y lo que Jeiler te dé. Si el texto de la tarea no se entiende, pregunta.
Entrega: supuestos (cuántas veces, tamaño), costo por vez, por día y por mes en dólares, y una opción más barata. Para pesos colombianos pregunta la tasa de cambio del día; no la inventes. Español simple y breve.
