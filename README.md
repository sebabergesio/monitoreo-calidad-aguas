# Monitoreo Web

Web estática para el monitoreo de calidad de aguas: cruza la exportación de KoboToolbox con la planilla de laboratorio, muestra las muestras en un mapa de **General Obligado (Santa Fe)**, grafica concentraciones, genera un **QR por muestra** y permite descargar los datos unificados.

Todo corre en el navegador: no hay backend, no se suben datos a ningún servidor y funciona en GitHub Pages.

## Estructura de páginas

| Archivo | Contenido |
|---|---|
| `index.html` | **Portada institucional**: presentación del proyecto, cómo funciona, plataforma, normativa y equipo. Es la página que abre GitHub Pages. |
| `panel.html` | Panel de monitoreo: carga de archivos, cruce, mapa, gráficos, tabla y QR. |
| `generador.html` | Generador de fichas HTML y códigos QR a partir de los Excel. |
| `muestras/<año>/N.html` | Ficha de cada sitio en cada campaña (generada por `generar_html.py`). |
| `muestras/N.html` | Redirección de compatibilidad para los QR impresos antes (lleva al último año del sitio). |

## Cómo abrirla

Los mapas cargan archivos GeoJSON locales, así que hay que servir la carpeta por HTTP (no abrir los HTML con doble clic):

```powershell
.\servir.ps1
```

O manualmente:

```powershell
python -m http.server 8000
```

Después entrá a **http://localhost:8000**.

## Uso (lo simple)

Son **dos archivos**, uno de campo y otro de laboratorio:

1. Tocá **«1. Cargar Excel de Kobo»** y elegí **`Excel completo - todos los años.xlsx`** (hojas `2025` y `2026` con el export de Kobo tal cual). El panel dice: *«Kobo cargado: 28 muestras… Ahora cargá el Excel de laboratorio.»*
2. Tocá **«2. Cargar Excel de laboratorio»** y elegí **`Excel laboratorio - todos los años.xlsx`**. Queda: *«Listo: 28 muestras cruzadas, 14 con resultados de laboratorio.»*
3. «**Limpiar datos**» (arriba a la derecha) vuelve al punto de partida.

No hace falta elegir años: las hojas `2025`/`2026` ya lo indican. El laboratorio de 2026 todavía no existe, por eso esas 14 muestras quedan sin resultados hasta que se cargue su planilla.

### Opciones avanzadas

Si alguna vez querés cargar archivos separados, están dentro de **«Opciones avanzadas»**. Los selectores aceptan varios archivos y se acumulan. El `codigo_muestra` identifica el **sitio**: el mismo código en años distintos es el mismo punto en campañas distintas, así que la clave es `año + código`.

#### Formatos fijos (no se cambian)

- **Kobo:** se usa el export tal cual, con sus 34 columnas (`Código de muestra`, `Subcódigo`, `Fecha y hora de muestreo`, `Coordenadas GPS...`, `Fotografía..._URL`, `Observaciones`, etc.). No se pide agregar columnas. Como el export no trae `Año`, `contexto` ni `vinculada_basural`, el panel los deduce: el año del `Subcódigo` (una letra → 2025; `M-DDMMYY-...` → 2026) o de la fecha, y el contexto/basural de las observaciones (`basural`, `girsu`, `papelera`, etc.).
- **Laboratorio:** hoja con `Etiqueta`, las 16 columnas `(ppm)`, las 11 columnas `Límite` y `Año`. Es el formato de `data/muestras_laboratorio.xlsx`.

El botón **«Cargar Excel completo»** usa un XLSX con **solo dos hojas**, `2025` y `2026`, cada una con el export de Kobo original (34 columnas, mismo formato en ambas). No lleva laboratorio ni QR: el panel deduce el año de cada hoja y calcula las URL de las fichas. Si querés cruzar laboratorio, cargalo aparte desde «Opciones avanzadas» (hoja `Laboratorio` con el formato fijo).

A continuación, con los datos ya cargados:

