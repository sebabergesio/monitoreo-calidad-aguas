FOTOS DE LAS MUESTRAS
=====================

IMPORTANTE: el Excel exportado por KoboToolbox NO contiene las imágenes
dentro del archivo. Solo trae dos columnas:
  - "Fotografía del sitio (opcional)"      -> nombre del archivo
  - "Fotografía del sitio (opcional)_URL"  -> enlace a la foto en Kobo

Por eso hay tres formas de que las fichas muestren las fotos:

1) URL de Kobo (sin subir nada):
   Si la columna "_URL" tiene enlaces http:// o https://, la ficha los usa
   directamente. Funciona siempre que el enlace siga vigente y haya internet.

2) Archivos en esta carpeta:
   Descargá las fotos desde Kobo (pestaña Media/Adjuntos de cada envío) y
   ponelas acá con estos nombres:
     1.jpg, 2.jpg, ...        (número de muestra)
     1_1.jpg, 1_2.jpg, ...    (varias fotos de una misma muestra)
     IMG_1234.jpg             (el nombre que figura en la columna de foto)

   Extensiones: .jpg .jpeg .png .webp .gif

3) Generador del navegador (generador.html):
   Podés seleccionar varias imágenes con el selector "Fotos de las muestras".
   Se incluyen en el ZIP de fichas; el nombre debe empezar con el número
   de muestra (1.jpg, 1_2.jpg, ...).

Después de agregar fotos acá, ejecutá:

    python generar_html.py

y subí los cambios. Las fichas generadas en muestras/ muestran una galería
con todas las fotos encontradas. Si no hay fotos, la sección no aparece.
