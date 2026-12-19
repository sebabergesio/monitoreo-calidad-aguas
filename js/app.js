/* Monitoreo de calidad de aguas - web de cruce, mapa, gráficos y QR.
 * Todo corre en el navegador. No hay backend ni envío de datos a servidores.
 * Varios archivos por selector: el año se toma del nombre del archivo y el
 * código de muestra identifica el SITIO (se repite entre campañas). */

/* Catálogo de parámetros (cerrado con la directora del proyecto).
 * Fuente: informe JIT + planilla de laboratorio. */
const CATALOGO = {
  Zn: { limite: 5, norma: 'Ley 11.220' },
  Fe: { limite: 0.2, norma: 'Ley 11.220' },
  Mn: { limite: 0.1, norma: 'Ley 11.220' },
  Cu: { limite: 1, norma: 'Ley 11.220' },
  Al: { limite: 0.2, norma: 'Ley 11.220 / OMS' },
  Mg: { limite: 50, norma: 'Ley 11.220' },
  Ca: { limite: 250, norma: 'Ley 11.220' },
  Na: { limite: 200, norma: 'Planilla (confirmado por dirección)' },
  Cr: { limite: 0.05, norma: 'Ley 11.220 / OMS' },
  Cd: { limite: 0.005, norma: 'Planilla (confirmado por dirección)' },
  Pb: { limite: 0.05, norma: 'Ley 11.220 (OMS: 0.01)' },
  Ni: { limite: null, norma: 'Sin límite cargado' },
  Si: { limite: null, norma: 'Sin límite cargado' },
  K: { limite: null, norma: 'Sin límite cargado' },
  P: { limite: null, norma: 'Sin límite cargado' },
  Co: { limite: null, norma: 'Sin límite cargado' }
};

/* Orden de las 11 columnas "Límite" en la planilla de laboratorio (V1:AF1). */
const ORDEN_LIMITES = ['Zn', 'Fe', 'Mn', 'Cu', 'Al', 'Mg', 'Ca', 'Na', 'Cr', 'Cd', 'Pb'];

/* Normalización de símbolos: "zn" -> "Zn", "K" -> "K". */
const SIMBOLOS = Object.fromEntries(Object.keys(CATALOGO).map((s) => [s.toUpperCase(), s]));

/* Plantillas descargables: encabezados exactos + una fila de ejemplo.
 * La columna Año permite fijar el año por fila; si falta, se toma del nombre
 * del archivo y, en Kobo, de la fecha de muestreo. */
const CABECERA_KOBO = [
  'Código de muestra', 'Subcódigo (generado automáticamente)', 'Fecha y hora de muestreo',
  'Localidad / punto de muestreo', 'Coordenadas GPS del punto de muestreo',
  'Responsable del muestreo', 'contexto', 'vinculada_basural',
  'Fotografía del sitio (opcional)', 'Fotografía del sitio (opcional)_URL', 'Observaciones (opcional)', 'Año'
];
const EJEMPLO_KOBO = [
  '1', 'M-260925-1200', '2025-09-26', 'Reconquista', '-29.150 -59.650 0 20',
  'Equipo de campo', 'Pozo', 'No', '', '', 'Profundidad: 18 m', '2025'
];
const CABECERA_LAB = ['Etiqueta', ...Object.keys(CATALOGO).map((s) => `${s} (ppm)`), ...ORDEN_LIMITES.map(() => 'Límite'), 'Año'];
const EJEMPLO_LAB = [
  'A',
  ...Object.keys(CATALOGO).map((s) => (s === 'Co' ? 'ND' : '0.00')),
  ...ORDEN_LIMITES.map((s) => (CATALOGO[s].limite == null ? '' : String(CATALOGO[s].limite))),
  '2025'
];

const state = {
  kobo: [],            // filas de campo, cada una con _anio
  lab: {},             // anio -> codigo -> { simbolo: {valor, nd} }
  etiquetas: {},       // anio -> codigo -> texto original de la columna Etiqueta
  limites: {},         // simbolo -> número (comunes a todos los años)
  labPendiente: {},    // códigos de laboratorio cuyo año aún no se resolvió
  etiquetasPendiente: {},
  qrUrls: {},          // anio -> codigo -> URL fija leída de la plantilla única
  archivos: { kobo: new Set(), lab: new Set(), unico: new Set() },
  muestras: [],        // filas ya cruzadas (una por año y sitio)
  filtroBasural: false,
  filtroAnioMapa: null,
  mapa: null,
  minimapa: null,
  capaGo: null,
  capaSf: null,
  capaMuestras: null,
  charts: {}
};

const $ = (id) => document.getElementById(id);
const norm = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const escapeHtml = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

