# Onda · Música

Reproductor web para importar MP3, organizar playlists y escuchar música en el navegador. Incluye búsqueda, mezcla, enlaces de YouTube, sincronización, sesiones colaborativas y un importador para PC. El cliente está en `public/`; las rutas y la API, en `app/` y `worker/`.

## Desarrollo local

Usá Node.js 22.13 o superior y npm. Desde la raíz:

```sh
npm ci
npm run dev -- --host 127.0.0.1
```

Abrí la URL local que imprime el servidor. Podés empezar con archivos propios, sin iniciar sesión. El catálogo de muestra está vacío por defecto. Para generar las nueve pistas sintéticas de prueba usá `python tools/music.py` con NumPy, SciPy y FFmpeg; el generador escribe en `public/audio/` y actualiza `public/samples.js`.

## Servicios y privacidad

La sincronización requiere un entorno compatible con Workers, una base D1 vinculada como `DB`, un bucket R2 como `BUCKET` y las migraciones de `drizzle/*.sql` aplicadas en orden en tu propia base. El entorno local simula la identidad. En un despliegue real, el acceso debe pasar por un proveedor confiable que descarte las cabeceras de identidad del cliente e inyecte las de la cuenta autenticada. No expongas el servidor de desarrollo ni el Worker directamente.

Esta distribución no contiene grabaciones, bibliotecas, planes de corrección individuales, credenciales ni configuración de un sitio desplegado. No conecta por defecto con ninguna cuenta. La edición manual y la revisión de etiquetas siguen disponibles. Al subir un MP3 se envía el archivo con sus etiquetas internas: revisalas antes de compartirlo.

## Importador opcional

Con Python 3.9 o superior, instalá `mutagen` en un entorno virtual. Para simular sin enviar archivos:

```sh
python public/importar-musica.py --simular "ruta/a/musica"
```

Para cargar, quitá `--simular`, indicá `--origen` seguido del origen HTTPS de tu propia instancia y aprobá el código en tu cuenta. No compartas el enlace de autorización.

## Pruebas

```sh
node --test tests/metadata.test.mjs tests/onda.test.mjs tests/search.test.mjs tests/videos.test.mjs tests/youtube.test.mjs
python tests/test_importer.py
```

Las pruebas de integración con audio requieren generar antes las pistas sintéticas y tener las dependencias correspondientes. Ninguna grabación es necesaria para probar el procesamiento básico de etiquetas.
