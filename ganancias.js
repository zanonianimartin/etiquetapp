/* EtiquetApp - seccion Ganancias: la ganancia neta de los lotes sumada por
   mes, como grafico de barras y como tarjetas.

   Ganancia neta de un lote = (precio sugerido - costo) x paquetes, con el
   precio y el costo por paquete guardados en la pestana Lotes (lotes.js).
   El mes es el de la fecha del lote (fechaLote). Los lotes sin precio o sin
   paquetes no suman: se cuentan aparte para avisar que faltan.
   Usa cloud (cloud.js), fechaLote y presentacionDeLote (lotes.js) y pesos
   (bolsas.js). */

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
const MESES_LARGO = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const mesCorto = (k) => `${MESES[Number(k.slice(5, 7)) - 1]} ${k.slice(2, 4)}`;
const mesLargo = (k) => `${MESES_LARGO[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`;
const pesosRedondo = (n) => '$ ' + Math.round(n).toLocaleString('es-UY');

/* Ganancia neta del lote, o null si le falta el precio, el costo o los paquetes. */
function gananciaLote(l) {
  const paquetes = Number(l.paquetes) || 0;
  if (String(l.precio ?? '') === '' || String(l.costo ?? '') === '' || paquetes <= 0) return null;
  return (Number(l.precio) - Number(l.costo)) * paquetes;
}

/* Meses AAAA-MM desde `desde` hasta `hasta`, inclusive. */
function rangoMeses(desde, hasta) {
  const out = [];
  let [a, m] = desde.split('-').map(Number);
  const [ah, mh] = hasta.split('-').map(Number);
  while (a < ah || (a === ah && m <= mh)) {
    out.push(`${a}-${String(m).padStart(2, '0')}`);
    if (++m > 12) { m = 1; a++; }
  }
  return out;
}