/* Fotos de una muestra: URLs de Kobo o nombres de archivo en la carpeta fotos/. */
function fotosDe(...valores) {
  const tokens = [];
  valores.forEach((v) => {
    const txt = String(v == null ? '' : v).trim();
    if (!txt) return;
    if (/^https?:\/\//i.test(txt)) tokens.push(txt);
    else tokens.push(...txt.split(/[\s,;]+/));
  });
  return tokens.map((t) => t.replace(/^["']|["']$/g, '')).filter((t) => (
    /^https?:\/\//i.test(t) || /\.(jpe?g|png|webp|gif)$/i.test(t)
  )).map((t) => (/^https?:\/\//i.test(t) ? t : `fotos/${t}`));
}

/* --------------------------------------------------------------- años */

/* Año de 4 dígitos en un texto (nombre de archivo, fecha o celda). */
function anioDe(texto) {
  const m = String(texto == null ? '' : texto).match(/(?:19|20)\d{2}/);
  return m ? Number(m[0]) : null;
}
function anioDeNombre(nombre) { return anioDe(nombre); }

/* Para Kobo: columna Año -> nombre del archivo -> Subcódigo -> fecha.
 * Los exports crudos de Kobo no traen columna Año: en el archivo del compañero
 * el Subcódigo es una letra (A–R, campaña 2025) y en el nuestro "M-DDMMYY-..."
 * (campaña 2026). Así se pueden juntar los dos años sin tocar el formato. */
function anioDeFila(row, anioArchivo, anioHoja) {
  const explicito = anioDe(valorColumna(row, ['Año', 'anio', 'ano']));
  if (explicito != null) return explicito;
  if (anioHoja != null) return anioHoja;
  if (anioArchivo != null) return anioArchivo;
  const sub = String(valorColumna(row, ['Subcódigo (generado automáticamente)', 'subcodigo (generado automaticamente)']) || '').trim();
  if (/^[A-Za-z]$/.test(sub)) return 2025;
  const m = sub.match(/^M-\d{4}(\d{2})-/);
  if (m) return 2000 + Number(m[1]);
  return anioDeFecha(valorColumna(row, ['fecha_hora_muestreo', 'Fecha y hora de muestreo', 'Fecha']));
}
function anioDeFecha(texto) { return anioDe(texto); }

function clave(anio, codigo) { return `${anio == null ? 'sin-anio' : anio}-${codigo}`; }
function claveArchivo(file) { return `${file.name}|${file.size}|${file.lastModified}`; }

/* Identificador único de archivo para no sumar dos veces el mismo Excel. */
function archivosNuevos(files, conjunto) {
  return Array.from(files).filter((file) => {
    const key = claveArchivo(file);
    if (conjunto.has(key)) return false;
    conjunto.add(key);
    return true;
  });
}

/* Solo se usa como punto de partida si la página se abre como archivo local:
 * un QR file:/// no puede escanearse desde el celular. En GitHub Pages o
 * cualquier servidor se detecta la URL real y esta constante no interviene. */
const URL_PUBLICADA = 'https://sebabergesio.github.io/monitoreo-calidad-aguas/';

document.addEventListener('DOMContentLoaded', iniciar);

function iniciar() {
  iniciarMapas();
  enlazarUI();
  cargarGeometrias();
  ponerEstado('Cargá el Excel de Kobo y después el de laboratorio.');
}

/* ------------------------------------------------------------------ mapas */

function iniciarMapas() {
  state.mapa = L.map('map', { zoomControl: true }).setView([-29.6, -59.5], 8);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18,
    attribution: '&copy; OpenStreetMap contributors'
  }).addTo(state.mapa);
  state.capaMuestras = L.layerGroup().addTo(state.mapa);

  state.minimapa = L.map('minimap', {
    zoomControl: false, attributionControl: false, dragging: false,
    scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false
  }).setView([-30.5, -60.5], 5);
}

async function cargarGeometrias() {
  try {
    const [go, sf] = await Promise.all([
      fetch('data/general_obligado.geojson').then((r) => r.json()),
      fetch('data/santa_fe.geojson').then((r) => r.json())
    ]);

    state.capaSf = L.geoJSON(sf, {
      style: { color: '#1d4ed8', weight: 2, fillColor: '#93c5fd', fillOpacity: 0.06 }
    }).addTo(state.mapa);

    state.capaGo = L.geoJSON(go, {
      style: { color: '#d97706', weight: 3, fillColor: '#fdba74', fillOpacity: 0.18 }
    }).addTo(state.mapa);

    state.capaGo.bindPopup('<strong>Departamento General Obligado</strong><br>Provincia de Santa Fe, Argentina');

    L.geoJSON(sf, {
      style: { color: '#1d4ed8', weight: 2, fillColor: '#bfdbfe', fillOpacity: 0.15 }
    }).addTo(state.minimapa);
    L.geoJSON(go, {
      style: { color: '#d97706', weight: 3, fillColor: '#fdba74', fillOpacity: 0.6 }
    }).addTo(state.minimapa);
    L.circleMarker([-29.6, -59.4], { radius: 3, color: '#b91c1c', fillColor: '#b91c1c', fillOpacity: 1 })
      .addTo(state.minimapa);

    state.minimapa.fitBounds(L.geoJSON(sf).getBounds().pad(0.05));
    verGeneralObligado();
  } catch (err) {
    ponerEstado('No se pudieron cargar las geometrías. Si abrís el archivo directamente, usá un servidor local (ver README).', true);
    console.error(err);
  }
}

function verSantaFe() {
  if (state.capaSf) state.mapa.fitBounds(state.capaSf.getBounds().pad(0.06));
}
function verGeneralObligado() {
  if (state.capaGo) state.mapa.fitBounds(state.capaGo.getBounds().pad(0.08));
}

/* ------------------------------------------------------------------ UI */

function enlazarUI() {
  $('file-kobo').addEventListener('change', (e) => {
    if (e.target.files.length) leerKobo(e.target.files);
  });
  $('file-lab').addEventListener('change', (e) => {
    if (e.target.files.length) leerLaboratorio(e.target.files);
  });
  $('btn-cargar-completo').addEventListener('click', () => $('file-completo').click());
  $('file-completo').addEventListener('change', async (e) => {
    if (!e.target.files.length) return;
    await leerPlantillaUnica(e.target.files);
    if (state.muestras.length) {
      const años = [...new Set(state.muestras.map((m) => m.anio).filter((a) => a != null))].sort();
      const nLab = Object.values(state.lab).reduce((a, m) => a + Object.keys(m).length, 0);
      ponerEstado(nLab
        ? `Listo: ${state.muestras.length} muestras de ${años.join(' y ')} cruzadas con laboratorio.`
        : `Kobo cargado: ${state.muestras.length} muestras de ${años.join(' y ')}. Ahora cargá el Excel de laboratorio.`);
    }
  });
  $('btn-cargar-lab-simple').addEventListener('click', () => $('file-lab-simple').click());
  $('file-lab-simple').addEventListener('change', async (e) => {
    if (!e.target.files.length) return;
    await leerLaboratorio(e.target.files);
    if (Object.keys(state.lab).length) {
      const conLab = state.muestras.filter((m) => m.estado !== 'sin-lab').length;
      ponerEstado(`Listo: ${state.muestras.length} muestras cruzadas, ${conLab} con resultados de laboratorio.`);
    }
  });
  $('btn-limpiar').addEventListener('click', reiniciar);
  $('btn-ver-sf').addEventListener('click', verSantaFe);
  $('btn-ver-go').addEventListener('click', verGeneralObligado);
  $('select-parametro').addEventListener('change', () => dibujarGraficos());
  $('select-anio-grafico').addEventListener('change', () => dibujarGraficos());
  $('btn-imprimir-qr').addEventListener('click', imprimirQR);
  $('filtro-basural').addEventListener('change', (e) => {
    state.filtroBasural = e.target.checked;
    renderTabla();
    renderMarkers();
  });
  $('filtro-anio-mapa').addEventListener('change', (e) => {
    state.filtroAnioMapa = e.target.value === '' ? null : Number(e.target.value);
    renderMarkers();
  });
}

function reiniciar() {
  state.kobo = [];
  state.lab = {};
  state.etiquetas = {};
  state.limites = {};
  state.labPendiente = {};
  state.etiquetasPendiente = {};
  state.qrUrls = {};
  state.archivos = { kobo: new Set(), lab: new Set(), unico: new Set() };
  ['file-kobo', 'file-lab', 'file-completo', 'file-lab-simple'].forEach((id) => { $(id).value = ''; });
  $('filtro-basural').checked = false;
  state.filtroBasural = false;
  $('filtro-anio-mapa').value = '';
  state.filtroAnioMapa = null;
  procesarTodo();
  ponerEstado('Datos limpiados. Cargá los Excel de los años que quieras cruzar.');
}

/* Devuelve una hoja por nombre (o la primera si no se indica). */
function hojaXLSX(wb, nombre) {
  if (!nombre) return wb.Sheets[wb.SheetNames[0]];
  return wb.Sheets[nombre] || wb.Sheets[wb.SheetNames.find((n) => norm(n) === norm(nombre))];
}

/* Filas crudas (arrays) de una hoja, sin quitar encabezados. */
function filasDeHoja(ws) {
  return XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: false })
    .filter((f) => f && f.some((v) => v != null && String(v).trim() !== ''));
}

