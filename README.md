# Monitoreo Web

Web estática para el monitoreo de calidad de aguas: cruza la exportación de KoboToolbox con la planilla de laboratorio, muestra las muestras en un mapa de **General Obligado (Santa Fe)**, grafica concentraciones, genera un **QR por muestra** y permite descargar los datos unificados.

Todo corre en el navegador: no hay backend, no se suben datos a ningún servidor y funciona en GitHub Pages.

## Estructura de páginas

| Archivo | Contenido |
|---|---|
| `index.html` | **Portada institucional**: presentación del proyecto, cómo funciona, plataforma, normativa y equipo. Es la página que abre GitHub Pages. |
| `panel.html` | Panel de monitoreo: carga de archivos, cruce, mapa, gráficos, tabla y QR. |
| `generador.html` | Generador de fichas HTML y códigos QR a partir de los Excel. |
| `muestras/N.html` | Ficha individual de cada muestra (generada por `generar_html.py`). |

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

## Uso

1. Al abrir el panel (`panel.html`) se cargan automáticamente las 18 muestras del informe desde **dos Excel limpios** ubicados en `data/`:
   - `muestras_kobo.xlsx`: plantilla de exportación de KoboToolbox con 18 filas, sin el registro de prueba (generada con `generar_kobo.py`).
   - `muestras_laboratorio.xlsx`: salida limpia de la máquina (28 columnas: `Etiqueta`, 16 concentraciones en ppm y 11 `Límite`), sin las columnas agregadas a mano (tipo de fuente, localidad, fecha, observaciones). Esas se toman del Excel de campo.
   El botón «Recargar 18 muestras del informe (GPS aprox.)» vuelve a ese dataset. Para trabajar con datos propios, cargá la exportación **CSV/XLSX de KoboToolbox** y la planilla de **laboratorio (.xlsx o .csv)** en los selectores.
2. En **Control del cruce** se ven duplicados, muestras sin coordenadas, códigos sin contraparte y resultados `ND`, además del número de muestras vinculadas a basurales/RSU.
   - Si el archivo de campo trae las columnas `contexto` y `vinculada_basural`, esas muestras se marcan con **borde negro** en el mapa y con una etiqueta ámbar en la tabla. El casillero «Mostrar solo muestras vinculadas a basurales / RSU» filtra mapa, tabla e impresión de QR.
   - En el dataset del informe se marcan como basural/RSU las muestras **D y J** (GIRSU), **I** (basural) y **M y N** (a 200 m / al lado de un basural, según observaciones). Las categorías restantes son Pozo, Residual e Industrial.
3. El **mapa** muestra el departamento resaltado, las muestras coloreadas por estado y, en el recuadro, la provincia de Santa Fe para ver que General Obligado está dentro de ella. Botones «Ver Santa Fe» / «Ver General Obligado».
4. En **Gráficos** se elige un parámetro: barras por muestra con la línea del límite y un anillo con el estado general.
5. En **Muestras y códigos QR** se ve cada muestra con su QR. «Descargar QR» guarda el PNG; «Imprimir etiquetas QR» abre una hoja de etiquetas lista para imprimir y pegar en los frascos.
6. «Descargar datos unificados (CSV)» exporta el cruce para usarlo en Python u otras herramientas.
7. El QR de cada muestra contiene la URL de su ficha individual (`muestras/N.html`), que muestra los mismos datos del popup del mapa. La hoja imprimible sigue mostrando el número entero para el frasco.

## Generador de fichas y QR

`generador.html` es una página aparte que toma los dos Excel (por defecto los incluidos) y permite:

- elegir contenido del QR (URL de la ficha o solo el número),
- fijar URL base, tamaño, colores y corrección de error,
- previsualizar el lote de QR,
- descargar las fichas HTML en ZIP (`muestras/*.html`) y los QR en PNG.

Las páginas incluidas en `muestras/` se generaron con `python generar_html.py`; ese script se puede volver a correr cuando cambien los Excel.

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

Las etiquetas históricas A–R se convierten automáticamente a 1–18.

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
4. **Importante:** GitHub Pages publica la rama configurada en Settings → Pages (en este repo, `master`). Si trabajás en otra rama, integrá los cambios o pusheá también a esa rama para que se vean publicados.

## Limitaciones conocidas

- La capa base del mapa necesita internet (OSM).
- Las geometrías de Georef están simplificadas; alcanzan para visualización, no para cálculos de superficie.
- Las muestras anteriores a la creación del formulario de Kobo no tienen registro de campo: solo se muestra su bloque de laboratorio.
- Si el laboratorio cambia el orden de las columnas `Límite`, hay que actualizar `ORDEN_LIMITES` en `js/app.js`.