/* Un resumen por mes del periodo elegido, del mas viejo al mas nuevo. */
function gananciasPorMes() {
  const hoy = new Date();
  const mesHoy = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`;
  const lotes = cloud.lotes.map((l) => ({ l, mes: fechaLote(l).slice(0, 7) })).filter((x) => /^\d{4}-\d{2}$/.test(x.mes));
  const n = Number($('gPeriodo').value) || 0;
  let desde;
  if (n) {
    const d = new Date(hoy.getFullYear(), hoy.getMonth() - (n - 1), 1);
    desde = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  } else {
    desde = lotes.reduce((min, x) => (x.mes < min ? x.mes : min), mesHoy);
  }
  const hasta = lotes.reduce((max, x) => (x.mes > max ? x.mes : max), mesHoy);
  const meses = new Map(rangoMeses(desde, hasta).map((k) => [k, { mes: k, ganancia: 0, ventas: 0, costo: 0, paquetes: 0, lotes: [], sinPrecio: 0 }]));
  lotes.forEach(({ l, mes }) => {
    const m = meses.get(mes);
    if (!m) return;
    const g = gananciaLote(l);
    m.lotes.push({ l, g });
    if (g === null) { m.sinPrecio++; return; }
    const p = Number(l.paquetes);
    m.ganancia += g;
    m.ventas += Number(l.precio) * p;
    m.costo += Number(l.costo) * p;
    m.paquetes += p;
  });
  return [...meses.values()];
}

/* ---------------- Grafico ---------------- */

/* Escala "redonda" para el eje: 0 siempre dentro, de 4 a 6 lineas. */
function escalaLinda(min, max) {
  if (min === max) max = min + 1;
  const crudo = (max - min) / 4;
  const pot = Math.pow(10, Math.floor(Math.log10(crudo)));
  const paso = [1, 2, 2.5, 5, 10].map((f) => f * pot).find((p) => p >= crudo);
  return { min: Math.floor(min / paso) * paso, max: Math.ceil(max / paso) * paso, paso };
}

const NS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs, txt) {
  const n = document.createElementNS(NS, tag);
  Object.entries(attrs || {}).forEach(([k, v]) => n.setAttribute(k, v));
  if (txt != null) n.textContent = txt;
  return n;
}

/* Barra con la punta redondeada (4px) y la base recta sobre el cero. */
function barraPath(x, w, y0, y) {
  const r = Math.min(4, w / 2, Math.abs(y0 - y));
  if (y <= y0) return `M${x},${y0}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y0}Z`;
  return `M${x},${y0}V${y - r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y - r}V${y0}Z`;
}

function renderGanChart(datos) {
  const box = $('gChart');
  box.innerHTML = '';
  const W = Math.max(280, box.clientWidth);
  const H = 230;
  const M = { t: 18, r: 8, b: 26, l: 62 };
  const pw = W - M.l - M.r;
  const ph = H - M.t - M.b;
  const vals = datos.map((d) => d.ganancia);
  const esc = escalaLinda(Math.min(0, ...vals), Math.max(0, ...vals));
  const y = (v) => M.t + ph - ((v - esc.min) / (esc.max - esc.min)) * ph;
  const banda = pw / datos.length;
  const bw = Math.max(4, Math.min(40, banda * 0.62));

  const svg = svgEl('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img',
    'aria-label': 'Ganancia neta por mes' });

  // Grilla y eje Y: recesivos.
  for (let v = esc.min; v <= esc.max + esc.paso / 2; v += esc.paso) {
    const yy = Math.round(y(v)) + 0.5;
    svg.appendChild(svgEl('line', { x1: M.l, x2: W - M.r, y1: yy, y2: yy, class: v === 0 ? 'gan-cero' : 'gan-grilla' }));
    svg.appendChild(svgEl('text', { x: M.l - 8, y: yy + 3.5, class: 'gan-eje', 'text-anchor': 'end' }, pesosRedondo(v)));
  }

  // Etiquetas de los meses: si no entran todas, una cada tanto (siempre la ultima).
  const cada = Math.ceil(datos.length / Math.max(1, Math.floor(pw / 46)));
  const yCero = y(0);
  const mejor = datos.reduce((a, d) => (d.ganancia > (a ? a.ganancia : 0) ? d : a), null);

  datos.forEach((d, i) => {
    const cx = M.l + banda * i + banda / 2;
    if ((datos.length - 1 - i) % cada === 0) {
      svg.appendChild(svgEl('text', { x: cx, y: H - 8, class: 'gan-eje', 'text-anchor': 'middle' }, mesCorto(d.mes)));
    }
    if (d.ganancia !== 0) {
      svg.appendChild(svgEl('path', { d: barraPath(cx - bw / 2, bw, yCero, y(d.ganancia)),
        class: 'gan-barra' + (d.ganancia < 0 ? ' neg' : ''), 'data-i': i }));
    }
    // Una sola etiqueta directa: el mejor mes.
    if (d === mejor) {
      svg.appendChild(svgEl('text', { x: cx, y: y(d.ganancia) - 6, class: 'gan-valor', 'text-anchor': 'middle' }, pesosRedondo(d.ganancia)));
    }
  });

  // Zonas para el mouse/dedo: toda la columna del mes, mas grande que la barra.
  const tip = el('div', 'gan-tip');
  tip.hidden = true;
  const mostrar = (i, ev) => {
    const d = datos[i];
    svg.querySelectorAll('.gan-barra').forEach((b) => b.classList.toggle('apagada', Number(b.dataset.i) !== i));
    tip.innerHTML = '';
    tip.appendChild(el('b', null, mesLargo(d.mes)));
    tip.appendChild(el('div', 'gan-tip-val' + (d.ganancia < 0 ? ' neg' : ''), (d.ganancia < 0 ? 'Perdida ' : 'Ganancia neta ') + pesos(d.ganancia)));
    const conPrecio = d.lotes.length - d.sinPrecio;
    tip.appendChild(el('div', null, `${conPrecio} lote${conPrecio === 1 ? '' : 's'} · ${d.paquetes.toLocaleString('es-UY')} paquetes`));
    if (d.sinPrecio) tip.appendChild(el('div', 'gan-tip-aviso', `${d.sinPrecio} sin precio (no suma${d.sinPrecio === 1 ? '' : 'n'})`));
    tip.hidden = false;
    const r = box.getBoundingClientRect();
    const cx = M.l + banda * i + banda / 2;
    const izq = Math.min(Math.max(cx - tip.offsetWidth / 2, 0), r.width - tip.offsetWidth);
    tip.style.left = izq + 'px';
    tip.style.top = Math.max(0, Math.min(y(Math.max(0, d.ganancia)), yCero) - tip.offsetHeight - 10) + 'px';
  };
  const ocultar = () => {
    tip.hidden = true;
    svg.querySelectorAll('.gan-barra').forEach((b) => b.classList.remove('apagada'));
  };
  datos.forEach((d, i) => {
    const hit = svgEl('rect', { x: M.l + banda * i, y: M.t, width: banda, height: ph, class: 'gan-hit' });
    hit.addEventListener('mouseenter', (e) => mostrar(i, e));
    hit.addEventListener('click', (e) => mostrar(i, e));
    svg.appendChild(hit);
  });
  svg.addEventListener('mouseleave', ocultar);

  box.appendChild(svg);
  box.appendChild(tip);
}

/* ---------------- Tarjetas ---------------- */

function verLote(lote) {
  setSeccion('lotes');
  $('lBuscar').value = lote;
  $('lPeriodo').value = '0';
  renderLotesList();
}

function renderGanCards(datos) {
  const cont = $('gCards');
  cont.innerHTML = '';
  const conLotes = datos.filter((d) => d.lotes.length).reverse();
  if (!conLotes.length) {
    cont.appendChild(el('p', 'hint', 'No hay lotes en este periodo.'));
    return;
  }
  conLotes.forEach((d) => {
    const card = el('div', 'gan-card');
    const cab = el('div', 'gan-card-cab');
    cab.appendChild(el('b', null, mesLargo(d.mes)));
    cab.appendChild(el('span', 'gan-card-total' + (d.ganancia < 0 ? ' neg' : ''), pesos(d.ganancia)));
    card.appendChild(cab);
    const conPrecio = d.lotes.length - d.sinPrecio;
    card.appendChild(el('div', 'bolsa-det', `${conPrecio} lote${conPrecio === 1 ? '' : 's'} · ${d.paquetes.toLocaleString('es-UY')} paquetes`));
    if (conPrecio) card.appendChild(el('div', 'bolsa-det', `Ventas ${pesos(d.ventas)} · costo ${pesos(d.costo)}`));
    if (d.sinPrecio) card.appendChild(el('div', 'gan-aviso', `${d.sinPrecio} lote${d.sinPrecio === 1 ? '' : 's'} sin precio: no suma${d.sinPrecio === 1 ? '' : 'n'}`));

    const det = el('details', 'gan-lotes');
    det.appendChild(el('summary', null, 'Ver lotes'));
    d.lotes
      .sort((a, b) => fechaLote(a.l).localeCompare(fechaLote(b.l)) || a.l.lote.localeCompare(b.l.lote))
      .forEach(({ l, g }) => {
        const fila = el('div', 'gan-lote');
        const a = el('button', 'link', l.lote);
        a.type = 'button';
        a.title = `Ver el lote ${l.lote}`;
        a.addEventListener('click', () => verLote(l.lote));
        fila.appendChild(a);
        fila.appendChild(el('span', 'gan-lote-info', [l.producto, presentacionDeLote(l), l.paquetes && `${l.paquetes} paq.`].filter(Boolean).join(' · ')));
        fila.appendChild(el('span', 'gan-lote-val' + (g === null ? ' falta' : g < 0 ? ' neg' : ''), g === null ? 'sin precio' : pesos(g)));
        det.appendChild(fila);
      });
    card.appendChild(det);
    cont.appendChild(card);
  });
}

/* ---------------- Seccion ---------------- */

function renderGanancias() {
  if (!$('gChart') || document.body.dataset.seccion !== 'ganancias') return;
  const datos = gananciasPorMes();
  const total = datos.reduce((s, d) => s + d.ganancia, 0);
  const sinPrecio = datos.reduce((s, d) => s + d.sinPrecio, 0);
  const mejor = datos.reduce((a, d) => (d.ganancia > (a ? a.ganancia : 0) ? d : a), null);
  $('gCount').textContent = cloudReady() ? `${cloud.lotes.length} lotes` : '—';

  const tiles = $('gTiles');
  tiles.innerHTML = '';
  const tile = (tit, val, sub, neg) => {
    const t = el('div', 'gan-tile');
    t.appendChild(el('span', null, tit));
    t.appendChild(el('b', neg ? 'neg' : null, val));
    if (sub) t.appendChild(el('small', null, sub));
    tiles.appendChild(t);
  };
  tile('Total del periodo', pesos(total), `${datos.length} mes${datos.length === 1 ? '' : 'es'}`, total < 0);
  tile('Promedio por mes', pesos(total / datos.length), null, total < 0);
  tile('Mejor mes', mejor ? pesos(mejor.ganancia) : '—', mejor ? mesLargo(mejor.mes) : 'sin ganancias');

  $('gAviso').textContent = sinPrecio
    ? `${sinPrecio} lote${sinPrecio === 1 ? '' : 's'} del periodo no tiene${sinPrecio === 1 ? '' : 'n'} precio y no suma${sinPrecio === 1 ? '' : 'n'}: cargalo con "Precio…" en Lotes.`
    : '';
  renderGanChart(datos);
  renderGanCards(datos);
}

function bindGananciasEvents() {
  $('gPeriodo').addEventListener('change', renderGanancias);
  let t = null;
  window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(renderGanancias, 150); });
}
