# reglas-jeiler

Mod guardián. Bloquea, con un aviso en español:

- push implícitos, a una rama ajena, main/master, la rama principal remota, a otro destino, con fuerza, borrados de referencias, tags o configuración especial;
- commits con opciones que añaden archivos sin revisar, cambios de contenido con posibles claves y fallos de revisión de Git;
- modificar o borrar archivos existentes de rutas con `consulta-previa` o `indígena` (crear archivos nuevos sí se puede);
- comandos de borrado o descarte como `rm`, `git clean`, `git reset --hard` o `git restore`; mueve a una carpeta de revisión cuando sea apropiado, respetando los archivos indígenas.

Desde la raíz del repositorio, usa `git commit -m "mensaje"` después de preparar los archivos y `git push origin nombre-de-tu-rama` (o con `-u`). El push revisa también los commits salientes (hasta 30) y su contenido, incluyendo claves que se quitaron en un commit posterior. Si el remoto no se puede consultar o el escáner falla, se bloquea.

La barra muestra la rama y los cambios locales (⚠ si estás en main/master).

**Límite:** es una protección para las operaciones reconocidas en las herramientas de Claude Code, no un sandbox. Bash en Sonnet puede ejecutar programas arbitrarios; otros procesos, comandos indirectos, cambios concurrentes y hooks de Git no quedan aislados. El escáner detecta patrones comunes, no todas las claves. Usa ramas protegidas, permisos mínimos y repositorios privados. No desactives otros guardianes para saltarte una revisión.

Pruebas locales (Node 24 y Git, desde la raíz): `node --test tests/guardias.test.mjs`. Pruebas nativas: `claude plugin test plugins/reglas-jeiler`. Validación: `claude plugin validate plugins/reglas-jeiler`.

Instalar: `/plugin install reglas-jeiler --marketplace jrivadeneiramejia1-source/plugins-jeiler`
