"""Genera una página HTML independiente por muestra en `muestras/`.

Lee:
- data/muestras_kobo.xlsx (datos de campo, etiquetas en español)
- data/muestras_laboratorio.xlsx (salida de la máquina)

Usa el mismo catálogo y orden de límites que la web. Ejecutar:
    python generar_html.py
"""
import html
import json
import re
from datetime import datetime
from pathlib import Path

from openpyxl import load_workbook

BASE = Path(__file__).resolve().parent
SALIDA = BASE / "muestras"
FOTOS = BASE / "fotos"
EXT_IMAGENES = {".jpg", ".jpeg", ".png", ".webp", ".gif"}

CATALOGO = {
    "Zn": (5, "Ley 11.220"), "Fe": (0.2, "Ley 11.220"), "Mn": (0.1, "Ley 11.220"),
    "Cu": (1, "Ley 11.220"), "Al": (0.2, "Ley 11.220 / OMS"), "Mg": (50, "Ley 11.220"),
    "Ca": (250, "Ley 11.220"), "Na": (200, "Planilla (confirmado por dirección)"),
    "Cr": (0.05, "Ley 11.220 / OMS"), "Cd": (0.005, "Planilla (confirmado por dirección)"),
    "Pb": (0.05, "Ley 11.220 (OMS: 0.01)"), "Ni": (None, "Sin límite cargado"),
    "Si": (None, "Sin límite cargado"), "K": (None, "Sin límite cargado"),
    "P": (None, "Sin límite cargado"), "Co": (None, "Sin límite cargado"),
}
ORDEN = ["Zn", "Fe", "Mn", "Cu", "Al", "Mg", "Ca", "Na", "Cr", "Cd", "Pb"]
SIMBOLOS = list(CATALOGO)


def esc(v):
    return html.escape(str(v if v is not None else "—"), quote=True)


def codigo_de(valor):
    txt = str(valor).strip()
    if len(txt) == 1 and txt.isalpha():
        return ord(txt.upper()) - 64
    return int(txt)


def leer_campos():
    ws = load_workbook(BASE / "data/muestras_kobo.xlsx", data_only=True).active
    cab = [str(c.value).strip() for c in ws[1]]
    out = {}
    for fila in ws.iter_rows(min_row=2, values_only=True):
        if not fila or all(v is None for v in fila):
            continue
        d = dict(zip(cab, fila))
        codigo = codigo_de(d["Código de muestra"])
        geo = str(d.get("Coordenadas GPS del punto de muestreo") or "").split()
        out[codigo] = {
            "codigo": codigo,
            "etiqueta": chr(64 + codigo),
            "localidad": d.get("Localidad / punto de muestreo") or "—",
            "fecha": d.get("Fecha y hora de muestreo") or "—",
            "responsable": d.get("Responsable del muestreo") or "—",
            "contexto": d.get("contexto") or "—",
            "basural": str(d.get("vinculada_basural")).strip().lower() == "si",
            "lat": geo[0] if len(geo) > 1 else "",
            "lon": geo[1] if len(geo) > 1 else "",
            "observaciones": d.get("Observaciones (opcional)") or "—",
            "foto": next((v for k, v in d.items()
                          if ("foto" in str(k).lower() or "fotograf" in str(k).lower())
                          and not str(k).lower().strip().endswith("_url")), "") or "",
            "foto_url": next((v for k, v in d.items()
                              if ("foto" in str(k).lower() or "fotograf" in str(k).lower())
                              and str(k).lower().strip().endswith("_url")), "") or "",
        }
    return out


def fotos_de(codigo, campo):
    """Fotos de una muestra: archivos en fotos/ y URLs de la columna de Kobo.

    Se admiten archivos `fotos/{codigo}.jpg`, `fotos/{codigo}_1.jpg`, etc.,
    y también el nombre de archivo que venga en la celda de la foto.
    Las URLs (http/https) se usan directamente.
    """
    encontradas = []
    vistas = set()

    def agregar(src):
        if src and src not in vistas:
            vistas.add(src)
            encontradas.append(src)

    if FOTOS.is_dir():
        for patron in (f"{codigo}.*", f"{codigo}_*.*"):
            for archivo in sorted(FOTOS.glob(patron)):
                if archivo.is_file() and archivo.suffix.lower() in EXT_IMAGENES:
                    agregar(f"../fotos/{archivo.name}")

    tokens = []
    for valor in (campo.get("foto"), campo.get("foto_url")):
        txt = str(valor or "").strip()
        if txt.startswith(("http://", "https://")):
            tokens.append(txt)
        else:
            tokens.extend(txt.replace(",", " ").replace(";", " ").split())
    for token in tokens:
        token = token.strip().strip('"\'')
        if re.match(r"^https?://", token, re.I):
            agregar(token)
        elif Path(token).suffix.lower() in EXT_IMAGENES:
            archivo = FOTOS / Path(token).name
            if archivo.is_file():
                agregar(f"../fotos/{archivo.name}")

    return encontradas