function filasXLSX(buffer, nombre) {
  return filasDeHoja(hojaXLSX(XLSX.read(buffer, { type: 'array' }), nombre));
}

/* Hoja a array de objetos usando la fila 1 como encabezado. */
function filasXLSXObjetos(buffer, nombre) {
  const filas = filasDeHoja(hojaXLSX(XLSX.read(buffer, { type: 'array' }), nombre));
  const cabeceras = filas[0].map((h) => String(h == null ? '' : h).trim());
  return filas.slice(1).map((f) => {
    const fila = {};
    cabeceras.forEach((h, i) => { fila[h] = f[i]; });
    return fila;
  });
}

function ponerEstado(mensaje, error = false) {
  const el = $('estado');
  el.textContent = mensaje;
  el.classList.toggle('error', !!error);
}

/* ------------------------------------------------------------- lectura */

async function leerKobo(files) {
  const nuevas = [];
  for (const file of archivosNuevos(files, state.archivos.kobo)) {
    const anioArchivo = anioDeNombre(file.name);
    let filas;
    if (/\.(xlsx|xls)$/i.test(file.name)) {
      filas = filasXLSXObjetos(await file.arrayBuffer());
    } else {
      filas = await new Promise((resolve, reject) => {
        Papa.parse(file, {
          header: true,
          skipEmptyLines: true,
          complete: (res) => resolve(res.data),
          error: reject
        });
      });
    }
    filas.forEach((r) => {
      if (!Object.values(r).some((v) => v != null && String(v).trim() !== '')) return;
      r._anio = anioDeFila(r, anioArchivo);
      nuevas.push(r);
    });
  }
  if (!nuevas.length) return;
  state.kobo = state.kobo.concat(nuevas);
  resolverAniosPendientes();
  const años = [...new Set(state.kobo.map((r) => r._anio).filter((a) => a != null))].sort();
  ponerEstado(`Kobo: ${state.kobo.length} registro(s) de ${state.archivos.kobo.size} archivo(s). Años: ${años.length ? años.join(', ') : 'sin año'}.`);
  procesarTodo();
}

async function leerLaboratorio(files) {
  try {
    for (const file of archivosNuevos(files, state.archivos.lab)) {
      if (/\.csv$/i.test(file.name)) {
        procesarFilasLaboratorio(Papa.parse(await file.text(), { skipEmptyLines: true }).data, anioDeNombre(file.name));
        continue;
      }
      /* Un libro por año: se leen todas las hojas con nombre de 4 dígitos.
       * Si no hay, se usa la primera hoja como antes. */
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const hojasAnio = wb.SheetNames.filter((nombre) => /^\d{4}$/.test(String(nombre).trim()));
      const hojas = hojasAnio.length ? hojasAnio : [wb.SheetNames[0]];
      hojas.forEach((nombre) => {
        procesarFilasLaboratorio(filasDeHoja(wb.Sheets[nombre]), anioDeNombre(nombre));
      });
    }
    resolverAniosPendientes();
    const n = Object.values(state.lab).reduce((a, m) => a + Object.keys(m).length, 0) + Object.keys(state.labPendiente).length;
    ponerEstado(`Laboratorio: ${n} muestra(s) de ${state.archivos.lab.size} archivo(s).`);
    procesarTodo();
  } catch (err) {
    ponerEstado('No se pudo leer la planilla de laboratorio.', true);
    console.error(err);
  }
}

/* --------------------------------------------------------- plantillas XLSX */

function descargarLibro(hojas, nombre) {
  const wb = XLSX.utils.book_new();
  hojas.forEach(({ filas, titulo }) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(filas), titulo));
  XLSX.writeFile(wb, nombre);
}

function descargarPlantilla(tipo) {
  if (tipo === 'kobo') {
    descargarLibro([{ titulo: 'Campo', filas: [CABECERA_KOBO, EJEMPLO_KOBO] }], 'plantilla_kobo.xlsx');
  } else {
    descargarLibro([{ titulo: 'Laboratorio', filas: [CABECERA_LAB, EJEMPLO_LAB] }], 'plantilla_laboratorio.xlsx');
  }
  ponerEstado('Plantilla descargada con encabezados y una fila de ejemplo. Puede llevar el año en el nombre del archivo o en la columna Año.');
}

