---
description: Opus hace el plan de lo que pidas y lo guarda en .planes/ (no cambia nada más)
argument-hint: <qué quieres hacer>
model: opus
---
Haz un plan para: $ARGUMENTS

1. Lee lo necesario del proyecto (solo lectura).
2. Escribe el plan en `.planes/plan-<tema-corto>.md` con: objetivo, pasos numerados (archivo, cambio, cómo comprobarlo), riesgos, preguntas para Jeiler.
3. No cambies ningún otro archivo. Solo si Jeiler pide guardar o subir el plan, usa git add explícito del Markdown, git commit -m y git push origin de la rama de trabajo actual. No subas a la rama principal.
4. Termina con: «Plan listo en <ruta>. Cámbiame a Sonnet y escribe /ejecutar.»

Español simple y breve.
