"""Genera una página HTML independiente por muestra en `muestras/<anio>/`.

Acepta varios Excel de campo y de laboratorio; el año se toma del nombre del
archivo (ej. kobo_2025.xlsx), de la columna «Año» o de la fecha de muestreo.
El código identifica el SITIO y se repite entre campañas.

Uso:
    python generar_html.py
    python generar_html.py --kobo kobo_2025.xlsx kobo_2026.xlsx \
                           --lab lab_2025.xlsx lab_2026.xlsx
"""
import argparse
import html
import re
import unicodedata
from pathlib import Path

from openpyxl import load_workbook

BASE = Path(__file__).resolve().parent
SALIDA = BASE / "muestras"
FOTOS = BASE / "fotos"
EXT_IMAGENES = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
RE_ANIO = re.compile(r"(?:19|20)\d{2}")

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


def norm(v):
    """Quita tildes para comparar encabezados ('Límite' -> 'limite')."""
    s = unicodedata.normalize("NFD", str(v if v is not None else ""))
    return "".join(c for c in s if not unicodedata.combining(c)).lower().strip()


def anio_de(texto):
    m = RE_ANIO.search(str(texto if texto is not None else ""))
    return int(m.group(0)) if m else None


def codigo_de(valor):
    txt = str(valor).strip()
    if len(txt) == 1 and txt.isalpha():
        return ord(txt.upper()) - 64
    if txt.isdigit():
        return int(txt)
    return txt


def rutas_campos(rutas):
    """Yield (ruta, año del nombre)."""
    for ruta in rutas:
        yield Path(ruta), anio_de(Path(ruta).name)


def leer_campos(rutas):
    """Devuelve (anio, codigo) -> datos de campo."""
    out = {}
    for ruta, anio_archivo in rutas_campos(rutas):
        ws = load_workbook(ruta, data_only=True).active
        cab = [str(c.value).strip() if c.value is not None else "" for c in ws[1]]
        indices = {nombre: i for i, nombre in enumerate(cab)}
        for fila in ws.iter_rows(min_row=2, values_only=True):
            if not fila or all(v is None for v in fila):
                continue
            d = dict(zip(cab, fila))

            def valor(*nombres):
                for nombre in nombres:
                    i = indices.get(nombre)
                    if i is not None and fila[i] not in (None, ""):
                        return fila[i]
                return None

            codigo = codigo_de(valor("Código de muestra", "codigo_muestra", "Etiqueta"))
            anio = anio_de(valor("Año", "anio")) or anio_archivo or anio_de(valor("Fecha y hora de muestreo", "Fecha"))
            geo = str(valor("Coordenadas GPS del punto de muestreo", "start-geopoint") or "").split()
            foto = next((v for k, v in d.items()
                         if ("foto" in str(k).lower() or "fotograf" in str(k).lower())
                         and not str(k).lower().strip().endswith("_url")), "") or ""
            foto_url = next((v for k, v in d.items()
                             if ("foto" in str(k).lower() or "fotograf" in str(k).lower())
                             and str(k).lower().strip().endswith("_url")), "") or ""
            out[(anio, codigo)] = {
                "anio": anio,
                "codigo": codigo,
                "etiqueta": chr(64 + codigo) if isinstance(codigo, int) else str(codigo),
                "localidad": valor("Localidad / punto de muestreo", "localidad") or "—",
                "fecha": valor("Fecha y hora de muestreo", "Fecha") or "—",
                "responsable": valor("Responsable del muestreo", "responsable") or "—",
                "contexto": d.get("contexto") or d.get("tipo_fuente") or "—",
                "basural": str(d.get("vinculada_basural")).strip().lower() == "si",
                "lat": geo[0] if len(geo) > 1 else "",
                "lon": geo[1] if len(geo) > 1 else "",
                "observaciones": valor("Observaciones (opcional)", "observaciones") or "—",
                "foto": foto,
                "foto_url": foto_url,
            }
    return out


