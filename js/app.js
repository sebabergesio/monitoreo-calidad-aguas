/* Monitoreo de calidad de aguas - web de cruce, mapa, gráficos y QR.
 * Todo corre en el navegador. No hay backend ni envío de datos a servidores.
 */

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

/* Plantillas descargables: encabezados exactos + una fila de ejemplo. */
const CABECERA_KOBO = [
  'Código de muestra', 'Subcódigo (generado automáticamente)', 'Fecha y hora de muestreo',
  'Localidad / punto de muestreo', 'Coordenadas GPS del punto de muestreo',
  'Responsable del muestreo', 'contexto', 'vinculada_basural',
  'Fotografía del sitio (opcional)', 'Fotografía del sitio (opcional)_URL', 'Observaciones (opcional)'
];
const EJEMPLO_KOBO = [
  '1', 'M-260925-1200', '2025-09-26', 'Reconquista', '-29.150 -59.650 0 20',
  'Equipo de campo', 'Pozo', 'No', '', '', 'Profundidad: 18 m'
];
const CABECERA_LAB = ['Etiqueta', ...Object.keys(CATALOGO).map((s) => `${s} (ppm)`), ...ORDEN_LIMITES.map(() => 'Límite')];
const EJEMPLO_LAB = [
  'A', ...Object.keys(CATALOGO).map((s) => (s === 'Co' ? 'ND' : '0.00')),
  ...ORDEN_LIMITES.map((s) => (CATALOGO[s].limite == null ? '' : String(CATALOGO[s].limite)))
];

const state = {
  kobo: [],
  lab: {},            // codigo -> { simbolo: {valor, nd} }
  etiquetas: {},      // codigo -> texto original de la columna Etiqueta (A, B, ...)
  limites: {},        // simbolo -> número (tomado de la planilla)
  muestras: [],       // filas ya cruzadas
  qrUrls: {},         // codigo -> URL fija leída de la plantilla única
  filtroBasural: false,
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

/* Solo se usa como punto de partida si la página se abre como archivo local:
 * un QR file:/// no puede escanearse desde el celular. En GitHub Pages o
 * cualquier servidor se detecta la URL real y esta constante no interviene. */
const URL_PUBLICADA = 'https://sebabergesio.github.io/monitoreo-calidad-aguas/';

document.addEventListener('DOMContentLoaded', iniciar);

function iniciar() {
  iniciarMapas();
  enlazarUI();
  cargarGeometrias();
  cargarMuestrasInforme();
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
    if (e.target.files[0]) leerKobo(e.target.files[0]);
  });
  $('file-lab').addEventListener('change', (e) => {
    if (e.target.files[0]) leerLaboratorio(e.target.files[0]);
  });
  $('file-unico').addEventListener('change', (e) => {
    if (e.target.files[0]) leerPlantillaUnica(e.target.files[0]);
  });
  $('btn-plantilla-kobo').addEventListener('click', () => descargarPlantilla('kobo'));
  $('btn-plantilla-lab').addEventListener('click', () => descargarPlantilla('lab'));
  $('btn-plantilla-unica').addEventListener('click', descargarPlantillaUnica);
  $('btn-ver-sf').addEventListener('click', verSantaFe);
  $('btn-ver-go').addEventListener('click', verGeneralObligado);
  $('select-parametro').addEventListener('change', () => dibujarGraficos());
  $('btn-exportar').addEventListener('click', exportarCSV);
  $('btn-imprimir-qr').addEventListener('click', imprimirQR);
  $('btn-cargar-informe').addEventListener('click', cargarMuestrasInforme);
  $('filtro-basural').addEventListener('change', (e) => {
    state.filtroBasural = e.target.checked;
    renderTabla();
    renderMarkers();
  });
}

/* Carga opcional: 18 muestras del trabajo de la JIT con GPS aproximado
 * estimado a partir del mapa de distribución de puntos. */