/* Arma las tres hojas a partir de lo que hay cargado, o con el ejemplo si no hay nada. */
function filasUnificadas() {
  const campo = [CABECERA_KOBO.slice()];
  const lab = [CABECERA_LAB.slice()];
  const qr = [['codigo_muestra', 'etiqueta', 'localidad', 'url', 'anio']];

  if (!state.muestras.length) {
    campo.push(EJEMPLO_KOBO);
    lab.push(EJEMPLO_LAB);
    qr.push(['1', 'A', 'Reconquista', urlMuestra(2025, 1), 2025]);
    return { campo, lab, qr };
  }

  state.muestras.forEach((m) => {
    campo.push([
      m.codigo, '', m.fecha || '', m.localidad || '',
      m.coords ? `${m.coords[0]} ${m.coords[1]} 0 20` : '', m.responsable || '',
      m.contexto || '', m.basural ? 'Si' : 'No',
      m.foto || '', (m.foto || '').startsWith('http') ? m.foto : '',
      m.observaciones || '', m.anio == null ? '' : m.anio
    ]);
    const datos = (state.lab[m.anio] || {})[m.codigo] || {};
    lab.push([
      m.codigo,
      ...Object.keys(CATALOGO).map((s) => {
        const d = datos[s];
        if (!d) return '';
        return d.nd ? 'ND' : (d.valor == null ? '' : String(d.valor));
      }),
      ...ORDEN_LIMITES.map((s) => (state.limites[s] == null ? '' : String(state.limites[s]))),
      m.anio == null ? '' : m.anio
    ]);
    qr.push([
      m.codigo, (state.etiquetas[m.anio] || {})[m.codigo] || String.fromCharCode(64 + m.codigo),
      m.localidad || '', urlMuestra(m.anio, m.codigo), m.anio == null ? '' : m.anio
    ]);
  });
  return { campo, lab, qr };
}

function descargarPlantillaUnica() {
  const { campo, lab, qr } = filasUnificadas();
  descargarLibro([
    { titulo: 'Campo', filas: campo },
    { titulo: 'Laboratorio', filas: lab },
    { titulo: 'QR', filas: qr }
  ], 'plantilla_unica_muestras.xlsx');
  ponerEstado(`Plantilla única descargada: ${campo.length - 1} muestra(s), ${qr.length - 1} QR con URL fija.`);
}

function objetosDeHoja(ws) {
  const filas = filasDeHoja(ws);
  const cab = filas[0].map((h) => String(h == null ? '' : h).trim());
  return filas.slice(1).map((f) => Object.fromEntries(cab.map((h, i) => [h, f[i]])));
}

async function leerPlantillaUnica(files) {
  try {
    for (const file of archivosNuevos(files, state.archivos.unico)) {
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const hojaCampo = hojaXLSX(wb, 'Campo');
      const hojaLab = hojaXLSX(wb, 'Laboratorio');
      /* Formato preferido: una hoja por año con el export de Kobo tal cual. */
      const hojasAnio = wb.SheetNames
        .filter((nombre) => /^\d{4}$/.test(String(nombre).trim()))
        .map((nombre) => ({ hoja: wb.Sheets[nombre], anio: Number(String(nombre).trim()) }));
      if (!hojaCampo && !hojasAnio.length) {
        ponerEstado('El Excel debe tener hojas de campo: «Campo» o una hoja por año (2025, 2026…).', true);
        continue;
      }
      const anioArchivo = anioDeNombre(file.name);
      if (hojaCampo) {
        objetosDeHoja(hojaCampo).forEach((r) => {
          if (!Object.values(r).some((v) => v != null && String(v).trim() !== '')) return;
          r._anio = anioDeFila(r, anioArchivo);
          state.kobo.push(r);
        });
      }
      hojasAnio.forEach(({ hoja, anio }) => {
        objetosDeHoja(hoja).forEach((r) => {
          if (!Object.values(r).some((v) => v != null && String(v).trim() !== '')) return;
          r._anio = anioDeFila(r, anioArchivo, anio);
          state.kobo.push(r);
        });
      });
      if (hojaLab) procesarFilasLaboratorio(filasDeHoja(hojaLab), anioArchivo);

      const hojaQr = hojaXLSX(wb, 'QR');
      if (hojaQr) {
        const filasQr = filasDeHoja(hojaQr);
        const cab = filasQr[0].map((h) => norm(h));
        const iCodigo = cab.findIndex((h) => ['codigo_muestra', 'codigodemuestra'].includes(h));
        const iUrl = cab.findIndex((h) => h === 'url');
        const iAnio = cab.findIndex((h) => ['ano', 'anio'].includes(h));
        filasQr.slice(1).forEach((f) => {
          const codigo = normalizarCodigo(iCodigo >= 0 ? f[iCodigo] : f[0]);
          const url = String(iUrl >= 0 ? (f[iUrl] == null ? '' : f[iUrl]) : (f[3] == null ? '' : f[3])).trim();
          const anio = iAnio >= 0 ? anioDe(f[iAnio]) : anioArchivo;
          if (codigo !== '' && codigo != null && /^https?:\/\//i.test(url) && anio != null) {
            (state.qrUrls[anio] ||= {})[codigo] = url;
          }
        });
      }
    }
    resolverAniosPendientes();
    const nKobo = state.kobo.length;
    const nLab = Object.values(state.lab).reduce((a, m) => a + Object.keys(m).length, 0) + Object.keys(state.labPendiente).length;
    const nQr = Object.values(state.qrUrls).reduce((a, m) => a + Object.keys(m).length, 0);
    ponerEstado(`Plantilla(s) única(s) cargada(s): ${nKobo} registro(s) de campo, ${nLab} de laboratorio, ${nQr} QR fijos.`);
    procesarTodo();
  } catch (err) {
    ponerEstado('No se pudo leer la plantilla única.', true);
    console.error(err);
  }
}

/* --------------------------------------------------- laboratorio y años */