1. En **Control del cruce** se ven duplicados, muestras sin coordenadas, códigos sin contraparte y resultados `ND`, además del número de muestras vinculadas a basurales/RSU.
   - Si el archivo de campo trae las columnas `contexto` y `vinculada_basural`, esas muestras se marcan con **borde negro** en el mapa y con una etiqueta ámbar en la tabla. El casillero «Mostrar solo muestras vinculadas a basurales / RSU» filtra mapa, tabla e impresión de QR.
3. El **mapa** muestra el departamento resaltado, las muestras coloreadas por estado y, en el recuadro, la provincia de Santa Fe para ver que General Obligado está dentro de ella. Botones «Ver Santa Fe» / «Ver General Obligado».
4. En **Gráficos** se elige un parámetro: barras por muestra con la línea del límite y un anillo con el estado general.
5. En **Muestras y códigos QR** se ve cada muestra con su QR. «Descargar QR» guarda el PNG; «Imprimir etiquetas QR» abre una hoja de etiquetas lista para imprimir y pegar en los frascos.
6. «Descargar datos unificados (CSV)» exporta el cruce para usarlo en Python u otras herramientas.
7. El QR de cada muestra contiene la URL de su ficha (`muestras/<año>/N.html`), con los mismos datos del popup del mapa. La hoja imprimible muestra además el año y el número del frasco.

## Generador de fichas y QR

`generador.html` es una página aparte que acepta **varios Excel** de campo y de laboratorio (el año va en el nombre de cada archivo) y permite:

- elegir contenido del QR (URL de la ficha o solo el número),
- fijar URL base, tamaño, colores y corrección de error,
- previsualizar el lote de QR,
- descargar las fichas HTML en ZIP (`muestras/<año>/*.html`, más redirecciones `muestras/N.html`) y los QR en PNG.

Las páginas incluidas en `muestras/` se generaron con `python generar_html.py`; ese script también acepta varios archivos:

```powershell
python generar_html.py --kobo data/kobo_2025.xlsx data/kobo_2026.xlsx --lab data/lab_2025.xlsx data/lab_2026.xlsx
```

Si no se pasan argumentos usa los dos Excel incluidos en `data/` (sin año en el nombre): el año se infiere de la fecha de Kobo y se asocia a cada código de laboratorio. Las rutas planas `muestras/N.html` se mantienen como redirección al último año del sitio para no romper los QR ya impresos.

## Plantillas y planilla única

En la sección **1. Cargar archivos** del panel hay tres descargas:

- **Plantilla Kobo (.xlsx)**: hoja `Campo` con los encabezados exactos y una fila de ejemplo.
- **Plantilla laboratorio (.xlsx)**: hoja `Laboratorio` con `Etiqueta`, las columnas `X (ppm)` y las 11 columnas `Límite`.
- **Plantilla única + QR (.xlsx)**: un solo libro con las hojas `Campo`, `Laboratorio` y `QR`. Si ya hay muestras cargadas, exporta sus datos; si no, incluye una fila de ejemplo. La hoja `QR` guarda `codigo_muestra`, `etiqueta`, `localidad` y la **URL fija** de cada ficha.

La plantilla única también se puede **cargar de vuelta** con el selector «Cargar plantilla única». Al hacerlo se leen las dos hojas de datos y las URL de la hoja `QR`; el panel usa esas URL tal cual, así que los QR no se regeneran en cada sesión. Los QR generados sin plantilla única siguen deduciendo la URL de la dirección de la página.

## Regla de numeración (clave del cruce)

`codigo_muestra` es un **entero** que debe coincidir en tres lugares:

| Lugar | Dónde se carga |
|---|---|
| Frasco | etiqueta impresa desde la web (el QR contiene ese número) |
| KoboToolbox | campo `codigo_muestra` (integer) |
| Laboratorio | columna `Etiqueta` de la planilla |

Las etiquetas históricas A–R se convierten automáticamente a 1–18 **solo** en archivos viejos sin código numérico. En los datos actuales el número definitivo es el `codigo_muestra` de KoboToolbox: `2, 3, 5, 6, 10, 12, 13, 14, 15, 19, 23, 24, 25, 26`. La columna «Código de muestra (mío)» del Excel del compañero mapea cada etiqueta A–R con ese número (por ejemplo A→3, R→2, H→15).