async function cargarMuestrasInforme() {
  try {
    const [koboBuffer, labBuffer] = await Promise.all([
      fetch('data/muestras_kobo.xlsx').then((r) => (r.ok ? r.arrayBuffer() : null)),
      fetch('data/muestras_laboratorio.xlsx').then((r) => (r.ok ? r.arrayBuffer() : null))
    ]);
    if (!koboBuffer || !labBuffer) {
      ponerEstado('Los Excel de ejemplo no están publicados. Cargá el de campo y el de laboratorio con los selectores.');
      return;
    }
    state.kobo = filasXLSX(koboBuffer);
    state.qrUrls = {};
    procesarFilasLaboratorio(filasXLSXCrudas(labBuffer));
    ponerEstado('18 muestras del informe cargadas desde la plantilla de Kobo, con GPS aproximado.');
    procesarTodo();
  } catch (err) {
    ponerEstado('No se pudieron cargar las muestras del informe.', true);
    console.error(err);
  }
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

function filasXLSXCrudas(buffer, nombre) {
  return filasDeHoja(hojaXLSX(XLSX.read(buffer, { type: 'array' }), nombre));
}

/* Hoja a array de objetos usando la fila 1 como encabezado. */
function filasXLSX(buffer, nombre) {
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

async function leerKobo(file) {
  const nombre = file.name.toLowerCase();
  if (nombre.endsWith('.xlsx') || nombre.endsWith('.xls')) {
    state.kobo = filasXLSX(await file.arrayBuffer());
  } else {
    state.kobo = await new Promise((resolve, reject) => {
      Papa.parse(file, {
        header: true,
        skipEmptyLines: true,
        complete: (res) => resolve(res.data),
        error: reject
      });
    });
  }
  state.kobo = state.kobo.filter((r) => Object.values(r).some((v) => v != null && String(v).trim() !== ''));
  state.qrUrls = {};
  ponerEstado(`Kobo: ${state.kobo.length} registro(s) leídos.`);
  procesarTodo();
}

async function leerLaboratorio(file) {
  try {
    const nombre = file.name.toLowerCase();
    let filas;
    if (nombre.endsWith('.csv')) {
      filas = Papa.parse(await file.text(), { skipEmptyLines: true }).data;
    } else {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      filas = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: false });
    }
    procesarFilasLaboratorio(filas);
    ponerEstado(`Laboratorio: ${Object.keys(state.lab).length} muestra(s) leídas.`);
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
  ponerEstado('Plantilla descargada con encabezados y una fila de ejemplo. Completala y cargala desde los selectores.');
}

/* Arma las tres hojas a partir de lo que hay cargado, o con el ejemplo si no hay nada. */
function filasUnificadas() {
  const campo = [CABECERA_KOBO];
  const lab = [CABECERA_LAB];
  const qr = [['codigo_muestra', 'etiqueta', 'localidad', 'url']];

  if (!state.muestras.length) {
    campo.push(EJEMPLO_KOBO);
    lab.push(EJEMPLO_LAB);
    qr.push(['1', 'A', 'Reconquista', urlMuestra(1)]);
    return { campo, lab, qr };
  }

  state.muestras.forEach((m) => {
    campo.push([
      m.codigo, '', m.fecha || '', m.localidad || '',
      m.coords ? `${m.coords[0]} ${m.coords[1]} 0 20` : '', m.responsable || '',
      m.contexto || '', m.basural ? 'Si' : 'No',
      m.foto || '', (m.foto || '').startsWith('http') ? m.foto : '',
      m.observaciones || ''
    ]);
    const datos = state.lab[m.codigo] || {};
    lab.push([
      m.codigo,
      ...Object.keys(CATALOGO).map((s) => {
        const d = datos[s];
        if (!d) return '';
        return d.nd ? 'ND' : (d.valor == null ? '' : String(d.valor));
      }),
      ...ORDEN_LIMITES.map((s) => (state.limites[s] == null ? '' : String(state.limites[s])))
    ]);
    qr.push([
      m.codigo, state.etiquetas[m.codigo] || String.fromCharCode(64 + m.codigo),
      m.localidad || '', urlMuestra(m.codigo)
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

async function leerPlantillaUnica(file) {
  try {
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const hojaCampo = hojaXLSX(wb, 'Campo');
    const hojaLab = hojaXLSX(wb, 'Laboratorio');
    if (!hojaCampo || !hojaLab) {
      ponerEstado('La plantilla única debe tener las hojas «Campo» y «Laboratorio».', true);
      return;
    }

    state.kobo = objetosDeHoja(hojaCampo).filter((r) => Object.values(r).some((v) => v != null && String(v).trim() !== ''));
    procesarFilasLaboratorio(filasDeHoja(hojaLab));

    state.qrUrls = {};
    const hojaQr = hojaXLSX(wb, 'QR');
    if (hojaQr) {
      filasDeHoja(hojaQr).slice(1).forEach((f) => {
        const codigo = normalizarCodigo(f[0]);
        const url = String(f[3] == null ? '' : f[3]).trim();
        if (codigo !== '' && codigo != null && /^https?:\/\//i.test(url)) state.qrUrls[codigo] = url;
      });
    }
    ponerEstado(`Plantilla única cargada: ${state.kobo.length} registro(s) de campo, ${Object.keys(state.lab).length} de laboratorio, ${Object.keys(state.qrUrls).length} QR fijos.`);
    procesarTodo();
  } catch (err) {
    ponerEstado('No se pudo leer la plantilla única.', true);
    console.error(err);
  }
}

function procesarFilasLaboratorio(filas) {
  if (!filas.length) return;
  const cabeceras = filas[0].map(norm);
  const iEtiqueta = cabeceras.findIndex((h) => h === 'etiqueta' || h === 'codigo_muestra' || h === 'codigodemuestra');
  const iLimites = cabeceras.map((h, i) => (h === 'limite' ? i : -1)).filter((i) => i >= 0);

  const iSimbolos = {};
  cabeceras.forEach((h, i) => {
    const m = h.match(/^([a-z]{1,3})\s*\(?ppm\)?$/);
    const simbolo = m && SIMBOLOS[m[1].toUpperCase()];
    if (simbolo) iSimbolos[simbolo] = i;
  });

  // Los límites se toman de la propia planilla, en el orden V1:AF1.
  const primeraFila = filas.slice(1).find((f) => f && f.some((v) => v != null)) || filas[0];
  state.limites = {};
  iLimites.forEach((i, k) => {
    const simbolo = ORDEN_LIMITES[k];
    if (!simbolo) return;
    const valor = parseFloat(String(primeraFila[i]).replace(',', '.'));
    if (!isNaN(valor)) state.limites[simbolo] = valor;
  });

  state.lab = {};
  state.etiquetas = {};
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
    state.lab[codigo] = mediciones;
    state.etiquetas[codigo] = String(iEtiqueta >= 0 ? fila[iEtiqueta] : fila[0]).trim();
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
    const clave = Object.keys(row).find((k) => norm(k) === norm(nombre));
    if (clave !== undefined && row[clave] !== '' && row[clave] != null) return row[clave];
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
  const d = new Date(String(texto));
  if (isNaN(d.getTime())) return String(texto);
  return new Intl.DateTimeFormat('es-AR', { dateStyle: 'medium', timeStyle: 'short' }).format(d);
}

/* --------------------------------------------------------- procesamiento */

function procesarTodo() {
  const vistos = {};
  const duplicados = [];

  state.muestras = state.kobo.map((k) => {
    const codigo = normalizarCodigo(valorColumna(k, ['codigo_muestra', 'codigo de muestra', 'Etiqueta']));
    if (codigo !== '' && vistos[codigo]) duplicados.push(codigo);
    if (codigo !== '') vistos[codigo] = true;

    const coords = parsearCoordenadas(valorColumna(k, ['coordenadas_gps', 'Coordenadas GPS del punto de muestreo', '_geolocation', 'start-geopoint']));
    const mediciones = state.lab[codigo] || {};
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
      codigo,
      coords,
      localidad: valorColumna(k, ['localidad', 'localidad / punto de muestreo']) || '—',
      fecha: valorColumna(k, ['fecha_hora_muestreo', 'Fecha y hora de muestreo', 'Fecha']),
      responsable: valorColumna(k, ['responsable_muestreo', 'Responsable del muestreo', 'Responsable']) || '—',
      contexto: valorColumna(k, ['contexto', 'tipo_fuente', 'Tipo de Fuente']) || '—',
      basural: norm(valorColumna(k, ['vinculada_basural'])) === 'si'
        || norm(valorColumna(k, ['contexto', 'tipo_fuente'])) === 'basural / rsu',
      foto: valorColumna(k, ['foto_sitio', 'Fotografía del sitio (opcional)']),
      fotos: fotosDe(
        valorColumna(k, ['foto_sitio', 'Fotografía del sitio (opcional)']),
        valorColumna(k, ['fotografía del sitio (opcional)_url', 'foto_url', 'foto_sitio_url'])
      ),
      observaciones: valorColumna(k, ['observaciones', 'Observaciones (opcional)']),
      mediciones, excesos, nd, medicionesValidas, estado
    };
  }).filter((m) => m.codigo !== '');

  const sinKobo = Object.keys(state.lab).filter((c) => !vistos[c]);
  const lazy = { duplicados, sinKobo };

  renderIndicadores(lazy);
  renderTabla();
  renderMarkers();
  dibujarGraficos();
  actualizarBotonExportar();
}

function renderIndicadores(lazy) {
  const n = state.muestras.length;
  const excede = state.muestras.filter((m) => m.estado === 'excede').length;
  const sinLab = state.muestras.filter((m) => m.estado === 'sin-lab').length;
  const sinCoords = state.muestras.filter((m) => !m.coords).length;
  const nd = state.muestras.reduce((a, m) => a + m.nd, 0);

  $('indicadores').innerHTML = `
    <div class="indicador"><strong>${n}</strong><span>muestras cruzadas</span></div>
    <div class="indicador ${excede ? 'alerta' : 'bien'}"><strong>${excede}</strong><span>con exceso de límite</span></div>
    <div class="indicador"><strong>${sinLab}</strong><span>sin datos de laboratorio</span></div>
    <div class="indicador"><strong>${sinCoords}</strong><span>sin coordenadas válidas</span></div>
    <div class="indicador"><strong>${nd}</strong><span>resultados ND</span></div>
    <div class="indicador"><strong>${state.muestras.filter((m) => m.basural).length}</strong><span>vinculadas a basural / RSU</span></div>`;

  const alertas = [];
  if (lazy.duplicados.length) alertas.push(`Códigos repetidos en Kobo: ${[...new Set(lazy.duplicados)].join(', ')}.`);
  if (sinCoords) alertas.push(`${sinCoords} muestra(s) sin coordenadas: no aparecen en el mapa.`);
  if (lazy.sinKobo.length) alertas.push(`Códigos de laboratorio sin registro en Kobo: ${lazy.sinKobo.slice(0, 12).join(', ')}${lazy.sinKobo.length > 12 ? '…' : ''}.`);
  if (!state.kobo.length || !Object.keys(state.lab).length) alertas.push('Cargá los dos archivos para completar el cruce.');

  $('alertas').innerHTML = alertas.length
    ? `<ul>${alertas.map((a) => `<li>${a}</li>`).join('')}</ul>`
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

function popupHTML(m) {
  const filas = Object.keys(CATALOGO)
    .filter((s) => m.mediciones[s])
    .map((s) => {
      const d = m.mediciones[s];
      const lim = state.limites[s] != null ? state.limites[s] : CATALOGO[s].limite;
      const valor = d.nd ? 'ND' : (d.valor == null ? '—' : d.valor);
      const supera = !d.nd && d.valor != null && lim != null && d.valor > lim;
      return `<tr><td>${s}</td><td class="mono">${valor}</td><td class="mono">${lim == null ? '—' : lim}</td><td>${supera ? '⚠️' : ''}</td></tr>`;
    }).join('');

  return `<div style="min-width:240px">
    <strong>Muestra ${m.codigo}</strong> ${etiquetaEstado(m.estado)}
    <p style="margin:.4rem 0"><b>Etiqueta original (lab):</b> ${state.etiquetas[m.codigo] || '—'}<br>
    <b>Contexto:</b> ${m.contexto}${m.basural ? ' · basural/RSU' : ''}<br>
    <b>Localidad:</b> ${m.localidad}<br>
    <b>Fecha:</b> ${fechaBonita(m.fecha)}<br>
    <b>Responsable:</b> ${m.responsable}<br>
    <b>Coordenadas:</b> ${m.coords ? m.coords[0].toFixed(5) + ', ' + m.coords[1].toFixed(5) : '—'}${m.observaciones ? '<br><b>Obs:</b> ' + m.observaciones : ''}</p>
    ${filas ? `<table style="font-size:.78rem"><thead><tr><th>Parám.</th><th>Valor</th><th>Límite</th><th></th></tr></thead><tbody>${filas}</tbody></table>` : '<p class="muted">Sin datos de laboratorio.</p>'}
    ${(m.fotos || []).length ? `<div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:8px">${m.fotos.slice(0, 4).map((src) => `<img src="${escapeHtml(src)}" alt="Foto muestra ${m.codigo}" style="width:74px;height:74px;object-fit:cover;border-radius:6px;border:1px solid #e2e8f0" loading="lazy" onerror="this.remove()">`).join('')}</div>` : ''}
  </div>`;
}

function renderMarkers() {
  state.capaMuestras.clearLayers();
  state.muestras.filter((m) => !state.filtroBasural || m.basural).forEach((m) => {
    if (!m.coords) return;
    const marker = L.circleMarker(m.coords, {
      radius: m.basural ? 9 : 8,
      color: m.basural ? '#111827' : '#ffffff',
      weight: m.basural ? 3 : 2,
      fillColor: colorEstado(m.estado), fillOpacity: 0.92
    });
    marker.bindPopup(popupHTML(m));
    marker.bindTooltip(`Muestra ${m.codigo} · ${m.localidad}${m.basural ? ' · basural/RSU' : ''}`, { direction: 'top', offset: [0, -6] });
    marker.on('click', () => {
      document.querySelectorAll('tr.fila-activa').forEach((tr) => tr.classList.remove('fila-activa'));
      const fila = document.querySelector(`tr[data-code="${m.codigo}"]`);
      if (fila) { fila.classList.add('fila-activa'); fila.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    });
    state.capaMuestras.addLayer(marker);
  });
}

function renderTabla() {
  const tbody = document.querySelector('#tabla-muestras tbody');
  tbody.innerHTML = '';
  if (!state.muestras.length) {
    tbody.innerHTML = '<tr><td colspan="10" class="muted">Sin datos cargados.</td></tr>';
    $('print-sheet').innerHTML = '';
    return;
  }

  const visibles = state.muestras.filter((m) => !state.filtroBasural || m.basural);
  if (!visibles.length) {
    tbody.innerHTML = '<tr><td colspan="10" class="muted">Ninguna muestra tiene contexto de basural / RSU.</td></tr>';
    $('print-sheet').innerHTML = '';
    return;
  }

  visibles.forEach((m) => {
    const tr = document.createElement('tr');
    tr.dataset.code = m.codigo;
    tr.innerHTML = `
      <td class="mono"><strong>${m.codigo}</strong></td>
      <td class="mono">${state.etiquetas[m.codigo] || '—'}</td>
      <td>${m.localidad}</td>
      <td>${m.basural ? '<span class="badge badge-basural">Basural / RSU</span>' : m.contexto}</td>
      <td>${fechaBonita(m.fecha)}</td>
      <td>${m.responsable}</td>
      <td class="mono">${m.coords ? m.coords[0].toFixed(4) + ', ' + m.coords[1].toFixed(4) : '—'}</td>
      <td>${etiquetaEstado(m.estado)}</td>
      <td class="qr-cell" data-code="${m.codigo}"></td>
      <td><button type="button" class="btn btn-secondary btn-qr" data-code="${m.codigo}">Descargar QR</button></td>`;
    tbody.appendChild(tr);
    colocarQR(tr.querySelector('.qr-cell'), m.codigo);
  });

  tbody.querySelectorAll('.btn-qr').forEach((btn) => {
    btn.addEventListener('click', () => descargarQR(Number(btn.dataset.code)));
  });
  renderPrintSheet();
}

/* Detecta la URL base del sitio desde la propia dirección del navegador.
 * new URL('.', ...) resuelve a la carpeta del documento, así funciona igual en
 * GitHub Pages (.../monitoreo-calidad-aguas/), en localhost y tras un redirect. */
function detectarBaseURL() {
  try {
    const detectada = new URL('.', document.baseURI || window.location.href).href;
    return detectada.startsWith('file:') ? URL_PUBLICADA : detectada;
  } catch (err) {
    return URL_PUBLICADA;
  }
}

/* El QR lleva la URL absoluta de la ficha individual de la muestra.
 * Si se cargó la plantilla única, se usa la URL guardada en ella (QR fijo);
 * si no, se deduce de la dirección del navegador. */
function urlMuestra(codigo) {
  const guardada = state.qrUrls && state.qrUrls[codigo];
  return guardada || `${detectarBaseURL().replace(/\/+$/, '')}/muestras/${codigo}.html`;
}

function colocarQR(contenedor, codigo) {
  if (typeof QRCode === 'undefined') return;
  contenedor.innerHTML = '';
  try {
    new QRCode(contenedor, {
      text: urlMuestra(codigo), width: 96, height: 96,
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
    <p>Cada etiqueta contiene el número entero de muestra. Pegarla en el frasco y cargar el mismo número en KoboToolbox y en el laboratorio.</p>
    <div class="print-grid">
      ${state.muestras.filter((m) => !state.filtroBasural || m.basural).map((m) => `
        <div class="etiqueta">
          <div class="qr-print" data-code="${m.codigo}"></div>
          <strong>${m.codigo}</strong>
          <small>${m.localidad}${m.basural ? ' · basural/RSU' : ''}</small>
          <small>muestras/${m.codigo}.html</small>
        </div>`).join('')}
    </div>`;
  document.querySelectorAll('.qr-print').forEach((el) => colocarQR(el, el.dataset.code));
}

function descargarQR(codigo) {
  const celda = document.querySelector(`.qr-cell[data-code="${codigo}"]`);
  const canvas = celda && celda.querySelector('canvas');
  if (!canvas) return;
  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = `muestra-${codigo}.png`;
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
  const parametros = Object.keys(CATALOGO).filter((s) =>
    state.muestras.some((m) => m.mediciones[s] && m.mediciones[s].valor != null)
  );

  const select = $('select-parametro');
  const anterior = select.value;
  select.innerHTML = parametros.map((s) => `<option value="${s}">${s}</option>`).join('') || '<option value="">Sin datos</option>';
  if (parametros.includes(anterior)) select.value = anterior;
  const parametro = select.value || parametros[0];

  if (state.charts.muestras) state.charts.muestras.destroy();
  if (state.charts.estado) state.charts.estado.destroy();

  if (!state.muestras.length) return;

  const etiquetas = state.muestras.map((m) => m.codigo);
  const valores = state.muestras.map((m) => (m.mediciones[parametro] ? m.mediciones[parametro].valor : null));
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
      plugins: { title: { display: true, text: parametro ? `Concentración de ${parametro} por muestra` : 'Sin parámetros con datos' } },
      scales: { y: { beginAtZero: true } }
    }
  });

  const conteo = [
    state.muestras.filter((m) => m.estado === 'ok').length,
    state.muestras.filter((m) => m.estado === 'excede').length,
    state.muestras.filter((m) => m.estado === 'sin-lab').length
  ];
  state.charts.estado = new Chart($('chart-estado'), {
    type: 'doughnut',
    data: {
      labels: ['Dentro de límites', 'Supera límite', 'Sin laboratorio'],
      datasets: [{ data: conteo, backgroundColor: ['#15803d', '#b91c1c', '#94a3b8'], borderWidth: 2 }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } }
  });
}

/* -------------------------------------------------------------- exportar */

function actualizarBotonExportar() {
  $('btn-exportar').disabled = !state.muestras.length;
}

function exportarCSV() {
  const simbolos = Object.keys(CATALOGO).filter((s) =>
    state.muestras.some((m) => m.mediciones[s])
  );
  const cabecera = ['codigo_muestra', 'etiqueta_laboratorio', 'localidad', 'contexto', 'vinculada_basural', 'fecha_hora', 'responsable', 'latitud', 'longitud', 'estado', ...simbolos, 'limites_usados'];
  const lineas = [cabecera.join(',')];

  state.muestras.forEach((m) => {
    const vals = simbolos.map((s) => {
      const d = m.mediciones[s];
      if (!d) return '';
      return d.nd ? 'ND' : (d.valor == null ? '' : d.valor);
    });
    const limites = Object.entries(state.limites).map(([s, v]) => `${s}:${v}`).join(' ');
    const fila = [
      m.codigo, state.etiquetas[m.codigo] || '', m.localidad, m.contexto, m.basural ? 'Si' : 'No', m.fecha, m.responsable,
      m.coords ? m.coords[0] : '', m.coords ? m.coords[1] : '', m.estado,
      ...vals, `"${limites}"`
    ];
    lineas.push(fila.map((v) => {
      const txt = String(v == null ? '' : v);
      return /[",\n]/.test(txt) ? `"${txt.replace(/"/g, '""')}"` : txt;
    }).join(','));
  });

  const blob = new Blob(['\ufeff' + lineas.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'muestras_unificadas.csv';
  a.click();
  URL.revokeObjectURL(url);
}