function procesarFilasLaboratorio(filas, anioArchivo) {
  if (!filas.length) return;
  const cabeceras = filas[0].map(norm);
  const iEtiqueta = cabeceras.findIndex((h) => ['etiqueta', 'codigo_muestra', 'codigodemuestra', 'codigo de muestra'].includes(h));
  const iAnio = cabeceras.findIndex((h) => ['ano', 'anio'].includes(h));
  const iLimites = cabeceras.map((h, i) => (h === 'limite' ? i : -1)).filter((i) => i >= 0);

  const iSimbolos = {};
  cabeceras.forEach((h, i) => {
    const m = h.match(/^([a-z]{1,3})\s*\(?ppm\)?$/);
    const simbolo = m && SIMBOLOS[m[1].toUpperCase()];
    if (simbolo) iSimbolos[simbolo] = i;
  });

  /* Los límites son comunes a todos los años: se toman del primer archivo
   * que los traiga y no se sobrescriben. */
  const primeraFila = filas.slice(1).find((f) => f && f.some((v) => v != null)) || filas[0];
  iLimites.forEach((i, k) => {
    const simbolo = ORDEN_LIMITES[k];
    if (!simbolo || state.limites[simbolo] != null) return;
    const valor = parseFloat(String(primeraFila[i]).replace(',', '.'));
    if (!isNaN(valor)) state.limites[simbolo] = valor;
  });

  filas.slice(1).forEach((fila) => {
    if (!fila || !fila.length) return;
    const codigo = normalizarCodigo(iEtiqueta >= 0 ? fila[iEtiqueta] : fila[0]);
    if (codigo === null || codigo === '') return;
    const mediciones = {};
    Object.entries(iSimbolos).forEach(([simbolo, i]) => {
      const crudo = fila[i];
      const txt = String(crudo == null ? '' : crudo).trim();
      if (txt === '' || txt.toUpperCase() === 'ND') {
        mediciones[simbolo] = { valor: null, nd: txt.toUpperCase() === 'ND' };
      } else {
        const valor = parseFloat(txt.replace(',', '.'));
        mediciones[simbolo] = { valor: isNaN(valor) ? null : valor, nd: false };
      }
    });
    const etiqueta = String(iEtiqueta >= 0 ? fila[iEtiqueta] : fila[0]).trim();
    const anio = iAnio >= 0 ? anioDe(fila[iAnio]) : anioArchivo;
    if (anio == null) {
      state.labPendiente[codigo] = mediciones;
      state.etiquetasPendiente[codigo] = etiqueta;
      return;
    }
    (state.lab[anio] ||= {})[codigo] = mediciones;
    (state.etiquetas[anio] ||= {})[codigo] = etiqueta;
  });
}

/* Si el archivo de laboratorio no tenía año en el nombre, se infiere del
 * código de campo: solo si eseódigo aparece en una única campaña. */
function resolverAniosPendientes() {
  if (!Object.keys(state.labPendiente).length) return;
  const aniosPorCodigo = {};
  state.kobo.forEach((k) => {
    const codigo = normalizarCodigo(valorColumna(k, ['codigo_muestra', 'Código de muestra', 'Etiqueta']));
    if (codigo === '' || k._anio == null) return;
    (aniosPorCodigo[codigo] ||= new Set()).add(k._anio);
  });
  Object.keys(state.labPendiente).forEach((codigo) => {
    const anios = [...(aniosPorCodigo[codigo] || [])];
    if (anios.length !== 1) return;
    const anio = anios[0];
    (state.lab[anio] ||= {})[codigo] = state.labPendiente[codigo];
    (state.etiquetas[anio] ||= {})[codigo] = state.etiquetasPendiente[codigo];
    delete state.labPendiente[codigo];
    delete state.etiquetasPendiente[codigo];
  });
}

function normalizarCodigo(valor) {
  const txt = String(valor == null ? '' : valor).trim();
  if (!txt) return '';
  if (/^[A-Za-z]$/.test(txt)) return txt.toUpperCase().charCodeAt(0) - 64; // A -> 1
  if (/^\d+$/.test(txt)) return Number(txt);
  return txt;
}

function valorColumna(row, candidatos) {
  for (const nombre of candidatos) {
    const claveCol = Object.keys(row).find((k) => norm(k) === norm(nombre));
    if (claveCol !== undefined && row[claveCol] !== '' && row[claveCol] != null) return row[claveCol];
  }
  return '';
}

