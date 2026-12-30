# modelos-jeiler

Opus planea, Sonnet ejecuta, Haiku responde lo simple.

- `/planear <tarea>` (Opus): guarda el plan en `.planes/`, no cambia nada más.
- `/ejecutar` (Sonnet): sigue el plan más reciente paso a paso.
- `/rapido <pregunta>` (Haiku): respuesta corta y barata.
- Agentes `planificador` (Opus, solo lee), `ejecutor` (Sonnet) y `rapido` (Haiku).
- Skills `elegir-modelo` y `explicar-simple`.
- Un subagente en Sonnet puede ejecutar aunque la sesión esté en Opus. Los demás subagentes siguen el modelo de la sesión.

## Guardar un plan en Opus

Opus permite escribir archivos Markdown normales directamente en la carpeta `.planes/` de la raíz del repositorio: nombres simples con letras, números, guiones o guiones bajos. No admite enlaces, rutas que salgan de la carpeta, borrados, cuadernos ni edición de código.

Si Jeiler pide guardar y subir el plan, desde la raíz del repo y estando ya en una rama de trabajo:

```bash
git status --short
git branch --show-current
git add -- .planes/plan-tema.md
git commit -m "Guardar plan"
git push origin nombre-de-tu-rama
```

Sustituye el archivo y la rama por los reales. El commit se bloquea si hay código, borrados o posibles claves preparados. El push solo acepta la rama actual en `origin` (también `git push -u origin rama`), nunca main/master, la rama principal remota, otro destino o fuerza. Comprueba los commits salientes: todos deben cambiar únicamente planes y no contener patrones de claves. Si hace falta actualizar la rama, cambia a Sonnet y revísala primero.

Bash en Opus y Haiku usa una lista de comandos de lectura simples; no admite cadenas, tuberías ni redirecciones. Usa Read, Glob y Grep para otras lecturas. Haiku no escribe; si no se reconoce el modelo, se bloquean los cambios. Claude no se cambia de modelo solo: lo haces tú con `/model`. La barra muestra el modelo.

## Requisitos y límites

- Git y Node.js disponibles en la terminal; el comprobador de rutas usa Node y no modifica archivos.
- El push consulta el remoto y exige una base conocida, hasta 30 commits salientes, y una configuración de push normal (sin mirrors, URL especial ni otras expansiones). Si una revisión falla, bloquea la operación.
- Es un guardián de las herramientas Write, Edit, NotebookEdit y Bash, no un aislamiento de seguridad completo. Confía en el entorno, el ejecutable Git y sus hooks/configuración; no controla otras herramientas, procesos externos ni cambios concurrentes. Instala también `reglas-jeiler` y protege las ramas en GitHub. Los patrones de claves no detectan todos los secretos.
- Las pruebas locales se ejecutan desde la raíz con Node 24: `node --test tests/guardias.test.mjs`. Las pruebas nativas del plugin se ejecutan con `claude plugin test plugins/modelos-jeiler`; valida con `claude plugin validate plugins/modelos-jeiler`.

Instalar: `/plugin install modelos-jeiler --marketplace jrivadeneiramejia1-source/plugins-jeiler`
