"""Descarga las geometrías oficiales y las librerías para la web de monitoreo.

Fuentes:
- Georef (JGM): https://apis.datos.gob.ar/georef/
- Leaflet, PapaParse, SheetJS, qrcodejs, Chart.js (CDNs públicos)

Ejecutar una sola vez: python descargar_recursos.py
"""
import json
import urllib.request
from pathlib import Path

BASE = Path(__file__).resolve().parent
LIBS = {
    "vendor/leaflet/leaflet.css": "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css",
    "vendor/leaflet/leaflet.js": "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js",
    "vendor/leaflet/images/layers.png": "https://unpkg.com/leaflet@1.9.4/dist/images/layers.png",
    "vendor/leaflet/images/layers-2x.png": "https://unpkg.com/leaflet@1.9.4/dist/images/layers-2x.png",
    "vendor/leaflet/images/marker-icon.png": "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
    "vendor/leaflet/images/marker-icon-2x.png": "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
    "vendor/leaflet/images/marker-shadow.png": "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
    "js/papaparse.min.js": "https://cdn.jsdelivr.net/npm/papaparse@5.4.1/papaparse.min.js",
    "js/xlsx.full.min.js": "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js",
    "js/qrcode.min.js": "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js",
    "js/chart.umd.min.js": "https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js",
}


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=60) as response:
        return response.read()


def save_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{path.name}: {len(data.get('features', []))} features, {path.stat().st_size} bytes")


def entidad_de_ndjson(url, nombre, provincia=None):
    """Busca una entidad en el NDJSON completo (único formato con geometría sin simplificar)."""
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=240) as response:
        for linea in response:
            if not linea.strip():
                continue
            try:
                entidad = json.loads(linea)
            except ValueError:
                continue
            if entidad.get("nombre") != nombre:
                continue
            if provincia and (entidad.get("provincia") or {}).get("nombre") != provincia:
                continue
            return entidad
    raise ValueError(f"No se encontró {nombre} en {url}")


def feature_de(entidad):
    props = {k: v for k, v in entidad.items() if k != "geometria"}
    return {"type": "Feature", "properties": props, "geometry": entidad["geometria"]}


def main():
    go = entidad_de_ndjson(
        "https://apis.datos.gob.ar/georef/api/v2.0/departamentos.ndjson",
        "General Obligado", "Santa Fe")
    save_json(BASE / "data/general_obligado.geojson", {"type": "FeatureCollection", "features": [feature_de(go)]})

    sf = entidad_de_ndjson(
        "https://apis.datos.gob.ar/georef/api/v2.0/provincias.ndjson", "Santa Fe")
    save_json(BASE / "data/santa_fe.geojson", {"type": "FeatureCollection", "features": [feature_de(sf)]})

    for relative, url in LIBS.items():
        path = BASE / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        content = fetch(url)
        path.write_bytes(content)
        print(f"{relative}: {len(content)} bytes")


if __name__ == "__main__":
    main()