def leer_laboratorio():
    ws = load_workbook(BASE / "data/muestras_laboratorio.xlsx", data_only=True).active
    filas = list(ws.iter_rows(values_only=True))
    cab = [str(v).strip() for v in filas[0]]
    i_simbolos = {}
    i_limites = []
    for i, h in enumerate(cab):
        hn = h.lower()
        if hn == "limite":
            i_limites.append(i)
        for s in SIMBOLOS:
            if hn == f"{s.lower()} (ppm)":
                i_simbolos[s] = i

    limites = {}
    for k, i in enumerate(i_limites):
        if k < len(ORDEN):
            try:
                limites[ORDEN[k]] = float(str(filas[1][i]).replace(",", "."))
            except (ValueError, TypeError):
                pass

    medidas = {}
    for fila in filas[1:]:
        if not fila or fila[0] is None:
            continue
        codigo = codigo_de(fila[0])
        datos = {}
        for s in SIMBOLOS:
            i = i_simbolos.get(s)
            if i is None:
                continue
            txt = str(fila[i]).strip() if fila[i] is not None else ""
            if txt.upper() == "ND":
                datos[s] = None
            else:
                try:
                    datos[s] = float(txt.replace(",", "."))
                except ValueError:
                    datos[s] = None
        medidas[codigo] = {"datos": datos, "limites": limites}
    return medidas


def fila_resultado(s, valor, limite):
    if valor is None:
        estado, cls = "No detectado (ND)", "nd"
    elif limite is not None and valor > limite:
        estado, cls = "Supera el límite", "excede"
    elif limite is None:
        estado, cls = "Sin límite de referencia", "sinlimite"
    else:
        estado, cls = "Dentro de límites", "ok"
    return (
        f'<tr class="{cls}"><td><strong>{esc(s)}</strong></td>'
        f'<td>{esc(valor if valor is not None else "ND")}</td>'
        f'<td>{esc(limite if limite is not None else "—")}</td>'
        f'<td>{esc(CATALOGO[s][1])}</td><td>{esc(estado)}</td></tr>'
    )


