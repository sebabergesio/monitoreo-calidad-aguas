"""Normaliza los Excel reales de KoboToolbox y laboratorio.

Entradas (por defecto en data/raw/):
- "Datos Muestras - COMPAÑERO.xlsx": campaña 2025. Hoja de campo + hoja
  "Datos completos compañero" con los resultados de laboratorio y la columna
  "Código de muestra (mío)" que mapea las etiquetas A–R con el código de Kobo.
- "Datos Muestras - MIO.xlsx": campaña 2026 (muestreos de diciembre).

Salidas:
- data/muestras_kobo.xlsx   (ambos años, con columna Año)
- data/muestras_laboratorio.xlsx (resultados 2025 por código de Kobo, con Año)

Uso:
    python generar_kobo.py
    python generar_kobo.py --companero ruta.xlsx --mio ruta.xlsx
"""
import argparse
import re
from datetime import datetime
from pathlib import Path

from openpyxl import Workbook, load_workbook

BASE = Path(__file__).resolve().parent
RAW = BASE / "data" / "raw"
DATOS = BASE / "data"

# Puntos que no tienen código en el export de Kobo. Se les asigna uno libre y
# se usa el GPS aproximado que tenía el proyecto (estimado del mapa de la JIT).
# I=16 (Las Garzas), O=17 (Calle 20 5200), P=18 (Calle 20 5100); Q se omite.
AGREGADOS = {
    "I": (16, 2025, "-28.847", "-59.500", "Basural / RSU", "Si"),
    "O": (17, 2026, "-29.192916571995518", "-59.654492949081174", "Pozo", "No"),
    "P": (18, 2026, "-29.191601898278027", "-59.65432644652767", "Pozo", "No"),
}

CABECERA_KOBO = [
    "Código de muestra", "Subcódigo (generado automáticamente)", "Fecha y hora de muestreo",
    "Localidad / punto de muestreo", "Coordenadas GPS del punto de muestreo",
    "Responsable del muestreo", "Fotografía del sitio (opcional)",
    "Fotografía del sitio (opcional)_URL", "Observaciones (opcional)",
    "contexto", "vinculada_basural", "Año",
]
CABECERA_LAB = [
    "Etiqueta", "Zn (ppm)", "Si (ppm)", "Fe (ppm)", "Cu (ppm)", "Ni (ppm)", "K (ppm)",
    "Mg (ppm)", "Mn (ppm)", "Cr (ppm)", "Al (ppm)", "Ca (ppm)", "Na (ppm)", "P (ppm)",
    " Cd (ppm)", "Co (ppm)", "Pb (ppm)",
    *["Límite"] * 11, "Año",
]


def texto(v):
    return "" if v is None else str(v).strip()


def fecha_iso(v):
    """Normaliza fechas de Kobo (datetime o 'dd/mm/aaaa - h:mm:ss') a ISO."""
    if isinstance(v, datetime):
        return v.strftime("%Y-%m-%dT%H:%M")
    s = texto(v)
    if not s:
        return ""
    m = re.match(r"(\d{1,2})/(\d{1,2})/(\d{4})\s*-\s*(\d{1,2}):(\d{2})", s)
    if m:
        d, mo, a, h, mi = map(int, m.groups())
        return f"{a:04d}-{mo:02d}-{d:02d}T{h:02d}:{mi:02d}"
    try:
        return datetime.fromisoformat(s).strftime("%Y-%m-%dT%H:%M")
    except ValueError:
        return s


def contexto_de(tipo_fuente, observaciones):
    """Contexto y marca de basural/RSU a partir del tipo de fuente y observaciones."""
    tf = texto(tipo_fuente).lower()
    obs = texto(observaciones).lower()
    if "basural" in tf or "basural" in obs or "girsu" in obs or "papelera" in obs:
        return "Basural / RSU", "Si"
    if "residual" in tf or "efluente" in obs:
        return "Residual", "No"
    if "industrial" in tf or "industrial" in obs or "reciclaje" in obs or "clorific" in obs:
        return "Industrial", "No"
    if "domiciliaria" in tf:
        return "Domiciliaria", "No"
    if "pozo" in tf or "pozo" in obs or "canilla" in obs:
        return "Pozo", "No"
    return tf.capitalize() or "Pozo", "No"


def hoja_de(wb, fragmento):
    """Busca una hoja por fragmento de nombre, sin depender de tildes."""
    for ws in wb.worksheets:
        if fragmento.lower() in ws.title.lower():
            return ws
    return None


def filas_objetos(ws, anio=None):
    filas = list(ws.iter_rows(values_only=True))
    cab = [texto(c) for c in filas[0]]
    for fila in filas[1:]:
        if not fila or all(v is None for v in fila):
            continue
        d = dict(zip(cab, fila))
        if anio is not None:
            d["Año"] = anio
        yield d


