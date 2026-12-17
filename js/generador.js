/* Generador de fichas HTML y QR a partir de los Excel del proyecto.
 * Varios archivos por selector: el año va en el nombre del archivo y el
 * código identifica el SITIO. Salida: muestras/<anio>/<codigo>.html */

const CATALOGO = {
  Zn: [5, 'Ley 11.220'], Fe: [0.2, 'Ley 11.220'], Mn: [0.1, 'Ley 11.220'],
  Cu: [1, 'Ley 11.220'], Al: [0.2, 'Ley 11.220 / OMS'], Mg: [50, 'Ley 11.220'],
  Ca: [250, 'Ley 11.220'], Na: [200, 'Planilla (confirmado por dirección)'],
  Cr: [0.05, 'Ley 11.220 / OMS'], Cd: [0.005, 'Planilla (confirmado por dirección)'],
  Pb: [0.05, 'Ley 11.220 (OMS: 0.01)'], Ni: [null, 'Sin límite cargado'],
  Si: [null, 'Sin límite cargado'], K: [null, 'Sin límite cargado'],
  P: [null, 'Sin límite cargado'], Co: [null, 'Sin límite cargado']
};
const ORDEN = ['Zn', 'Fe', 'Mn', 'Cu', 'Al', 'Mg', 'Ca', 'Na', 'Cr', 'Cd', 'Pb'];
const SIMBOLOS = Object.keys(CATALOGO);

const gen = {
  kobo: [],            // filas con _anio
  lab: {},             // anio -> codigo -> { datos, limites }
  limites: {},         // comunes a todos los años
  labPendiente: {},
  etiquetas: {},       // anio -> codigo -> texto original
  etiquetasPendiente: {},
  archivos: { kobo: new Set(), lab: new Set() },
  fotos: [], muestras: [], zipHTML: null, zipQR: null
};