def pagina(campo, lab):
    codigo = campo["codigo"]
    limites = lab["limites"]
    datos = lab["datos"]
    filas = "\n".join(fila_resultado(s, datos.get(s), limites.get(s)) for s in SIMBOLOS)
    excesos = [s for s in SIMBOLOS if datos.get(s) is not None and limites.get(s) is not None and datos[s] > limites[s]]
    estado = "Supera límite" if excesos else ("Dentro de límites" if datos else "Sin datos de laboratorio")
    cls = "excede" if excesos else "ok"
    badge = " · basural/RSU" if campo["basural"] else ""
    fotos = fotos_de(codigo, campo)
    galeria = ""
    if fotos:
        tarjetas = "\n".join(
            f'<a href="{esc(src)}" target="_blank" rel="noopener"><img src="{esc(src)}" '
            f'alt="Foto de la muestra {codigo}" loading="lazy" onerror="this.parentNode.remove()"></a>'
            for src in fotos
        )
        galeria = f'<section class="card"><h2>Fotos del sitio</h2><div class="fotos">{tarjetas}</div></section>'

    return f"""<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Muestra {codigo} | Monitoreo de calidad de aguas</title>
<link rel="stylesheet" href="../vendor/leaflet/leaflet.css">
<style>
*{{box-sizing:border-box}}
body{{margin:0;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#0f172a;background:#f6f8fb;line-height:1.45}}
header{{background:#0b1f3a;color:#fff;padding:18px 24px}}
header p{{margin:.2rem 0 0;color:#b9c9de;font-size:.85rem}}
main{{max-width:900px;margin:0 auto;padding:20px}}
h1{{margin:0 0 4px;font-size:1.5rem}} h2{{font-size:1.05rem;margin-top:0}}
.card{{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:18px 20px;margin-bottom:16px}}
.grid{{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}}
.campo span{{display:block;font-size:.72rem;text-transform:uppercase;letter-spacing:.04em;color:#64748b}}
.campo strong{{font-size:.95rem}}
table{{width:100%;border-collapse:collapse;font-size:.84rem}}
th,td{{padding:7px 9px;border-bottom:1px solid #e2e8f0;text-align:left}}
th{{background:#f8fafc;font-size:.72rem;text-transform:uppercase;color:#64748b}}
tr.excede td:last-child{{color:#b91c1c;font-weight:600}}
tr.ok td:last-child{{color:#15803d}}
tr.nd td:last-child{{color:#64748b}}
.badge{{display:inline-block;padding:3px 10px;border-radius:20px;font-size:.76rem;font-weight:600}}
.badge.excede{{background:#fee2e2;color:#b91c1c}} .badge.ok{{background:#dcfce7;color:#15803d}}
#map{{height:320px;border-radius:10px;border:1px solid #e2e8f0}}
.fotos{{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:10px}}
.fotos a{{display:block;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;background:#f1f5f9}}
.fotos img{{display:block;width:100%;height:170px;object-fit:cover}}
a{{color:#1d4ed8}}
footer{{max-width:900px;margin:0 auto;padding:0 20px 30px;color:#64748b;font-size:.78rem}}
</style>
</head>
<body>
<header><h1>Muestra {codigo} <span class="badge {cls}">{esc(estado)}</span></h1>
<p>PID RQMSECI596 · General Obligado, Santa Fe · etiqueta original: {esc(campo['etiqueta'])}{esc(badge)}</p></header>
<main>
<section class="card">
<h2>Datos de campo</h2>
<div class="grid">
<div class="campo"><span>Localidad / punto</span><strong>{esc(campo['localidad'])}</strong></div>
<div class="campo"><span>Contexto</span><strong>{esc(campo['contexto'])}{esc(badge)}</strong></div>
<div class="campo"><span>Fecha y hora de muestreo</span><strong>{esc(campo['fecha'])}</strong></div>
<div class="campo"><span>Responsable</span><strong>{esc(campo['responsable'])}</strong></div>
<div class="campo"><span>Coordenadas</span><strong>{esc(campo['lat'])}, {esc(campo['lon'])}</strong></div>
<div class="campo"><span>Observaciones</span><strong>{esc(campo['observaciones'])}</strong></div>
</div>
</section>
{galeria}<section class="card">
<h2>Resultados de laboratorio (ppm)</h2>
<table><thead><tr><th>Parámetro</th><th>Valor</th><th>Límite</th><th>Norma</th><th>Estado</th></tr></thead>
<tbody>{filas}</tbody></table>
</section>
<section class="card"><h2>Ubicación</h2><div id="map"></div></section>
<p><a href="../panel.html">← Volver al panel de monitoreo</a> · <a href="../index.html">Inicio</a></p>
</main>
<footer>Fuente: planilla de laboratorio (MP-AES) y exportación de KoboToolbox. Límites: Ley 11.220 / OMS 2017.</footer>
<script src="../vendor/leaflet/leaflet.js"></script>
<script>
const lat = parseFloat('{esc(campo['lat'])}'), lon = parseFloat('{esc(campo['lon'])}');
const map = L.map('map').setView([lat, lon], 11);
L.tileLayer('https://{{s}}.tile.openstreetmap.org/{{z}}/{{x}}/{{y}}.png', {{maxZoom:18, attribution:'&copy; OpenStreetMap contributors'}}).addTo(map);
fetch('../data/general_obligado.geojson').then(r => r.json()).then(j => {{
  L.geoJSON(j, {{style:{{color:'#d97706',weight:2,fillColor:'#fdba74',fillOpacity:.15}}}}).addTo(map);
}});
L.circleMarker([lat, lon], {{radius:9,color:'#111827',weight:2,fillColor:'{'#b91c1c' if excesos else '#15803d'}',fillOpacity:.95}})
  .bindPopup('<strong>Muestra {codigo}</strong><br>{esc(campo['localidad'])}').addTo(map);
</script>
</body>
</html>
"""


def main():
    SALIDA.mkdir(exist_ok=True)
    campos = leer_campos()
    laboratorio = leer_laboratorio()
    for codigo in sorted(campos):
        (SALIDA / f"{codigo}.html").write_text(pagina(campos[codigo], laboratorio[codigo]), encoding="utf-8")
    (SALIDA / "index.html").write_text(
        "<!DOCTYPE html><html lang='es'><head><meta charset='utf-8'><title>Muestras</title></head><body>"
        "<h1>Muestras individuales</h1><ul>"
        + "".join(f'<li><a href="{c}.html">Muestra {c} — {esc(campos[c]["localidad"])}</a></li>' for c in sorted(campos))
        + "</ul></body></html>", encoding="utf-8")
    print(f"{len(campos)} páginas generadas en {SALIDA}")


if __name__ == "__main__":
    main()
