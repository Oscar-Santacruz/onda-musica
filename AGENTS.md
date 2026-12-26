# Música

## Cómo colaborar

- Usá el mismo repositorio para Codex y Claude Code. Leé primero `README.md`. La rama de integración es `main`.
- Antes de cambiar archivos, ejecutá `git status --short` y `git fetch origin`. Si ya hay trabajo en curso, conservalo. En un árbol limpio creá una rama desde `origin/main` para cada tarea, como `codex/control-remoto` o `claude/inicio-movil`. Si la plataforma ya abrió una rama de trabajo, usala.
- Mantené los cambios acotados al pedido. Si dos agentes trabajan a la vez, usá clones o worktrees separados y evitá editar los mismos archivos. Para revisar el trabajo del otro, usá la rama o el número del PR.
- Cuando se solicite compartir un cambio, subí la rama y abrí un pull request hacia `main`. Incluí el motivo, los pasos para reproducirlo, las pruebas, sus resultados y los límites. La revisión y la publicación del sitio son acciones independientes.
- Trabajá en español en la interfaz y los informes. Conservá el voseo y la accesibilidad del inicio para personas mayores.

## Mapa de trabajo

- Inicio y playlists públicas en `public/easy.js` y `public/easy.css`. Navegación en `public/app.js`, `shell.html` y `app/shell.ts`.
- Reproductor, foco entre pestañas y control remoto en `public/player.js`, `public/playback-focus.js`, `public/devices.js` y `worker/devices.mjs`.
- Catálogo, enlaces y sincronización en `worker/music.mjs`, `worker/playlist-links.mjs` y `public/cloud.js`.
- Recomendaciones en `public/taste.js` y `public/curator.js`. Análisis local en `public/acoustic-*.js`. Radio y voz en `worker/radio.mjs` y `worker/voice.mjs`. Las herramientas MCP están en `worker/agents.mjs`.
- La entrada del servidor es `worker/index.ts`. El esquema está en `db/` y las migraciones ordenadas en `drizzle/`. Para cambios de esquema agregá una migración y su prueba. El empaquetado del reproductor está en `scripts/vite/music-assets.mjs`.

## Qué verificar

- Prepará el entorno como indica el README y ejecutá `npm run check` y `python -B tests/test_importer.py`. Informá si faltan herramientas, hay pruebas omitidas o algún resultado no se pudo confirmar.
- Para cambios en el inicio comprobá un ancho de celular, texto grande, teclado, una visita nueva y otra con caché. Separá el tiempo de carga de las listas, el primer toque y el inicio efectivo del audio.
- Conservá el acceso de invitado de 24 horas, el aislamiento entre cuentas, los rangos HTTP de audio y la exclusión entre pestañas. Una orden al teléfono no debe iniciar el audio en la PC.
- Usá datos sintéticos y servicios locales en las pruebas. El repositorio es público. Excluí archivos de audio, identificadores de alojamiento, planes de corrección personales, bases locales, claves y registros de usuarios. Revisá el diff antes de publicar una rama.
- Esta distribución tiene un proveedor de correcciones vacío en `worker/empty-plan.mjs`. Mantené fuera de Git cualquier plan privado. Al integrar en otra instancia, preservá sus enlaces, secretos, proveedor privado y configuración de almacenamiento.