const $g = (id) => document.getElementById(id);
const norm = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const esc = (s) => String(s == null ? '—' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* URL de respaldo solo si se abre como archivo local (un QR file:/// es inútil
 * desde el celular). En GitHub Pages o cualquier servidor se detecta la real. */
const URL_PUBLICADA = 'https://sebabergesio.github.io/monitoreo-calidad-aguas/';

function detectarBaseURL() {
  try {
    const detectada = new URL('.', document.baseURI || window.location.href).href;
    return detectada.startsWith('file:') ? URL_PUBLICADA : detectada;
  } catch (err) {
    return URL_PUBLICADA;
  }
}

function anioDe(texto) {
  const m = String(texto == null ? '' : texto).match(/(?:19|20)\d{2}/);
  return m ? Number(m[0]) : null;
}
function anioDeFila(row, anioArchivo) {
  return anioDe(valor(row, ['Año', 'anio', 'ano'])) || anioArchivo
    || anioDe(valor(row, ['fecha_hora_muestreo', 'Fecha y hora de muestreo', 'Fecha', 'fecha']));
}
function claveArchivo(file) { return `${file.name}|${file.size}|${file.lastModified}`; }
function archivosNuevos(files, conjunto) {
  return Array.from(files).filter((file) => {
    const key = claveArchivo(file);
    if (conjunto.has(key)) return false;
    conjunto.add(key);
    return true;
  });
}

document.addEventListener('DOMContentLoaded', iniciarGenerador);

function iniciarGenerador() {
  estadoGenerador('Sin muestras cargadas. Cargá uno o varios Excel de campo y de laboratorio (con el año en el nombre).');

  $g('g-file-kobo').addEventListener('change', async (e) => {
    if (!e.target.files.length) return;
    for (const file of archivosNuevos(e.target.files, gen.archivos.kobo)) {
      const anioArchivo = anioDe(file.name);
      const filas = file.name.toLowerCase().endsWith('.csv')
        ? Papa.parse(await file.text(), { header: true, skipEmptyLines: true }).data
        : hojasXLSX(await file.arrayBuffer());
      filas.forEach((r) => {
        if (!Object.values(r).some((v) => v != null && String(v).trim() !== '')) return;
        r._anio = anioDeFila(r, anioArchivo);
        gen.kobo.push(r);
      });
    }
    resolverAniosPendientes();
    estadoGenerador(`Campo: ${gen.kobo.length} registro(s) de ${gen.archivos.kobo.size} archivo(s).`);
  });

  $g('g-file-lab').addEventListener('change', async (e) => {
    if (!e.target.files.length) return;
    for (const file of archivosNuevos(e.target.files, gen.archivos.lab)) {
      const filas = file.name.toLowerCase().endsWith('.csv')
        ? Papa.parse(await file.text(), { skipEmptyLines: true }).data
        : filasCrudas(await file.arrayBuffer());
      parseLaboratorio(filas, anioDe(file.name));
    }
    resolverAniosPendientes();
    const n = Object.values(gen.lab).reduce((a, m) => a + Object.keys(m).length, 0) + Object.keys(gen.labPendiente).length;
    estadoGenerador(`Laboratorio: ${n} muestra(s) de ${gen.archivos.lab.size} archivo(s).`);
  });

  $g('g-file-fotos').addEventListener('change', async (e) => {
    gen.fotos = [];
    for (const archivo of e.target.files) {
      const data = await new Promise((res, rej) => {
        const lector = new FileReader();
        lector.onload = () => res(String(lector.result).split(',')[1]);
        lector.onerror = rej;
        lector.readAsDataURL(archivo);
      });
      gen.fotos.push({ nombre: archivo.name, data });
    }
    estadoGenerador(gen.fotos.length
      ? `${gen.fotos.length} foto(s) cargada(s). Se incluirán en el ZIP de fichas.`
      : 'Sin fotos cargadas; se usarán solo las URLs del Excel de campo.');
  });

  $g('btn-generar').addEventListener('click', generar);
  $g('btn-zip-html').addEventListener('click', () => descargarZip(gen.zipHTML, 'fichas_muestras.zip'));
  $g('btn-zip-qr').addEventListener('click', () => descargarZip(gen.zipQR, 'qr_muestras.zip'));
}

function estadoGenerador(msg, error = false) {
  $g('g-estado').textContent = msg;
  $g('g-estado').classList.toggle('error', !!error);
}

/* ----------------------------------------------------------- lectura XLSX */

function filasCrudas(buffer) {
  const wb = XLSX.read(buffer, { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: false })
    .filter((f) => f && f.some((v) => v != null && String(v).trim() !== ''));
}

function hojasXLSX(buffer) {
  const filas = filasCrudas(buffer);
  const cab = filas[0].map((h) => String(h == null ? '' : h).trim());
  return filas.slice(1).map((f) => {
    const o = {};
    cab.forEach((h, i) => { o[h] = f[i]; });
    return o;
  });
}

function codigoDe(valor) {
  const txt = String(valor == null ? '' : valor).trim();
  if (/^[A-Za-z]$/.test(txt)) return txt.toUpperCase().charCodeAt(0) - 64;
  if (/^\d+$/.test(txt)) return Number(txt);
  return txt;
}

function parseLaboratorio(filas, anioArchivo) {
  const cab = filas[0].map(norm);
  const iEtiqueta = cab.findIndex((h) => ['etiqueta', 'codigo_muestra', 'codigodemuestra'].includes(h));
  const iAnio = cab.findIndex((h) => ['ano', 'anio'].includes(h));
  const iLimites = cab.map((h, i) => (h === 'limite' ? i : -1)).filter((i) => i >= 0);
  const iSimbolos = {};
  cab.forEach((h, i) => {
    const m = h.match(/^([a-z]{1,3})\s*\(?ppm\)?$/);
    if (m && SIMBOLOS.map((s) => s.toUpperCase()).includes(m[1].toUpperCase())) {
      iSimbolos[SIMBOLOS.find((s) => s.toUpperCase() === m[1].toUpperCase())] = i;
    }
  });

  iLimites.forEach((i, k) => {
    const simbolo = ORDEN[k];
    if (!simbolo || gen.limites[simbolo] != null) return;
    const v = parseFloat(String(filas[1][i]).replace(',', '.'));
    if (!isNaN(v)) gen.limites[simbolo] = v;
  });

  filas.slice(1).forEach((f) => {
    const codigo = codigoDe(iEtiqueta >= 0 ? f[iEtiqueta] : f[0]);
    if (codigo === '' || codigo == null) return;
    const datos = {};
    Object.entries(iSimbolos).forEach(([s, i]) => {
      const txt = String(f[i] == null ? '' : f[i]).trim();
      datos[s] = txt.toUpperCase() === 'ND' || txt === '' ? null : parseFloat(txt.replace(',', '.'));
    });
    const etiqueta = String(iEtiqueta >= 0 ? f[iEtiqueta] : f[0]).trim();
    const anio = iAnio >= 0 ? anioDe(f[iAnio]) : anioArchivo;
    if (anio == null) {
      gen.labPendiente[codigo] = { datos, limites: gen.limites };
      gen.etiquetasPendiente[codigo] = etiqueta;
      return;
    }
    (gen.lab[anio] ||= {})[codigo] = { datos, limites: gen.limites };
    (gen.etiquetas[anio] ||= {})[codigo] = etiqueta;
  });
}

/* Laboratorios sin año en el nombre: se infiere si el código aparece en una
 * sola campaña dentro de los Excel de campo ya cargados. */
function resolverAniosPendientes() {
  if (!Object.keys(gen.labPendiente).length) return;
  const aniosPorCodigo = {};
  gen.kobo.forEach((k) => {
    const codigo = codigoDe(valor(k, ['codigo_muestra', 'Código de muestra', 'Etiqueta']));
    if (codigo === '' || k._anio == null) return;
    (aniosPorCodigo[codigo] ||= new Set()).add(k._anio);
  });
  Object.keys(gen.labPendiente).forEach((codigo) => {
    const anios = [...(aniosPorCodigo[codigo] || [])];
    if (anios.length !== 1) return;
    const anio = anios[0];
    (gen.lab[anio] ||= {})[codigo] = gen.labPendiente[codigo];
    (gen.etiquetas[anio] ||= {})[codigo] = gen.etiquetasPendiente[codigo];
    delete gen.labPendiente[codigo];
    delete gen.etiquetasPendiente[codigo];
  });
}

function valor(row, nombres) {
  for (const n of nombres) {
    const k = Object.keys(row).find((x) => norm(x) === norm(n));
    if (k !== undefined && row[k] !== '' && row[k] != null) return row[k];
  }
  return '—';
}

/* Fotos de una muestra: URLs/nombres del Excel + archivos subidos cuyo nombre
 * empieza por el número de muestra. Las fichas viven en muestras/<anio>/, por
 * eso las rutas relativas llevan ../../ */
function fotosDe(codigo, ...valores) {
  const srcs = [];
  const vistos = new Set();
  const agregar = (s) => { if (s && !vistos.has(s)) { vistos.add(s); srcs.push(s); } };

  const tokens = [];
  valores.forEach((v) => {
    const txt = String(v == null ? '' : v).trim();
    if (!txt || txt === '—') return;
    if (/^https?:\/\//i.test(txt)) tokens.push(txt);
    else tokens.push(...txt.split(/[\s,;]+/));
  });

  tokens.map((t) => t.replace(/^["']|["']$/g, '')).forEach((t) => {
    if (/^https?:\/\//i.test(t)) agregar(t);
    else if (/\.(jpe?g|png|webp|gif)$/i.test(t)) agregar(`../../fotos/${t.split(/[\\/]/).pop()}`);
  });

  const re = new RegExp(`(^|[^0-9])${codigo}([^0-9]|$)`);
  gen.fotos.filter((f) => re.test(f.nombre) && /\.(jpe?g|png|webp|gif)$/i.test(f.nombre))
    .forEach((f) => agregar(`../../fotos/${f.nombre}`));

  return srcs;
}

/* ------------------------------------------------------------- generación */

function generar() {
  if (!gen.kobo.length || (!Object.keys(gen.lab).length && !Object.keys(gen.labPendiente).length)) {
    estadoGenerador('Faltan datos de campo o de laboratorio.', true);
    return;
  }
  const base = detectarBaseURL().replace(/\/+$/, '');
  const modo = $g('g-contenido').value;
  const tam = Math.max(80, Math.min(600, Number($g('g-tamano').value) || 200));
  const fg = String($g('g-fg').value).replace('#', '');
  const bg = String($g('g-bg').value).replace('#', '');
  const nivel = { L: QRCode.CorrectLevel.L, M: QRCode.CorrectLevel.M, Q: QRCode.CorrectLevel.Q, H: QRCode.CorrectLevel.H }[$g('g-nivel').value];

  gen.muestras = gen.kobo.map((k) => {
    const anio = k._anio;
    const codigo = codigoDe(valor(k, ['codigo_muestra', 'Código de muestra']));
    if (codigo === '' || codigo == null) return null;
    const geo = String(valor(k, ['coordenadas_gps', 'Coordenadas GPS del punto de muestreo', 'start-geopoint'])).split(/\s+/);
    const foto = valor(k, ['foto_sitio', 'Fotografía del sitio (opcional)', 'foto']);
    const fotoUrl = valor(k, ['fotografía del sitio (opcional)_url', 'foto_url', 'foto_sitio_url']);
    const lab = (anio != null && gen.lab[anio] && gen.lab[anio][codigo]) || { datos: {}, limites: gen.limites || {} };
    const excesos = SIMBOLOS.filter((s) => lab.datos[s] != null && lab.limites[s] != null && lab.datos[s] > lab.limites[s]);
    const ruta = anio == null ? `muestras/${codigo}.html` : `muestras/${anio}/${codigo}.html`;
    return {
      anio, codigo,
      etiqueta: (gen.etiquetas[anio] || {})[codigo] || (Number.isFinite(codigo) ? String.fromCharCode(64 + codigo) : String(codigo)),
      localidad: valor(k, ['localidad', 'Localidad / punto de muestreo']),
      fecha: valor(k, ['fecha_hora_muestreo', 'Fecha y hora de muestreo']),
      responsable: valor(k, ['responsable_muestreo', 'Responsable del muestreo']),
      contexto: valor(k, ['contexto', 'tipo_fuente', 'Tipo de Fuente']),
      observaciones: valor(k, ['observaciones', 'Observaciones (opcional)']),
      fotos: fotosDe(codigo, foto, fotoUrl),
      lat: geo[0] || '', lon: geo[1] || '',
      datos: lab.datos, limites: lab.limites, excesos,
      textoQR: modo === 'url' ? `${base}/${ruta}` : String(codigo)
    };
  }).filter(Boolean).sort((a, b) => (a.anio || 0) - (b.anio || 0) || a.codigo - b.codigo);

  gen.zipHTML = new JSZip();
  gen.zipQR = new JSZip();
  const preview = $g('g-preview');
  preview.innerHTML = '';

  gen.fotos.forEach((f) => gen.zipHTML.file(`fotos/${f.nombre}`, f.data, { base64: true }));

  gen.muestras.forEach((m) => {
    const ruta = m.anio == null ? `muestras/${m.codigo}.html` : `muestras/${m.anio}/${m.codigo}.html`;
    gen.zipHTML.file(ruta, fichaHTML(m));
    gen.zipQR.file(`muestra-${m.anio == null ? '' : m.anio + '-'}${m.codigo}.png`, hacerQR(m.textoQR, tam, fg, bg, nivel), { base64: true });
    const card = document.createElement('div');
    card.className = 'preview-card';
    card.innerHTML = `<div class="qr"></div><strong>Muestra ${m.codigo} · ${esc(m.anio == null ? '—' : m.anio)}</strong><br><a href="${esc(ruta)}">Ver ficha</a>`;
    const canvas = hacerQRCanvas(m.textoQR, 96, fg, bg, nivel);
    card.querySelector('.qr').appendChild(canvas);
    preview.appendChild(card);
  });

  /* Compatibilidad: los QR impresos antes apuntan a muestras/N.html.
   * Esa ruta se incluye en el ZIP y lleva a la ficha del último año. */
  const porCodigo = {};
  gen.muestras.forEach((m) => { (porCodigo[m.codigo] ||= []).push(m); });
  Object.entries(porCodigo).forEach(([codigo, items]) => {
    const conAnio = items.filter((m) => m.anio != null).sort((a, b) => a.anio - b.anio);
    const ultimo = conAnio.length ? conAnio[conAnio.length - 1] : items[0];
    const destino = ultimo.anio == null ? `${codigo}.html` : `${ultimo.anio}/${codigo}.html`;
    const enlaces = items.map((m) => `<li><a href="${esc(m.anio == null ? '' : m.anio + '/')}${esc(m.codigo)}.html">Año ${esc(m.anio == null ? '—' : m.anio)}</a></li>`).join('');
    gen.zipHTML.file(`muestras/${codigo}.html`, `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=${esc(destino)}"><title>Muestra ${esc(codigo)}</title></head><body><p>Redirigiendo a la <a href="${esc(destino)}">ficha de la muestra ${esc(codigo)}</a>…</p><ul>${enlaces}</ul><script>location.replace('${esc(destino)}')</script></body></html>`);
  });

  const agrupados = {};
  gen.muestras.forEach((m) => { (agrupados[m.anio == null ? '—' : m.anio] ||= []).push(m); });
  const enlaces = Object.keys(agrupados).sort().map((anio) => `
    <h3 style="margin:18px 0 8px;font-size:.95rem;color:#0b1f3a">Año ${esc(anio)}</h3>
    <div class="lista">${agrupados[anio].map((m) => {
      const href = m.anio == null ? `${m.codigo}.html` : `${m.anio}/${m.codigo}.html`;
      return `<a class="ficha-link" href="${esc(href)}"><span class="num-ficha">${esc(m.codigo)}</span><span><strong>Muestra ${esc(m.codigo)}</strong><small>${esc(m.localidad)}</small></span></a>`;
    }).join('')}</div>`).join('');
  const index = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Fichas de muestras | Monitoreo de calidad de aguas</title>
<link rel="icon" href="../favicon.svg" type="image/svg+xml">
<style>*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif;color:#0f172a;background:#f6f8fb;line-height:1.5}
.topbar{background:linear-gradient(135deg,#0b1f3a,#122f52);color:#fff;padding:16px 24px}.topbar h1{margin:0;font-size:1.35rem}
main{max-width:980px;margin:0 auto;padding:22px}.card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:20px 22px;box-shadow:0 2px 10px rgba(15,23,42,.05)}
.lista{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;margin-top:8px}
.ficha-link{display:flex;align-items:center;gap:12px;text-decoration:none;color:inherit;border:1px solid #e2e8f0;border-radius:10px;padding:12px;background:#fbfdff}
.ficha-link:hover{border-color:#93c5fd;background:#f1f7ff}.num-ficha{display:grid;place-items:center;width:34px;height:34px;border-radius:50%;background:#1d4ed8;color:#fff;font-weight:700;flex:none}
.ficha-link strong{display:block;font-size:.9rem}.ficha-link small{display:block;color:#64748b;font-size:.78rem}</style></head><body>
<header class="topbar"><h1>Fichas de muestras</h1></header><main><section class="card"><strong>Individuales por año y sitio</strong><div class="lista">${enlaces}</div></section></main></body></html>`;
  gen.zipHTML.file('muestras/index.html', index);

  $g('btn-zip-html').disabled = false;
  $g('btn-zip-qr').disabled = false;
  estadoGenerador(`Generadas ${gen.muestras.length} fichas y ${gen.muestras.length} QR (${modo === 'url' ? 'URL' : 'número'}).`);
}

function hacerQRCanvas(texto, size, fg, bg, nivel) {
  const temp = document.createElement('div');
  new QRCode(temp, { text: String(texto), width: size, height: size, colorDark: '#' + fg, colorLight: '#' + bg, correctLevel: nivel });
  return temp.querySelector('canvas');
}

function hacerQR(texto, size, fg, bg, nivel) {
  return hacerQRCanvas(texto, size, fg, bg, nivel).toDataURL('image/png').split(',')[1];
}

function filaResultado(m, s) {
  if (!(s in m.datos)) {
    return `<tr class="sindatos"><td><strong>${s}</strong></td><td>—</td><td>${esc(m.limites[s] == null ? '—' : m.limites[s])}</td><td>${esc(CATALOGO[s][1])}</td><td>Sin datos de laboratorio</td></tr>`;
  }
  const v = m.datos[s];
  const lim = m.limites[s];
  let estado = 'Sin límite de referencia', cls = 'sinlimite';
  if (v == null) { estado = 'No detectado (ND)'; cls = 'nd'; }
  else if (lim != null && v > lim) { estado = 'Supera el límite'; cls = 'excede'; }
  else if (lim != null) { estado = 'Dentro de límites'; cls = 'ok'; }
  return `<tr class="${cls}"><td><strong>${s}</strong></td><td>${esc(v == null ? 'ND' : v)}</td><td>${esc(lim == null ? '—' : lim)}</td><td>${esc(CATALOGO[s][1])}</td><td>${estado}</td></tr>`;
}

function fichaHTML(m) {
  const sinLab = !Object.keys(m.datos).length;
  const estado = sinLab ? 'Sin datos de laboratorio' : (m.excesos.length ? 'Supera límite' : 'Dentro de límites');
  const cls = sinLab ? 'sinlab' : (m.excesos.length ? 'excede' : 'ok');
  const anioTxt = m.anio == null ? '—' : m.anio;
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Muestra ${m.codigo} · ${esc(anioTxt)} | Monitoreo de calidad de aguas</title>
<link rel="icon" href="../../favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="../../vendor/leaflet/leaflet.css">
<style>*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif;color:#0f172a;background:#f6f8fb;line-height:1.5}
.topbar{background:radial-gradient(700px 260px at 85% -40%,#1e4d8c 0%,transparent 65%),linear-gradient(135deg,#0b1f3a,#122f52);color:#fff;padding:16px 24px;position:sticky;top:0;z-index:60;box-shadow:0 6px 18px rgba(11,31,58,.18)}
.topbar-inner{max-width:980px;margin:0 auto;display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between}
.topbar h1{font-size:1.35rem;margin:0}.topbar p{margin:.25rem 0 0;color:#b9c9de;font-size:.82rem}
.nav{display:flex;gap:10px;flex-wrap:wrap;font-size:.8rem}.nav a{color:#c7d6e8;text-decoration:none;border:1px solid rgba(255,255,255,.25);padding:5px 11px;border-radius:7px}.nav a:hover{background:rgba(255,255,255,.12);color:#fff}
main{max-width:980px;margin:0 auto;padding:22px}
h2{font-size:1.05rem;margin:0 0 14px;color:#0b1f3a}.card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:20px 22px;margin-bottom:18px;box-shadow:0 2px 10px rgba(15,23,42,.05)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px}.campo span{display:block;font-size:.7rem;text-transform:uppercase;letter-spacing:.05em;color:#64748b;margin-bottom:2px}
table{width:100%;border-collapse:collapse;font-size:.84rem}th,td{padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:left}
th{background:#f1f5f9;font-size:.72rem;text-transform:uppercase;color:#475569}tbody tr:hover{background:#f8fbff}tr.excede td:last-child{color:#b91c1c;font-weight:600}
tr.ok td:last-child{color:#15803d}.badge{padding:4px 11px;border-radius:20px;font-size:.74rem;font-weight:700}
.badge.excede{background:#fee2e2;color:#b91c1c}.badge.ok{background:#dcfce7;color:#15803d}
.badge.sinlab{background:#e2e8f0;color:#475569}
#map{height:360px;border-radius:10px;border:1px solid #e2e8f0}
.fotos{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:10px}
.fotos a{display:block;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;background:#f1f5f9}
.fotos img{display:block;width:100%;height:170px;object-fit:cover}
a{color:#1d4ed8;text-underline-offset:3px}</style></head><body>
<header class="topbar"><div class="topbar-inner"><div><h1>Muestra ${m.codigo} · ${esc(anioTxt)} <span class="badge ${cls}">${estado}</span></h1><p>General Obligado, Santa Fe · etiqueta original: ${esc(m.etiqueta)} · ${esc(m.contexto)}</p></div>
<nav class="nav"><a href="../../index.html">Inicio</a><a href="../../panel.html">Panel</a><a href="../index.html">Fichas</a></nav></div></header>
<main><section class="card"><h2>Datos de campo</h2><div class="grid">
<div class="campo"><span>Año</span><strong>${esc(anioTxt)}</strong></div>
<div class="campo"><span>Localidad</span><strong>${esc(m.localidad)}</strong></div>
<div class="campo"><span>Contexto</span><strong>${esc(m.contexto)}</strong></div>
<div class="campo"><span>Fecha y hora</span><strong>${esc(m.fecha)}</strong></div>
<div class="campo"><span>Responsable</span><strong>${esc(m.responsable)}</strong></div>
<div class="campo"><span>Coordenadas</span><strong>${esc(m.lat)}, ${esc(m.lon)}</strong></div>
<div class="campo"><span>Observaciones</span><strong>${esc(m.observaciones)}</strong></div>
</div></section>
${m.fotos && m.fotos.length ? `<section class="card"><h2>Fotos del sitio</h2><div class="fotos">${m.fotos.map((src) => `<a href="${esc(src)}" target="_blank" rel="noopener"><img src="${esc(src)}" alt="Foto de la muestra ${m.codigo}" loading="lazy" onerror="this.parentNode.remove()"></a>`).join('')}</div></section>` : ''}
<section class="card"><h2>Resultados de laboratorio (ppm)</h2><table><thead><tr><th>Parámetro</th><th>Valor</th><th>Límite</th><th>Norma</th><th>Estado</th></tr></thead><tbody>
${SIMBOLOS.map((s) => filaResultado(m, s)).join('\n')}
</tbody></table></section>
<section class="card"><h2>Ubicación</h2><div id="map"></div></section>
<p><a href="../../panel.html">← Volver al panel</a> · <a href="../index.html">Fichas</a> · <a href="../../index.html">Inicio</a></p></main>
<script src="../../vendor/leaflet/leaflet.js"><\/script><script>
const lat=parseFloat('${esc(m.lat)}'),lon=parseFloat('${esc(m.lon)}');
const map=L.map('map').setView([lat,lon],11);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:18,attribution:'© OpenStreetMap contributors'}).addTo(map);
fetch('../../data/general_obligado.geojson').then(r=>r.json()).then(j=>L.geoJSON(j,{style:{color:'#d97706',weight:2,fillColor:'#fdba74',fillOpacity:.15}}).addTo(map));
L.circleMarker([lat,lon],{radius:9,color:'#111827',weight:2,fillColor:'${cls === 'excede' ? '#b91c1c' : '#15803d'}',fillOpacity:.95}).bindPopup('<strong>Muestra ${m.codigo} · ${esc(anioTxt)}</strong>').addTo(map);
<\/script></body></html>`;
}

function descargarZip(zip, nombre) {
  if (!zip) return;
  zip.generateAsync({ type: 'blob' }).then((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nombre;
    a.click();
    URL.revokeObjectURL(a.href);
  });
}
