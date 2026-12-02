"""Genera el archivo de campo de ejemplo a partir de la plantilla de Kobo.

Toma:
- plantilla: Monitoreo_de_calidad_de_aguas...xlsx (export de Kobo con 1 fila de prueba)
- laboratorio: data/muestras_laboratorio.xlsx (salida de la máquina: etiqueta + concentraciones + límites)
- metadata de campo: diccionario METADATOS (la máquina no entrega localidad/fecha/observaciones)
- GPS aproximado: diccionario COORDS (estimado del mapa de la JIT)

Produce: data/muestras_kobo.xlsx con 18 filas y sin el registro de prueba.
"""
from datetime import datetime
from pathlib import Path

from openpyxl import load_workbook

BASE = Path(__file__).resolve().parent
PLANTILLA = Path(r"C:\Users\Sebas\Downloads\Monitoreo_de_calidad_de_aguas_-_Registro_de_campo_-_all_versions_-_labels_-_2026-12-02-15-33-13.xlsx")
LAB = BASE / "data/muestras_laboratorio.xlsx"
SALIDA = BASE / "data/muestras_kobo.xlsx"

# Datos de campo que la máquina NO entrega (se agregaban a mano en el Excel original).
# Se guardan acá para regenerar el Excel de campo sin depender de esas columnas.
METADATOS = {
    "A": ("Reconquista", "2025-09-26", "Profundidad: 18 m"),
    "B": ("Reconquista", "2025-09-26", "Profundidad: 10 m"),
    "C": ("Reconquista", "2025-09-26", "Profundidad: 22 m (Flia. Sponton)"),
    "D": ("Reconquista", "2025-09-26", "Profundidad: 24 m (GIRSU)"),
    "E": ("Avellaneda", "2025-10-02", "Tratamiento de efluentes (Presencia de tortugas y yacarés)"),
    "F": ("Avellaneda", "2025-10-02", "Casa de Giménez, Mirta"),
    "G": ("Avellaneda", "2025-10-02", "Planta de clorificación del municipio"),
    "H": ("Guadalupe Norte", "2025-11-05", "Establecimiento de Nelva Vónica"),
    "I": ("Las Garzas", "2025-11-05", "Agua de lluvia estancada"),
    "J": ("Villa Ocampo", "2025-11-05", "GIRSU"),
    "K": ("Tacuarendí", "2025-11-05", "Pileta de planta papelera"),
    "L": ("Tacuarendí", "2025-11-05", "A pasos de la papelera (No se sabe si es potable)"),
    "M": ("San Antonio", "2025-11-05", "A 200 m de un basural"),
    "N": ("Las Toscas", "2025-11-05", "Molino al lado de un basural"),
    "O": ("Reconquista", "2026-02-02", "Profundidad: 26 m (Calle 20 5200)"),
    "P": ("Reconquista", "2026-02-02", "Profundidad: 12,5 m (Calle 20 5100)"),
    "Q": ("Malabrigo", "2026-02-02", "Profundidad: 26 m (Zona rural, Colonia Ella)"),
    "R": ("Reconquista", "2026-02-02", "Profundidad: 25 m (B° Las Lilas, casa de Cintia Ramel)"),
}

COORDS = {
    1: ("-29.150", "-59.650"), 2: ("-29.142", "-59.648"),
    3: ("-29.146", "-59.640"), 4: ("-29.138", "-59.645"),
    5: ("-29.120", "-59.660"), 6: ("-29.114", "-59.656"),
    7: ("-29.110", "-59.650"), 8: ("-28.945", "-59.564"),
    9: ("-28.847", "-59.500"), 10: ("-28.487", "-59.355"),
    11: ("-28.418", "-59.257"), 12: ("-28.415", "-59.250"),
    13: ("-28.384", "-59.264"), 14: ("-28.355", "-59.259"),
    15: ("-29.155", "-59.655"), 16: ("-29.130", "-59.637"),
    17: ("-29.349", "-59.970"), 18: ("-29.160", "-59.630"),
}

CONTEXTO = {
    "A": "Pozo", "B": "Pozo", "C": "Pozo", "D": "Basural / RSU",
    "E": "Residual", "F": "Pozo", "G": "Pozo", "H": "Pozo",
    "I": "Basural / RSU", "J": "Basural / RSU", "K": "Industrial",
    "L": "Industrial", "M": "Basural / RSU", "N": "Basural / RSU",
    "O": "Pozo", "P": "Pozo", "Q": "Pozo", "R": "Pozo",
}


def main():
    ws_lab = load_workbook(LAB, data_only=True)["Hoja1"]
    filas_lab = list(ws_lab.iter_rows(min_row=2, max_row=19, values_only=True))

    wb = load_workbook(PLANTILLA)
    ws = wb.active
    cabeceras = [c.value for c in ws[1]]
    ws.delete_rows(2, ws.max_row)

    indices = {str(nombre).strip(): i for i, nombre in enumerate(cabeceras)}

    def poner(fila, etiqueta, valor):
        i = indices.get(etiqueta)
        if i is not None:
            fila[i] = valor

    for n, fila_lab in enumerate(filas_lab, start=1):
        et = str(fila_lab[0]).strip()
        codigo = n
        localidad, fecha_txt, observaciones = METADATOS[et]
        lat, lon = COORDS[codigo]
        alt, prec = "0", "20"
        fecha = datetime.strptime(fecha_txt, "%Y-%m-%d")
        geo = f"{lat} {lon} {alt} {prec}"
        contexto = CONTEXTO[et]

        fila = [None] * len(cabeceras)
        poner(fila, "start-geopoint", geo)
        poner(fila, "_start-geopoint_latitude", lat)
        poner(fila, "_start-geopoint_longitude", lon)
        poner(fila, "_start-geopoint_altitude", alt)
        poner(fila, "_start-geopoint_precision", prec)
        poner(fila, "Código de muestra", codigo)
        poner(fila, "Subcódigo (generado automáticamente)", "M-" + fecha.strftime("%d%m%y") + "-1200")
        poner(fila, "Fecha y hora de muestreo", fecha_txt)
        poner(fila, "Localidad / punto de muestreo", localidad)
        poner(fila, "Coordenadas GPS del punto de muestreo", geo)
        poner(fila, "_Coordenadas GPS del punto de muestreo_latitude", lat)
        poner(fila, "_Coordenadas GPS del punto de muestreo_longitude", lon)
        poner(fila, "_Coordenadas GPS del punto de muestreo_altitude", alt)
        poner(fila, "_Coordenadas GPS del punto de muestreo_precision", prec)
        poner(fila, "Responsable del muestreo", "Equipo de investigacion")
        poner(fila, "Observaciones (opcional)", observaciones)
        poner(fila, "Confirmo que los datos de campo registrados son correctos y completos.", "OK")
        poner(fila, "_index", codigo)

        fila += [contexto, "Si" if contexto == "Basural / RSU" else "No"]
        ws.append(fila)

    ws.cell(1, len(cabeceras) + 1, "contexto")
    ws.cell(1, len(cabeceras) + 2, "vinculada_basural")
    wb.save(SALIDA)
    print(f"{SALIDA.name}: {len(filas_lab)} muestras, {ws.max_column} columnas")


if __name__ == "__main__":
    main()