def fotos_de(codigo, campo):
    """Fotos de una muestra: archivos en fotos/ y URLs de la columna de Kobo."""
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
                    agregar(f"../../fotos/{archivo.name}")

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
                agregar(f"../../fotos/{archivo.name}")

    return encontradas


def leer_laboratorio(rutas, limites_globales):
    """Devuelve ((anio, codigo) -> {datos, limites}, pendientes)."""
    medidas = {}
    pendientes = {}
    for ruta, anio_archivo in rutas_campos(rutas):
        ws = load_workbook(ruta, data_only=True).active
        filas = list(ws.iter_rows(values_only=True))
        if not filas:
            continue
        cab = [str(v).strip() if v is not None else "" for v in filas[0]]
        i_simbolos = {}
        i_limites = []
        i_anio = None
        for i, h in enumerate(cab):
            hn = norm(h)
            if hn == "limite":
                i_limites.append(i)
            if hn in ("ano", "anio"):
                i_anio = i
            for s in SIMBOLOS:
                if hn == f"{s.lower()} (ppm)":
                    i_simbolos[s] = i

        limites = {}
        for k, i in enumerate(i_limites):
            if k < len(ORDEN):
                try:
                    limites[ORDEN[k]] = float(str(filas[1][i]).replace(",", "."))
                except (ValueError, TypeError, IndexError):
                    pass
        for s, v in limites.items():
            if limites_globales.get(s) is None:
                limites_globales[s] = v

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
            anio = anio_de(fila[i_anio]) if i_anio is not None else None
            anio = anio or anio_archivo
            registro = {"datos": datos, "limites": limites_globales}
            if anio is None:
                pendientes[codigo] = registro
            else:
                medidas[(anio, codigo)] = registro
    return medidas, pendientes


def resolver_pendientes(medidas, pendientes, campos):
    anios_por_codigo = {}
    for (anio, codigo) in campos:
        if anio is not None:
            anios_por_codigo.setdefault(codigo, set()).add(anio)
    for codigo, registro in list(pendientes.items()):
        anios = anios_por_codigo.get(codigo, set())
        if len(anios) == 1:
            anio = next(iter(anios))
            medidas[(anio, codigo)] = registro
            del pendientes[codigo]