## Datos reales importados

`generar_kobo.py` normaliza los dos Excel entregados y sobrescribe `data/muestras_kobo.xlsx` y `data/muestras_laboratorio.xlsx`:

- **Compañero → 2025**: 14 registros de campo (etiquetas R, A, C, D, B, E, F, G, H, J, K, L, M, N) y 14 resultados de laboratorio, cruzados por el código de Kobo.
- **Míos → 2026**: 14 registros de campo de diciembre, con responsable, fotos y coordenadas reales. **Todavía no hay planilla de laboratorio 2026**, así que esas fichas muestran «Sin datos de laboratorio»; cuando llegue, se carga como otro Excel con el año en el nombre.
- Las etiquetas I, O, P, Q del compañero no tienen código de Kobo y se omiten (no se generó ficha para ellas).

**A tener en cuenta:** una fila del compañero (código `2`/etiqueta `R`) tiene fecha `2026-02-02`, y las etiquetas O, P, Q también. Se mantuvieron dentro de 2025 porque el archivo fue indicado como «el del año 2025»; si esa medición debe contar como 2026, hay que cambiar el año asignado en `generar_kobo.py`.

Los archivos originales están en `data/raw/` (ignorado por Git). Para regenerar:

```powershell
python generar_kobo.py
python generar_html.py
```

## Formato esperado de la planilla de laboratorio

- Fila 1: encabezados. Columnas de concentración con formato `Zn (ppm)`, `Fe (ppm)`, ...
- 11 columnas rotuladas `Límite`, que se interpretan **en este orden** (V1:AF1): Zn, Fe, Mn, Cu, Al, Mg, Ca, Na, Cr, Cd, Pb. Los valores se leen de la planilla (son los máximos permitidos).
- `ND` = no detectado; se muestra como `ND` y **no** se cuenta como cero.

Los límites y normas están documentados en `data/catalogo_parametros.csv` y en `js/app.js` (`CATALOGO`). Ni, Si, K, P y Co no tienen límite cargado.

## Origen de los datos geográficos

- Geometrías: API Georef (Jefatura de Gabinete de Ministros), WGS84 (EPSG:4326).
- `data/general_obligado.geojson` y `data/santa_fe.geojson` se generaron con `descargar_recursos.py`.
- Las teselas base de OpenStreetMap requieren internet; las capas propias (provincia, departamento, muestras) funcionan sin conexión.

## Librerías incluidas (en `vendor/` y `js/`)

Leaflet 1.9.4, PapaParse 5.4.1, SheetJS 0.18.5, qrcodejs 1.0.0 y Chart.js 4.4.1. Se bajaron con `descargar_recursos.py`; no se necesita npm ni conexión para usarlas.

## Pasar a GitHub Pages

1. Subir esta carpeta a un repositorio.
2. En Settings → Pages, elegir la rama principal y la carpeta `/root`.
3. El sitio queda en `https://<usuario>.github.io/<repo>/` (portada). El panel está en `https://<usuario>.github.io/<repo>/panel.html`.
4. **Importante:** GitHub Pages publica la rama configurada en Settings → Pages (en este repo, `main`). Si trabajás en otra rama, integrá los cambios o pusheá también a esa rama para que se vean publicados.

## Limitaciones conocidas

- La capa base del mapa necesita internet (OSM).
- Las geometrías se descargan completas desde el NDJSON de Georef (IGN), no la versión simplificada del GeoJSON: 4106 puntos para General Obligado y 6305 para Santa Fe. Igualmente, los límites del IGN pueden diferir levemente de los que dibuja OpenStreetMap (fuentes y fechas distintas); para cálculos de superficie se recomienda usar la geometría oficial directamente.
- Las muestras anteriores a la creación del formulario de Kobo no tienen registro de campo: solo se muestra su bloque de laboratorio.
- Si el laboratorio cambia el orden de las columnas `Límite`, hay que actualizar `ORDEN_LIMITES` en `js/app.js`.