def importar(ruta_companero, ruta_mio):
    wb_comp = load_workbook(ruta_companero, data_only=True)
    ws_campo = wb_comp.worksheets[0]
    ws_lab = hoja_de(wb_comp, "completo")
    if ws_lab is None:
        raise ValueError("No se encontró la hoja 'Datos completos compañero'")

    # Etiqueta A–R -> código real de Kobo (columna "Código de muestra (mío)").
    mapping = {}
    tipos = {}
    for fila in filas_objetos(ws_lab):
        etiqueta = texto(fila.get("Etiqueta"))
        codigo = texto(fila.get("Código de muestra (mío)"))
        if etiqueta and codigo.isdigit():
            mapping[etiqueta] = int(codigo)
        if etiqueta:
            tipos[etiqueta] = fila.get("Tipo de Fuente") or ""

    campo = []

    def agregar_campo(fila, anio, tipo_fuente=""):
        codigo = texto(fila.get("Código de muestra"))
        if not codigo:
            return
        obs = texto(fila.get("Observaciones (opcional)"))
        contexto, basural = contexto_de(tipo_fuente, obs)
        campo.append([
            codigo,
            texto(fila.get("Subcódigo (generado automáticamente)")),
            fecha_iso(fila.get("Fecha y hora de muestreo")),
            texto(fila.get("Localidad / punto de muestreo")),
            texto(fila.get("Coordenadas GPS del punto de muestreo")),
            texto(fila.get("Responsable del muestreo")),
            texto(fila.get("Fotografía del sitio (opcional)")),
            texto(fila.get("Fotografía del sitio (opcional)_URL")),
            obs, contexto, basural, anio,
        ])

    # Compañero = 2025 (según indicó el usuario).
    for fila in filas_objetos(ws_campo):
        sub = texto(fila.get("Subcódigo (generado automáticamente)"))
        agregar_campo(fila, 2025, tipos.get(sub, ""))

    # Míos = 2026 (muestreos de diciembre).
    wb_mio = load_workbook(ruta_mio, data_only=True)
    for fila in filas_objetos(wb_mio.worksheets[0]):
        agregar_campo(fila, 2026)

    # Puntos sin registro en Kobo: se agregan con código asignado y GPS viejo.
    for etiqueta, (codigo, anio, lat, lon, contexto, basural) in AGREGADOS.items():
        fila_lab = next((f for f in ws_lab.iter_rows(min_row=2, values_only=True)
                         if f and texto(f[0]) == etiqueta), None)
        if fila_lab is None:
            continue
        obs = texto(fila_lab[4]).replace("Calle 20", "Pje. 20")
        campo.append([
            codigo, etiqueta, str(fila_lab[3])[:10], texto(fila_lab[2]),
            f"{lat} {lon} 0 20", "Equipo de investigacion", "", "",
            obs, contexto, basural, anio,
        ])

    # Laboratorio: una fila por etiqueta con código de Kobo conocido.
    # Las 11 columnas "Límite" se leen por posición (el dict por nombre
    # sobrescribiría las repetidas).
    lab = []
    cab_lab = [texto(c) for c in next(ws_lab.iter_rows(values_only=True))]
    i_codigo = next(i for i, h in enumerate(cab_lab) if "Código de muestra" in h and "mío" in h.lower())
    for fila in ws_lab.iter_rows(min_row=2, values_only=True):
        if not fila or all(v is None for v in fila):
            continue
        etiqueta = texto(fila[0])
        if etiqueta in AGREGADOS:
            codigo, anio = AGREGADOS[etiqueta][0], AGREGADOS[etiqueta][1]
        else:
            crudo = texto(fila[i_codigo])
            if not crudo.isdigit():
                continue  # Q sigue sin código de Kobo
            codigo, anio = int(crudo), 2025
        # En la hoja combinada: 0=Etiqueta, 1-4=metadatos, 5-20=concentraciones,
        # 21-31=los 11 límites, 32=código de Kobo.
        lab.append([codigo, *fila[5:32], anio])

    DATOS.mkdir(exist_ok=True)
    wb_out = Workbook()
    ws = wb_out.active
    ws.title = "Campo"
    ws.append(CABECERA_KOBO)
    for fila in campo:
        ws.append(fila)
    wb_out.save(DATOS / "muestras_kobo.xlsx")

    wb_out = Workbook()
    ws = wb_out.active
    ws.title = "Laboratorio"
    ws.append(CABECERA_LAB)
    for fila in lab:
        ws.append(fila)
    wb_out.save(DATOS / "muestras_laboratorio.xlsx")

    anios = {}
    for fila in campo:
        anios[fila[-1]] = anios.get(fila[-1], 0) + 1
    print(f"Kobo: {len(campo)} registros {anios}")
    print(f"Laboratorio: {len(lab)} muestras")
    sin_codigo = [texto(f.get('Etiqueta')) for f in filas_objetos(ws_lab)
                  if texto(f.get('Etiqueta')) and texto(f.get('Etiqueta')) not in mapping
                  and texto(f.get('Etiqueta')) not in AGREGADOS]
    if sin_codigo:
        print(f"Sin código de Kobo (se omiten): {', '.join(sin_codigo)}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--companero", default=str(RAW / "Datos Muestras - COMPAÑERO.xlsx"))
    parser.add_argument("--mio", default=str(RAW / "Datos Muestras - MIO.xlsx"))
    args = parser.parse_args()
    importar(Path(args.companero), Path(args.mio))


if __name__ == "__main__":
    main()