def fila_resultado(s, valor, limite, medido=True):
    if not medido:
        return (
            f'<tr class="sindatos"><td><strong>{esc(s)}</strong></td>'
            f'<td>—</td><td>{esc(limite if limite is not None else "—")}</td>'
            f'<td>{esc(CATALOGO[s][1])}</td><td>Sin datos de laboratorio</td></tr>'
        )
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
    anio = campo["anio"]
    anio_txt = anio if anio is not None else "—"
    limites = lab["limites"]
    datos = lab["datos"]
    filas = "\n".join(fila_resultado(s, datos.get(s), limites.get(s), s in datos) for s in SIMBOLOS)
    excesos = [s for s in SIMBOLOS if datos.get(s) is not None and limites.get(s) is not None and datos[s] > limites[s]]
    if excesos:
        estado, cls = "Supera límite", "excede"
    elif datos:
        estado, cls = "Dentro de límites", "ok"
    else:
        estado, cls = "Sin datos de laboratorio", "sinlab"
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
<title>Muestra {codigo} · {esc(anio_txt)} | Monitoreo de calidad de aguas</title>
<meta name="theme-color" content="#0b1f3a">
<link rel="icon" href="../../favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="../../vendor/leaflet/leaflet.css">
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
.badge.sinlab{{background:#e2e8f0;color:#475569}}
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
<div><h1>Muestra {codigo} · {esc(anio_txt)} <span class="badge {cls}">{esc(estado)}</span></h1>
<p>General Obligado, Santa Fe · etiqueta original: {esc(campo['etiqueta'])}{esc(badge)}</p></div>
<nav class="nav"><a href="../../index.html">Inicio</a><a href="../../panel.html">Panel</a><a href="../index.html">Fichas</a></nav>
</div></header>
<main>
<section class="card">
<h2>Datos de campo</h2>
<div class="grid">
<div class="campo"><span>Año</span><strong>{esc(anio_txt)}</strong></div>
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
<p><a href="../../panel.html">← Volver al panel de monitoreo</a> · <a href="../index.html">Fichas</a> · <a href="../../index.html">Inicio</a></p>
</main>
<footer>Fuente: planilla de laboratorio (MP-AES) y exportación de KoboToolbox. Límites: Ley 11.220 / OMS 2017.</footer>
<script src="../../vendor/leaflet/leaflet.js"></script>
<script>
const lat = parseFloat('{esc(campo['lat'])}'), lon = parseFloat('{esc(campo['lon'])}');
const map = L.map('map').setView([lat, lon], 11);
L.tileLayer('https://{{s}}.tile.openstreetmap.org/{{z}}/{{x}}/{{y}}.png', {{maxZoom:18, attribution:'&copy; OpenStreetMap contributors'}}).addTo(map);
fetch('../../data/general_obligado.geojson').then(r => r.json()).then(j => {{
  L.geoJSON(j, {{style:{{color:'#d97706',weight:2,fillColor:'#fdba74',fillOpacity:.15}}}}).addTo(map);
}});
L.circleMarker([lat, lon], {{radius:9,color:'#111827',weight:2,fillColor:'{'#b91c1c' if excesos else '#15803d'}',fillOpacity:.95}})
  .bindPopup('<strong>Muestra {codigo} · {esc(anio_txt)}</strong><br>{esc(campo['localidad'])}').addTo(map);
</script>
</body>
</html>
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--kobo", nargs="+", default=[str(BASE / "data/muestras_kobo.xlsx")],
                        help="Excels de campo (uno o varios).")
    parser.add_argument("--lab", nargs="+", default=[str(BASE / "data/muestras_laboratorio.xlsx")],
                        help="Excels de laboratorio (uno o varios).")
    args = parser.parse_args()

    limites = {}
    campos = leer_campos(args.kobo)
    laboratorio, pendientes = leer_laboratorio(args.lab, limites)
    resolver_pendientes(laboratorio, pendientes, campos)

    if pendientes:
        lista = ', '.join(map(str, sorted(pendientes, key=str)[:12]))
        print(f"AVISO: {len(pendientes)} código(s) de laboratorio sin año inequívoco: {lista}")
        print("      Poné el año en el nombre del archivo.")

    SALIDA.mkdir(exist_ok=True)
    generados = []
    for (anio, codigo), campo in sorted(campos.items(), key=lambda kv: (kv[0][0] or 0, kv[0][1])):
        lab = laboratorio.get((anio, codigo), {"datos": {}, "limites": limites})
        destino = SALIDA / (str(anio) if anio is not None else "sin-anio")
        destino.mkdir(exist_ok=True)
        (destino / f"{codigo}.html").write_text(pagina(campo, lab), encoding="utf-8")
        generados.append((anio, codigo, campo))

    por_anio = {}
    for anio, codigo, campo in generados:
        por_anio.setdefault(anio, []).append((codigo, campo))

    bloques = []
    for anio in sorted(por_anio, key=lambda a: (a is None, a or 0)):
        carpeta = str(anio) if anio is not None else "sin-anio"
        enlaces = "\n".join(
            f'<a class="ficha-link" href="{esc(carpeta)}/{esc(codigo)}.html">'
            f'<span class="num-ficha">{esc(codigo)}</span>'
            f'<span><strong>Muestra {esc(codigo)}</strong><small>{esc(c["localidad"])}</small></span></a>'
            for codigo, c in sorted(por_anio[anio])
        )
        titulo = esc(anio if anio is not None else "Sin año")
        bloques.append(f'<h3 style="margin:18px 0 8px;font-size:.95rem;color:#0b1f3a">Año {titulo}</h3>'
                       f'<div class="lista">{enlaces}</div>')

    # Compatibilidad: los QR impresos antes apuntan a muestras/N.html.
    # Esa ruta sigue existiendo y lleva a la ficha del último año (con links
    # a los demás años del mismo sitio).
    por_codigo = {}
    for anio, codigo, _campo in generados:
        por_codigo.setdefault(codigo, []).append(anio)
    for codigo, anios in por_codigo.items():
        con_anio = sorted(a for a in anios if a is not None)
        destino = f"{con_anio[-1]}/{codigo}.html" if con_anio else f"sin-anio/{codigo}.html"
        enlaces = "\n".join(
            f'<li><a href="{esc(a)}/{esc(codigo)}.html">Año {esc(a)}</a></li>'
            for a in con_anio
        ) or f'<li><a href="sin-anio/{esc(codigo)}.html">Sin año</a></li>'
        (SALIDA / f"{codigo}.html").write_text(f"""<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8">
<meta http-equiv="refresh" content="0; url={esc(destino)}">
<title>Muestra {esc(codigo)}</title></head><body>
<p>Redirigiendo a la <a href="{esc(destino)}">ficha de la muestra {esc(codigo)}</a>…</p>
<ul>{enlaces}</ul>
<script>location.replace('{esc(destino)}')</script>
</body></html>""", encoding="utf-8")

    (SALIDA / "index.html").write_text(f"""<!DOCTYPE html>
<html lang="es"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Fichas de muestras | Monitoreo de calidad de aguas</title>
<meta name="theme-color" content="#0b1f3a">
<link rel="icon" href="../favicon.svg" type="image/svg+xml">
<style>
*{{box-sizing:border-box}}
body{{margin:0;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#0f172a;background:#f6f8fb;line-height:1.5}}
.topbar{{background:radial-gradient(700px 260px at 85% -40%,#1e4d8c 0%,transparent 65%),linear-gradient(135deg,#0b1f3a,#122f52);color:#fff;padding:16px 24px;position:sticky;top:0;z-index:60}}
.topbar-inner{{max-width:980px;margin:0 auto;display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between}}
.topbar h1{{font-size:1.35rem;margin:0}}
.nav{{display:flex;gap:10px;flex-wrap:wrap;font-size:.8rem}}
.nav a{{color:#c7d6e8;text-decoration:none;border:1px solid rgba(255,255,255,.25);padding:5px 11px;border-radius:7px}}
main{{max-width:980px;margin:0 auto;padding:22px}}
.card{{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:20px 22px;box-shadow:0 2px 10px rgba(15,23,42,.05)}}
.lista{{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}}
.ficha-link{{display:flex;align-items:center;gap:12px;text-decoration:none;color:inherit;border:1px solid #e2e8f0;border-radius:10px;padding:12px;background:#fbfdff;transition:.12s}}
.ficha-link:hover{{border-color:#93c5fd;background:#f1f7ff}}
.num-ficha{{display:grid;place-items:center;width:34px;height:34px;border-radius:50%;background:linear-gradient(135deg,#3b82f6,#1d4ed8);color:#fff;font-weight:700;flex:none}}
.ficha-link strong{{display:block;font-size:.9rem}} .ficha-link small{{display:block;color:#64748b;font-size:.78rem}}
footer{{max-width:980px;margin:0 auto;padding:20px 22px 32px;color:#64748b;font-size:.78rem;border-top:1px solid #e2e8f0;margin-top:22px}}
</style></head><body>
<header class="topbar"><div class="topbar-inner"><h1>Fichas de muestras</h1>
<nav class="nav"><a href="../index.html">Inicio</a><a href="../panel.html">Panel</a><a href="../generador.html">Generador</a></nav></div></header>
<main><section class="card"><strong>Individuales por año y sitio</strong>
<p class="hint" style="color:#64748b;font-size:.85rem">Una página por campaña y punto de muestreo con datos de campo, resultados, fotos y ubicación.</p>
{''.join(bloques)}</section></main>
<footer>General Obligado, Santa Fe · Sistema de monitoreo de calidad de aguas · UTN FRRQ</footer>
</body></html>""", encoding="utf-8")

    print(f"{len(generados)} páginas generadas en {SALIDA} (agrupadas por año)")


if __name__ == "__main__":
    main()
