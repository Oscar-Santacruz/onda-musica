# Música

Reproductor web de MP3 con playlists públicas, radio personalizada, sesiones Jam con QR, análisis de audio local y control entre dispositivos. Esta edición de desarrollo corresponde a Música v33.

Las **Playlists automáticas** (`/?automaticas=1`) reúnen dos o más temas distintos por estilo o artista, incluidas colaboraciones. Se recalculan con el catálogo y las exclusiones de cada oyente. Usá **Fijar en inicio** en este equipo o abrí el selector dentro de una playlist para limitarlo a sus temas. El género se estima si falta la etiqueta.

La app abre en la **vista completa**. El buscador reúne canciones, artistas, álbumes, playlists, géneros y años. Usá las pestañas para limitar los resultados. En el catálogo y en cada playlist podés combinar texto y artista sin interrumpir la reproducción. Los enlaces compartidos permiten filtrar los títulos y artistas de esa lista.

Desde **Vista simple** (`/?simple=1`) podés tocar una portada para escuchar o elegir **Ver canciones** para explorar. La barra inferior controla el equipo activo. Si el navegador pide un gesto, tocá **Reproducir**. Si el audio queda sin datos, el reproductor intenta retomar la canción una vez desde su última posición.

## Trabajar con Claude Code y Codex

Usá una copia del repositorio por agente si trabajan en paralelo. Cloná una sola vez en cada entorno.

```sh
git clone https://github.com/Oscar-Santacruz/onda-musica.git
cd onda-musica
git fetch origin
git switch -c claude/inicio-movil origin/main
```

Para abrir Claude Code, ejecutá `claude` en la raíz. En Codex seleccioná este mismo repositorio. Al asignar otra tarea, creá otra rama con un nombre descriptivo. Los dos agentes comparten las instrucciones de [AGENTS.md](AGENTS.md).

Después de probar y revisar los cambios, guardá un commit con los archivos de la tarea y ejecutá `git push -u origin HEAD`. Abrí un [pull request hacia main](https://github.com/Oscar-Santacruz/onda-musica/compare) y pasale su enlace al otro agente. Para retomar el trabajo tras integrar el PR, actualizá las referencias con `git fetch origin` y creá la próxima rama desde `origin/main`.

## Ejecutar en tu PC

Usá Node.js 24 con npm, Python 3.11 o 3.12 y FFmpeg disponible en el PATH. La primera ejecución genera nueve pistas de prueba con el generador original del proyecto. Las grabaciones quedan en `public/audio/`, fuera de Git.

### Windows con PowerShell

```powershell
python -m venv .venv
$env:PYTHON = (Resolve-Path .venv\Scripts\python.exe).Path
& $env:PYTHON -m pip install -r requirements-dev.txt
npm.cmd ci
npm.cmd run dev
```

En las sesiones siguientes, definí nuevamente `$env:PYTHON` en la terminal o activá el entorno virtual.

### Linux o macOS

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements-dev.txt
npm ci
npm run dev
```

Abrí la dirección que muestra la terminal, normalmente [localhost en el puerto 5173](http://localhost:5173). El inicio prepara una base local con tres playlists de prueba, crea una clave aleatoria de invitado en `.dev.vars` si hace falta y simula la identidad en localhost. El entorno local funciona sin claves de IA. No expongas el servidor de desarrollo a Internet.

## Pruebas

| Comando | Qué comprueba |
| --- | --- |
| `npm run demo` | Genera las muestras que faltan. |
| `node scripts/musica-local.mjs --preparar` | Prepara las migraciones y las listas de ejemplo sin iniciar el servidor. |
| `npm test` | Ejecuta las pruebas de JavaScript. |
| `npm run check` | Ejecuta las pruebas, compila y comprueba el Worker en un entorno local aislado. |
| `python -B tests/test_importer.py` | Verifica el importador y los metadatos de audio. |

En PowerShell usá `npm.cmd run check` y `& $env:PYTHON -B tests/test_importer.py`. Para trabajar sobre la reproducción remota usá dos perfiles del navegador. Para probar el bloqueo de reproducción simultánea usá dos pestañas del mismo perfil.

## Importación de MP3

```sh
python public/importar-musica.py --simular "ruta/a/musica"
```

La simulación revisa los archivos sin subirlos. Para una importación real, cambiá `--simular` por `--origen` seguido del origen HTTPS de tu instancia y autorizá la operación desde tu cuenta. **Las canciones nuevas y sus portadas se publican en el catálogo de esa instancia.** Revisá las etiquetas y compartí solo archivos que puedas publicar.

## Producción y privacidad

GitHub guarda el código compartido. Los cambios en `main` no despliegan el sitio automáticamente. Para publicar una revisión hay que integrarla en el entorno de alojamiento, comprobar las migraciones y desplegarla por separado.

La edición pública usa los nombres de enlace `DB` para D1 y `BUCKET` para R2. Mantiene fuera del repositorio las credenciales, los usuarios, los archivos de música, los planes privados de corrección y la identidad del sitio. El importador requiere elegir el servidor y el QR del reproductor se genera para la instancia HTTPS actual. La identidad de producción debe provenir del proveedor de confianza. Conservá los controles de acceso al integrar una revisión.
