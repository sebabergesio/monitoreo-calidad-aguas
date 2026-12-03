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
<meta name="theme-color" content="#0b1f3a">
<link rel="icon" href="../favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="../vendor/leaflet/leaflet.css">
<style>
*{{box-sizing:border-box}}
body{{margin:0;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#0f172a;background:#f6f8fb;line-height:1.5}}
.topbar{{background:radial-gradient(700px 260px at 85% -40%,#1e4d8c 0%,transparent 65%),linear-gradient(135deg,#0b1f3a,#122f52);color:#fff;padding:16px 24px;position:sticky;top:0;z-index:60;box-shadow:0 6px 18px rgba(11,31,58,.18)}}
.topbar-inner{{max-width:980px;margin:0 auto;display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between}}
.topbar h1{{font-size:1.35rem;margin:0}}
.topbar p{{margin:.25rem 0 0;color:#b9c9de;font-size:.82rem}}
.nav{{display:flex;gap:10px;flex-wrap:wrap;font-size:.8rem}}
.nav a{{color:#c7d6e8;text-decoration:none;border:1px solid rgba(255,255,255,.25);padding:5px 11px;border-radius:7px}}
.nav a:hover{{background:rgba(255,255,255,.12);color:#fff}}
.badge{{display:inline-block;padding:4px 11px;border-radius:20px;font-size:.74rem;font-weight:700;vertical-align:middle}}
.badge.excede{{background:#fee2e2;color:#b91c1c}} .badge.ok{{background:#dcfce7;color:#15803d}}
main{{max-width:980px;margin:0 auto;padding:22px}}
h2{{font-size:1.05rem;margin:0 0 14px;color:#0b1f3a;display:flex;align-items:center;gap:.5rem}}
.card{{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:20px 22px;margin-bottom:18px;box-shadow:0 2px 10px rgba(15,23,42,.05)}}
.grid{{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px}}
.campo span{{display:block;font-size:.7rem;text-transform:uppercase;letter-spacing:.05em;color:#64748b;margin-bottom:2px}}
.campo strong{{font-size:.95rem}}
table{{width:100%;border-collapse:collapse;font-size:.84rem}}
th,td{{padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:left}}
th{{background:#f1f5f9;font-size:.72rem;text-transform:uppercase;letter-spacing:.04em;color:#475569}}
tbody tr:hover{{background:#f8fbff}}
tr.excede td:last-child{{color:#b91c1c;font-weight:600}}
tr.ok td:last-child{{color:#15803d}}
tr.nd td:last-child{{color:#64748b}}
#map{{height:360px;border-radius:10px;border:1px solid #e2e8f0}}
.fotos{{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:10px}}
.fotos a{{display:block;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;background:#f1f5f9}}
.fotos img{{display:block;width:100%;height:170px;object-fit:cover}}
a{{color:#1d4ed8;text-underline-offset:3px}}
footer{{max-width:980px;margin:0 auto;padding:20px 22px 32px;color:#64748b;font-size:.78rem;border-top:1px solid #e2e8f0}}
</style>
</head>
<body>
<header class="topbar"><div class="topbar-inner">
<div><h1>Muestra {codigo} <span class="badge {cls}">{esc(estado)}</span></h1>
<p>General Obligado, Santa Fe · etiqueta original: {esc(campo['etiqueta'])}{esc(badge)}</p></div>
<nav class="nav"><a href="../index.html">Inicio</a><a href="../panel.html">Panel</a><a href="index.html">Fichas</a></nav>
</div></header>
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
    enlaces = "\n".join(
        f'<a class="ficha-link" href="{c}.html"><span class="num-ficha">{c}</span>'
        f'<span><strong>Muestra {c}</strong><small>{esc(campos[c]["localidad"])}</small></span></a>'
        for c in sorted(campos)
    )
    (SALIDA / "index.html").write_text(f"""<!DOCTYPE html>
<html lang="es"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Fichas de muestras | Monitoreo de calidad de aguas</title>
<meta name="theme-color" content="#0b1f3a">
<link rel="icon" href="../favicon.svg" type="image/svg+xml">
<style>
*{{box-sizing:border-box}}
body{{margin:0;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#0f172a;background:#f6f8fb;line-height:1.5}}
.topbar{{background:radial-gradient(700px 260px at 85% -40%,#1e4d8c 0%,transparent 65%),linear-gradient(135deg,#0b1f3a,#122f52);color:#fff;padding:16px 24px;position:sticky;top:0;z-index:60;box-shadow:0 6px 18px rgba(11,31,58,.18)}}
.topbar-inner{{max-width:980px;margin:0 auto;display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between}}
.topbar h1{{font-size:1.35rem;margin:0}}
.nav{{display:flex;gap:10px;flex-wrap:wrap;font-size:.8rem}}
.nav a{{color:#c7d6e8;text-decoration:none;border:1px solid rgba(255,255,255,.25);padding:5px 11px;border-radius:7px}}
.nav a:hover{{background:rgba(255,255,255,.12);color:#fff}}
main{{max-width:980px;margin:0 auto;padding:22px}}
.card{{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:20px 22px;box-shadow:0 2px 10px rgba(15,23,42,.05)}}
.lista{{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;margin-top:18px}}
.ficha-link{{display:flex;align-items:center;gap:12px;text-decoration:none;color:inherit;border:1px solid #e2e8f0;border-radius:10px;padding:12px;background:#fbfdff;transition:.12s}}
.ficha-link:hover{{border-color:#93c5fd;background:#f1f7ff;transform:translateY(-1px);box-shadow:0 4px 12px rgba(15,23,42,.08)}}
.num-ficha{{display:grid;place-items:center;width:34px;height:34px;border-radius:50%;background:linear-gradient(135deg,#3b82f6,#1d4ed8);color:#fff;font-weight:700;flex:none}}
.ficha-link strong{{display:block;font-size:.9rem}} .ficha-link small{{display:block;color:#64748b;font-size:.78rem}}
footer{{max-width:980px;margin:0 auto;padding:20px 22px 32px;color:#64748b;font-size:.78rem;border-top:1px solid #e2e8f0;margin-top:22px}}
</style></head><body>
<header class="topbar"><div class="topbar-inner"><h1>Fichas de muestras</h1>
<nav class="nav"><a href="../index.html">Inicio</a><a href="../panel.html">Panel</a><a href="../generador.html">Generador</a></nav></div></header>
<main><section class="card"><strong>Individuales</strong><p class="hint" style="color:#64748b;font-size:.85rem">Una página por muestra con datos de campo, resultados de laboratorio, fotos y ubicación.</p>
<div class="lista">{enlaces}</div></section></main>
<footer>General Obligado, Santa Fe · Sistema de monitoreo de calidad de aguas · UTN FRRQ</footer>
</body></html>""", encoding="utf-8")
    print(f"{len(campos)} páginas generadas en {SALIDA}")


if __name__ == "__main__":
    main()