function parsearCoordenadas(texto) {
  if (!texto) return null;
  const nums = String(texto).match(/-?\d+(?:\.\d+)?/g);
  if (!nums || nums.length < 2) return null;
  const lat = parseFloat(nums[0]);
  const lon = parseFloat(nums[1]);
  if (isNaN(lat) || isNaN(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return [lat, lon];
}

function fechaBonita(texto) {
  if (!texto) return '—';
  const s = String(texto);
  /* Kobo exporta "dd/mm/aaaa - h:mm:ss"; se convierte solo para mostrar. */
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s*-\s*(\d{1,2}):(\d{2})/);
  /* "AAAA-MM-DD" se arma como fecha local (new Date la toma como UTC). */
  const soloFecha = /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00` : null;
  const d = new Date(m ? `${m[3]}-${m[2]}-${m[1]}T${String(m[4]).padStart(2, '0')}:${m[5]}` : (soloFecha || s));
  if (isNaN(d.getTime())) return s;
  return new Intl.DateTimeFormat('es-AR', { dateStyle: 'medium', timeStyle: 'short' }).format(d);
}

/* El export crudo de Kobo no trae "contexto" ni "vinculada_basural": se
 * deducen de las observaciones para no pedir columnas nuevas. */
function observacionDe(row) {
  return valorColumna(row, ['Observaciones (opcional)', 'observaciones']);
}
function contextoKobo(row) {
  const explicito = valorColumna(row, ['contexto', 'tipo_fuente', 'Tipo de Fuente']);
  if (explicito) return explicito;
  const obs = norm(observacionDe(row));
  if (/basural|girsu|papelera/.test(obs)) return 'Basural / RSU';
  if (/efluente|residual/.test(obs)) return 'Residual';
  if (/industrial|reciclaje|clorific/.test(obs)) return 'Industrial';
  if (/pozo|canilla/.test(obs)) return 'Pozo';
  return '—';
}
function esBasural(row) {
  if (norm(valorColumna(row, ['vinculada_basural'])) === 'si') return true;
  const contexto = norm(valorColumna(row, ['contexto', 'tipo_fuente', 'Tipo de Fuente']));
  return contexto === 'basural / rsu' || /basural|girsu|papelera/.test(norm(observacionDe(row)));
}

/* --------------------------------------------------------- procesamiento */

function procesarTodo() {
  const vistos = {};          // anio -> Set de códigos
  const duplicados = [];

  state.muestras = state.kobo.map((k) => {
    const anio = k._anio;
    const codigo = normalizarCodigo(valorColumna(k, ['codigo_muestra', 'codigo de muestra', 'Etiqueta']));
    const anioKey = anio == null ? 'sin-anio' : String(anio);
    if (codigo !== '' && vistos[anioKey] && vistos[anioKey].has(codigo)) {
      duplicados.push(clave(anio, codigo));
    }
    if (codigo !== '') (vistos[anioKey] ||= new Set()).add(codigo);

    const coords = parsearCoordenadas(valorColumna(k, ['coordenadas_gps', 'Coordenadas GPS del punto de muestreo', '_geolocation', 'start-geopoint']));
    const mediciones = (anio != null && state.lab[anio] && state.lab[anio][codigo]) || {};
    const excesos = [];
    let nd = 0;
    let medicionesValidas = 0;

    Object.keys(CATALOGO).forEach((simbolo) => {
      const dato = mediciones[simbolo];
      if (!dato) return;
      if (dato.nd) { nd++; return; }
      if (dato.valor == null) return;
      medicionesValidas++;
      const limite = state.limites[simbolo] != null ? state.limites[simbolo] : CATALOGO[simbolo].limite;
      if (limite != null && dato.valor > limite) excesos.push({ simbolo, valor: dato.valor, limite });
    });

    let estado = 'sin-lab';
    if (Object.keys(mediciones).length) estado = excesos.length ? 'excede' : 'ok';

    return {
      anio, codigo, clave: clave(anio, codigo), coords,
      localidad: valorColumna(k, ['localidad', 'localidad / punto de muestreo']) || '—',
      fecha: valorColumna(k, ['fecha_hora_muestreo', 'Fecha y hora de muestreo', 'Fecha']),
      responsable: valorColumna(k, ['responsable_muestreo', 'Responsable del muestreo', 'Responsable']) || '—',
      contexto: contextoKobo(k),
      basural: esBasural(k),
      foto: valorColumna(k, ['foto_sitio', 'Fotografía del sitio (opcional)']),
      fotos: fotosDe(
        valorColumna(k, ['foto_sitio', 'Fotografía del sitio (opcional)']),
        valorColumna(k, ['fotografía del sitio (opcional)_url', 'foto_url', 'foto_sitio_url'])
      ),
      observaciones: valorColumna(k, ['observaciones', 'Observaciones (opcional)']),
      mediciones, excesos, nd, medicionesValidas, estado
    };
  }).filter((m) => m.codigo !== '');

  const sinKobo = [];
  Object.entries(state.lab).forEach(([anio, muestras]) => {
    Object.keys(muestras).forEach((codigo) => {
      const codigoKobo = /^\d+$/.test(String(codigo)) ? Number(codigo) : codigo;
      if (!vistos[anio] || !vistos[anio].has(codigoKobo)) sinKobo.push(`${anio}-${codigo}`);
    });
  });

  renderIndicadores({ duplicados, sinKobo });
  actualizarSelectorAniosMapa();
  renderTabla();
  renderMarkers();
  dibujarGraficos();
}

function renderIndicadores(lazy) {
  const n = state.muestras.length;
  const excede = state.muestras.filter((m) => m.estado === 'excede').length;
  const sinLab = state.muestras.filter((m) => m.estado === 'sin-lab').length;
  const sinCoords = state.muestras.filter((m) => !m.coords).length;
  const sinAnio = state.muestras.filter((m) => m.anio == null).length;
  const nd = state.muestras.reduce((a, m) => a + m.nd, 0);
  const años = [...new Set(state.muestras.map((m) => m.anio).filter((a) => a != null))].sort();

  $('indicadores').innerHTML = `
    <div class="indicador"><strong>${n}</strong><span>muestras cruzadas${años.length ? ` (${años.join(', ')})` : ''}</span></div>
    <div class="indicador ${excede ? 'alerta' : 'bien'}"><strong>${excede}</strong><span>con exceso de límite</span></div>
    <div class="indicador"><strong>${sinLab}</strong><span>sin datos de laboratorio</span></div>
    <div class="indicador"><strong>${sinCoords}</strong><span>sin coordenadas válidas</span></div>
    <div class="indicador"><strong>${nd}</strong><span>resultados ND</span></div>
    <div class="indicador"><strong>${state.muestras.filter((m) => m.basural).length}</strong><span>vinculadas a basural / RSU</span></div>`;

  const alertas = [];
  if (lazy.duplicados.length) alertas.push(`Códigos repetidos dentro de un año: ${[...new Set(lazy.duplicados)].join(', ')}.`);
  if (sinCoords) alertas.push(`${sinCoords} muestra(s) sin coordenadas: no aparecen en el mapa.`);
  if (sinAnio) alertas.push(`${sinAnio} muestra(s) sin año: no se pudo leer del nombre del archivo ni de la fecha.`);
  const pendientes = Object.keys(state.labPendiente);
  if (pendientes.length) alertas.push(`${pendientes.length} código(s) de laboratorio sin año inequívoco: ${pendientes.slice(0, 12).join(', ')}${pendientes.length > 12 ? '…' : ''}. Incluí el año en el nombre del archivo.`);
  if (lazy.sinKobo.length) alertas.push(`Códigos de laboratorio sin registro en Kobo: ${lazy.sinKobo.slice(0, 12).join(', ')}${lazy.sinKobo.length > 12 ? '…' : ''}.`);
  if (!state.kobo.length || !Object.keys(state.lab).length) alertas.push('Cargá los archivos de campo y de laboratorio para completar el cruce.');

  $('alertas').innerHTML = alertas.length
    ? `<ul>${alertas.map((a) => `<li>${escapeHtml(a)}</li>`).join('')}</ul>`
    : '<span class="badge badge-ok">Sin inconsistencias detectadas</span>';
}

function colorEstado(estado) {
  return estado === 'excede' ? '#b91c1c' : estado === 'ok' ? '#15803d' : '#94a3b8';
}
function etiquetaEstado(estado) {
  return estado === 'excede'
    ? '<span class="badge badge-excede">Supera límite</span>'
    : estado === 'ok'
      ? '<span class="badge badge-ok">Dentro de límites</span>'
      : '<span class="badge badge-sindatos">Sin laboratorio</span>';
}

/* Un marcador por sitio (mismo código) con una fila por campaña. */
function popupGrupo(anios) {
  const m0 = anios[0];
  const filas = anios.map((m) => {
    const detalle = m.excesos.length
      ? m.excesos.map((e) => `${e.simbolo} ${e.valor}`).join(', ')
      : (m.estado === 'sin-lab' ? 'Sin laboratorio' : 'Sin excesos');
    return `<tr><td class="mono">${escapeHtml(String(m.anio == null ? '—' : m.anio))}</td><td>${etiquetaEstado(m.estado)}</td><td>${escapeHtml(detalle)}</td></tr>`;
  }).join('');
  const conFoto = anios.find((m) => (m.fotos || []).length);
  return `<div style="min-width:270px">
    <strong>Muestra ${escapeHtml(String(m0.codigo))}</strong> · ${anios.length} campaña(s)
    <p style="margin:.4rem 0"><b>Etiqueta original (lab):</b> ${escapeHtml((state.etiquetas[m0.anio] || {})[m0.codigo] || '—')}<br>
    <b>Contexto:</b> ${escapeHtml(m0.contexto)}${m0.basural ? ' · basural/RSU' : ''}<br>
    <b>Localidad:</b> ${escapeHtml(m0.localidad)}<br>
    <b>Responsable:</b> ${escapeHtml(m0.responsable)}<br>
    <b>Coordenadas:</b> ${m0.coords ? m0.coords[0].toFixed(5) + ', ' + m0.coords[1].toFixed(5) : '—'}</p>
    <table style="font-size:.78rem"><thead><tr><th>Año</th><th>Estado</th><th>Excesos</th></tr></thead><tbody>${filas}</tbody></table>
    ${conFoto ? `<div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:8px">${conFoto.fotos.slice(0, 4).map((src) => `<img src="${escapeHtml(src)}" alt="Foto muestra ${escapeHtml(String(m0.codigo))}" style="width:74px;height:74px;object-fit:cover;border-radius:6px;border:1px solid #e2e8f0" loading="lazy" onerror="this.remove()">`).join('')}</div>` : ''}
  </div>`;
}

/* El selector de año del mapa se arma con los años presentes en los datos. */
function actualizarSelectorAniosMapa() {
  const sel = $('filtro-anio-mapa');
  const años = [...new Set(state.muestras.map((m) => m.anio).filter((a) => a != null))].sort();
  const anterior = sel.value;
  sel.innerHTML = '<option value="">Todos</option>'
    + años.map((a) => `<option value="${a}">${a}</option>`).join('');
  sel.value = (anterior === '' || años.includes(Number(anterior))) ? anterior : '';
  state.filtroAnioMapa = sel.value === '' ? null : Number(sel.value);
}

function renderMarkers() {
  state.capaMuestras.clearLayers();
  const grupos = new Map();
  state.muestras.filter((m) => (
    (!state.filtroBasural || m.basural)
    && (state.filtroAnioMapa == null || m.anio === state.filtroAnioMapa)
  )).forEach((m) => {
    if (!m.coords) return;
    if (!grupos.has(m.codigo)) grupos.set(m.codigo, []);
    grupos.get(m.codigo).push(m);
  });

  grupos.forEach((anios, codigo) => {
    const estado = anios.some((m) => m.estado === 'excede') ? 'excede'
      : anios.every((m) => m.estado === 'sin-lab') ? 'sin-lab' : 'ok';
    const basural = anios.some((m) => m.basural);
    const marker = L.circleMarker(anios[0].coords, {
      radius: basural ? 9 : 8,
      color: basural ? '#111827' : '#ffffff',
      weight: basural ? 3 : 2,
      fillColor: colorEstado(estado), fillOpacity: 0.92
    });
    marker.bindPopup(popupGrupo(anios));
    marker.bindTooltip(`Muestra ${codigo} · ${anios.map((m) => (m.anio == null ? '—' : m.anio)).join(', ')} · ${anios[0].localidad}`, { direction: 'top', offset: [0, -6] });
    marker.on('click', () => {
      const claves = new Set(anios.map((m) => m.clave));
      document.querySelectorAll('tr[data-clave]').forEach((tr) => {
        tr.classList.toggle('fila-activa', claves.has(tr.dataset.clave));
      });
      const primera = Array.from(document.querySelectorAll('tr[data-clave]'))
        .find((tr) => claves.has(tr.dataset.clave));
      if (primera) primera.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    state.capaMuestras.addLayer(marker);
  });
}

function renderTabla() {
  const tbody = document.querySelector('#tabla-muestras tbody');
  tbody.innerHTML = '';
  if (!state.muestras.length) {
    tbody.innerHTML = '<tr><td colspan="11" class="muted">Sin datos cargados.</td></tr>';
    $('print-sheet').innerHTML = '';
    return;
  }

  const visibles = state.muestras.filter((m) => !state.filtroBasural || m.basural);
  if (!visibles.length) {
    tbody.innerHTML = '<tr><td colspan="11" class="muted">Ninguna muestra tiene contexto de basural / RSU.</td></tr>';
    $('print-sheet').innerHTML = '';
    return;
  }

  visibles.forEach((m) => {
    const tr = document.createElement('tr');
    tr.dataset.clave = m.clave;
    tr.innerHTML = `
      <td class="mono"><strong>${escapeHtml(m.anio == null ? '—' : m.anio)}</strong></td>
      <td class="mono"><strong>${escapeHtml(String(m.codigo))}</strong></td>
      <td class="mono">${escapeHtml((state.etiquetas[m.anio] || {})[m.codigo] || '—')}</td>
      <td>${escapeHtml(m.localidad)}</td>
      <td>${m.basural ? '<span class="badge badge-basural">Basural / RSU</span>' : escapeHtml(m.contexto)}</td>
      <td>${escapeHtml(fechaBonita(m.fecha))}</td>
      <td>${escapeHtml(m.responsable)}</td>
      <td class="mono">${m.coords ? m.coords[0].toFixed(4) + ', ' + m.coords[1].toFixed(4) : '—'}</td>
      <td>${etiquetaEstado(m.estado)}</td>
      <td class="qr-cell" data-clave="${escapeHtml(m.clave)}"></td>
      <td><button type="button" class="btn btn-secondary btn-qr" data-clave="${escapeHtml(m.clave)}">Descargar QR</button></td>`;
    tbody.appendChild(tr);
    colocarQR(tr.querySelector('.qr-cell'), m.anio, m.codigo);
  });

  tbody.querySelectorAll('.btn-qr').forEach((btn) => {
    btn.addEventListener('click', () => descargarQR(btn.dataset.clave));
  });
  renderPrintSheet();
}

/* Detecta la URL base del sitio desde la propia dirección del navegador. */
function detectarBaseURL() {
  try {
    const detectada = new URL('.', document.baseURI || window.location.href).href;
    return detectada.startsWith('file:') ? URL_PUBLICADA : detectada;
  } catch (err) {
    return URL_PUBLICADA;
  }
}

/* El QR lleva la URL de la ficha de esa campaña y ese sitio:
 * muestras/<anio>/<codigo>.html. Si se cargó la plantilla única, se usa la
 * URL guardada en ella. */
function urlMuestra(anio, codigo) {
  const guardada = state.qrUrls[anio] && state.qrUrls[anio][codigo];
  if (guardada) return guardada;
  const base = detectarBaseURL().replace(/\/+$/, '');
  if (anio == null) return `${base}/muestras/${codigo}.html`;
  return `${base}/muestras/${anio}/${codigo}.html`;
}

function colocarQR(contenedor, anio, codigo) {
  if (typeof QRCode === 'undefined') return;
  contenedor.innerHTML = '';
  try {
    new QRCode(contenedor, {
      text: urlMuestra(anio, codigo), width: 96, height: 96,
      colorDark: '#0f172a', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M
    });
  } catch (err) {
    contenedor.textContent = String(codigo);
    console.error(err);
  }
}

function renderPrintSheet() {
  $('print-sheet').innerHTML = `
    <h2>Etiquetas QR &mdash; muestras de campo</h2>
    <p>Cada etiqueta contiene el sitio y el año. Pegarla en el frasco y cargar el mismo número y año en KoboToolbox y en el laboratorio.</p>
    <div class="print-grid">
      ${state.muestras.filter((m) => !state.filtroBasural || m.basural).map((m) => `
        <div class="etiqueta">
          <div class="qr-print" data-clave="${escapeHtml(m.clave)}"></div>
          <strong>${escapeHtml(String(m.codigo))}</strong>
          <small>${escapeHtml(m.anio == null ? '—' : m.anio)} · ${escapeHtml(m.localidad)}${m.basural ? ' · basural/RSU' : ''}</small>
          <small>muestras/${escapeHtml(String(m.anio == null ? '' : m.anio))}/${escapeHtml(String(m.codigo))}.html</small>
        </div>`).join('')}
    </div>`;
  document.querySelectorAll('.qr-print').forEach((el) => {
    const m = state.muestras.find((x) => x.clave === el.dataset.clave);
    if (m) colocarQR(el, m.anio, m.codigo);
  });
}

function descargarQR(claveBuscada) {
  const celda = document.querySelector(`.qr-cell[data-clave="${claveBuscada}"]`);
  const canvas = celda && celda.querySelector('canvas');
  if (!canvas) return;
  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = `muestra-${claveBuscada}.png`;
  a.click();
}

function imprimirQR() {
  if (!state.muestras.length) {
    ponerEstado('No hay muestras para imprimir.', true);
    return;
  }
  window.print();
}

/* -------------------------------------------------------------- gráficos */

function dibujarGraficos() {
  /* Un año a la vez: el eje son solo los números de muestra. */
  const años = [...new Set(state.muestras.map((m) => m.anio).filter((a) => a != null))].sort();
  const anioSelect = $('select-anio-grafico');
  const anioAnterior = anioSelect.value;
  anioSelect.innerHTML = años.map((a) => `<option value="${a}">${a}</option>`).join('') || '<option value="">Sin datos</option>';
  const añosConLab = años.filter((a) => state.muestras.some((m) => m.anio === a && Object.keys(m.mediciones).length));
  const preferido = añosConLab.length ? añosConLab[añosConLab.length - 1] : (años.length ? años[años.length - 1] : null);
  const anteriorTieneLab = añosConLab.includes(Number(anioAnterior));
  if (anioAnterior && años.includes(Number(anioAnterior)) && (!añosConLab.length || anteriorTieneLab)) {
    anioSelect.value = anioAnterior;
  } else if (preferido != null) {
    anioSelect.value = String(preferido);
  }
  const anio = anioSelect.value === '' ? null : Number(anioSelect.value);
  const visibles = state.muestras.filter((m) => anio == null || m.anio === anio);

  const parametros = Object.keys(CATALOGO).filter((s) =>
    visibles.some((m) => m.mediciones[s] && m.mediciones[s].valor != null)
  );

  const select = $('select-parametro');
  const anterior = select.value;
  select.innerHTML = parametros.map((s) => `<option value="${s}">${s}</option>`).join('') || '<option value="">Sin datos</option>';
  if (parametros.includes(anterior)) select.value = anterior;
  const parametro = select.value || parametros[0];

  if (state.charts.muestras) state.charts.muestras.destroy();
  if (state.charts.estado) state.charts.estado.destroy();

  if (!visibles.length) return;

  const etiquetas = visibles.map((m) => String(m.codigo));
  const valores = visibles.map((m) => (m.mediciones[parametro] ? m.mediciones[parametro].valor : null));
  const limite = parametro ? (state.limites[parametro] != null ? state.limites[parametro] : CATALOGO[parametro].limite) : null;

  const datasets = [];
  if (parametro) {
    datasets.push({
      type: 'bar', label: `${parametro} (ppm)`, data: valores,
      backgroundColor: valores.map((v, i) => v != null && limite != null && v > limite ? '#ef4444' : '#3b82f6'),
      borderRadius: 4, maxBarThickness: 26, spanGaps: true
    });
    if (limite != null) {
      datasets.push({
        type: 'line', label: `Límite ${limite}`, data: etiquetas.map(() => limite),
        borderColor: '#b91c1c', borderDash: [6, 4], borderWidth: 2, pointRadius: 0, fill: false
      });
    }
  }

  state.charts.muestras = new Chart($('chart-muestras'), {
    type: 'bar',
    data: { labels: etiquetas, datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { title: { display: true, text: parametro ? `Concentración de ${parametro} por muestra · ${anio == null ? 'todos' : anio}` : 'Sin parámetros con datos' } },
      scales: { y: { beginAtZero: true } }
    }
  });

  const conteo = [
    visibles.filter((m) => m.estado === 'ok').length,
    visibles.filter((m) => m.estado === 'excede').length,
    visibles.filter((m) => m.estado === 'sin-lab').length
  ];
  state.charts.estado = new Chart($('chart-estado'), {
    type: 'doughnut',
    data: {
      labels: ['Dentro de límites', 'Supera límite', 'Sin laboratorio'],
      datasets: [{ data: conteo, backgroundColor: ['#15803d', '#b91c1c', '#94a3b8'], borderWidth: 2 }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: {
      title: { display: true, text: anio == null ? 'Estado general' : `Estado general · ${anio}` },
      legend: { position: 'bottom' }
    } }
  });
}


