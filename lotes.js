/* EtiquetApp - lotes: precio sugerido de venta y seccion Lotes.
   El precio se carga y se calcula en Etiquetas (Registro de lotes). La seccion
   Lotes lista los lotes registrados (pestana Lotes) para consultarlos: fecha,
   producto y presentacion, vencimiento, paquetes, precio, bolsas e imagen.
   Usa cloud (cloud.js) y las utilidades de bolsas.js. */

/* Fecha del lote, AAAA-MM-DD: la de su nombre (L-DDMMAA-clave) o, si el lote
   se escribio a mano, la de su ultima actualizacion en la planilla. */
function fechaLote(l) {
  const m = /^L-(\d{2})(\d{2})(\d{2})(?!\d)/i.exec(l.lote);
  if (m) return `20${m[3]}-${m[2]}-${m[1]}`;
  return String(l.actualizado || '').slice(0, 10);
}

/* "250 gr" de la presentacion del catalogo con ese codigo, si existe. */
function presentacionDeLote(l) {
  const c = cloud.catalog.find((x) => String(x.codigo) === String(l.codigo));
  return c && c.cantidad ? `${c.cantidad} ${c.unidad}` : '';
}

/* Ir a una bolsa usada en el lote: abre Bolsas buscandola. */
function verBolsa(id) {
  setSeccion('bolsas');
  $('bBuscar').value = id;
  $('bFiltro').value = 'todas';
  renderBolsasList();
}

/* ---------------- Precio sugerido del lote ---------------- */

/* Por paquete: granel + empaque + etiqueta + agregado = costo, y el precio
   deja `ganancia` % de margen sobre la venta: precio = costo / (1 - g/100).
   Los cuatro valores son de cada lote. Se cargan en dos lugares con los
   mismos campos: Registro de lotes (Etiquetas, el lote de la etiqueta) y la
   ventana Precio… de la seccion Lotes (cualquier lote).

   El granel depende de si las bolsas tildadas ya se terminaron:
   - Todas agotadas: se sabe lo que rindieron de verdad (una bolsa de "25 kg"
     puede dar 24 paquetes de 1 kg). El granel por paquete es lo que costaron
     las bolsas / los paquetes del lote. Si una bolsa tambien se uso en otros
     lotes, su precio se reparte entre ellos segun los kilos envasados en
     cada uno (paquetes x peso del paquete).
   - Alguna sin agotar: todavia no se sabe el rendimiento, y se estima con el
     peso de la bolsa: la mas cara por kilo (precio / peso) x el peso del
     paquete. Al marcarla agotada y volver a guardar, pasa al calculo real. */
const PRECIO_CAMPOS = { empaque: 'lpEmpaque', etiqueta: 'lpEtiqueta', agregado: 'lpAgregado', ganancia: 'lpGanancia' };
const PRECIO_MODAL = { empaque: 'lmEmpaque', etiqueta: 'lmEtiqueta', agregado: 'lmAgregado', ganancia: 'lmGanancia' };
const KG_UNIDAD = { mg: 1e-6, gr: 0.001, kg: 1 };
const redondo = (n) => String(Math.round(n * 100) / 100);
const kgDe = (pres) => pres ? (Number(String(pres.cantidad || '').replace(',', '.')) || 0) * (KG_UNIDAD[pres.unidad] || 0) : 0;

/* Lee los cuatro campos (vacio cuenta como 0) y marca los que no sirven.
   Devuelve { valores, error }. */
function leerPrecio(campos) {
  const valores = {};
  let error = '';
  Object.entries(campos).forEach(([k, id]) => {
    const txt = String($(id).value || '').trim();
    const n = txt ? leerDecimal(txt, k !== 'ganancia') : 0;
    const mal = n === null || (k === 'ganancia' && n >= 100);
    $(id).closest('.field').classList.toggle('missing', mal);
    if (mal && !error) error = k === 'ganancia' ? 'La ganancia es un porcentaje menor que 100.' : `El precio de ${k} no es un numero.`;
    valores[k] = mal ? null : n;
  });
  return { valores, error };
}

/* Granel por paquete con bolsas agotadas: lo que le toca a este lote de cada
   bolsa / sus paquetes. Devuelve { granel, detalle } o { msg }. */
function granelReal(bolsas, kgPaq, lote) {
  const paquetes = Number(lote.paquetes) || 0;
  if (!paquetes) return { msg: 'Cargá la cantidad de paquetes del lote: con la bolsa agotada, el granel sale de lo que rindio.' };
  const kgLote = paquetes * kgPaq;
  let total = 0;
  let compartida = false;
  const partes = [];
  for (const b of bolsas) {
    const otros = cloud.lotes.filter((x) => x.lote !== lote.lote && parseBolsas(x.bolsas).includes(b.id));
    let kgOtros = 0;
    for (const x of otros) {
      const kg = (Number(x.paquetes) || 0) * kgDe(presentacionLote(x));
      if (!kg) return { msg: `La bolsa ${b.id} tambien se uso en el lote ${x.lote}, que no tiene paquetes o su presentacion no esta en gramos o kilos: no se puede repartir su precio.` };
      kgOtros += kg;
    }
    const parte = kgLote / (kgLote + kgOtros);
    total += Number(b.precio) * parte;
    if (otros.length) compartida = true;
    partes.push(otros.length ? `${b.id}: ${Math.round(parte * 100)} %, compartida con ${otros.map((x) => x.lote).join(', ')}` : b.id);
  }
  return {
    granel: total / paquetes,
    detalle: compartida
      ? `Granel: ${pesos(total)} de bolsas ÷ ${paquetes} paquetes (${partes.join('; ')})`
      : `Granel: ${bolsas.map((b) => pesos(b.precio)).join(' + ')} ÷ ${paquetes} paquetes (${partes.join(', ')}, agotada${bolsas.length > 1 ? 's' : ''})`
  };
}

/* `pres`: { cantidad, unidad } del paquete; `ids`: bolsas usadas; `lote`:
   { lote, paquetes } del lote que se calcula.
   Devuelve { ok, msg } o { ok, granel, detalle, estimado, costo, precio }. */
function calcPrecio(pres, ids, valores, lote) {
  if (!pres) return { ok: false, msg: 'La presentacion del lote no esta en el catalogo: no se sabe el peso del paquete.' };
  const kg = kgDe(pres);
  if (!kg) return { ok: false, msg: 'Para calcular el granel, la presentacion tiene que estar en gramos o kilos.' };
  const bolsas = ids.map((id) => cloud.bolsas.find((b) => b.id === id)).filter(Boolean);
  if (!bolsas.length) return { ok: false, msg: 'Tildá la bolsa usada para calcular el costo del granel.' };
  const sinPrecio = bolsas.filter((b) => !(Number(b.precio) > 0));
  if (sinPrecio.length) return { ok: false, msg: `Falta el precio de la bolsa ${sinPrecio.map((b) => b.id).join(', ')} (se carga en Bolsas).` };

  let g;
  const estimado = bolsas.some((b) => b.estado !== 'agotada');
  if (!estimado) {
    g = granelReal(bolsas, kg, lote || {});
    if (g.msg) return { ok: false, msg: g.msg };
  } else {
    const sinPeso = bolsas.filter((b) => !(Number(b.peso) > 0));
    if (sinPeso.length) return { ok: false, msg: `Falta el peso de la bolsa ${sinPeso.map((b) => b.id).join(', ')} (se carga en Bolsas).` };
    const porKgDe = (b) => Number(b.precio) / Number(b.peso);
    const cara = bolsas.reduce((a, b) => (porKgDe(b) > porKgDe(a) ? b : a));
    g = {
      granel: porKgDe(cara) * kg,
      detalle: `Granel estimado: ${kilos(kg)} a ${pesos(porKgDe(cara))} el kg (${cara.id}${bolsas.length > 1 ? ', la mas cara' : ''})`
    };
  }
  const costo = g.granel + valores.empaque + valores.etiqueta + valores.agregado;
  return { ok: true, granel: g.granel, detalle: g.detalle, estimado, costo, precio: costo / (1 - valores.ganancia / 100) };
}

/* Ganancia neta = precio sugerido - costo de produccion: por paquete y, con
   la cantidad de paquetes, la del lote entero. */
function pintarPrecio(box, campos, pres, ids, lote) {
  box.innerHTML = '';
  const { valores, error } = leerPrecio(campos);
  const r = error ? { ok: false, msg: error } : calcPrecio(pres, ids, valores, lote);
  if (!r.ok) { box.appendChild(el('p', 'precio-falta', r.msg)); return; }
  const linea = (txt, val, cls) => {
    const p = el('div', 'precio-linea' + (cls ? ' ' + cls : ''));
    p.appendChild(el('span', null, txt));
    p.appendChild(el('b', null, pesos(val)));
    box.appendChild(p);
  };
  linea(r.detalle, r.granel);
  linea('Empaque', valores.empaque);
  linea('Etiqueta', valores.etiqueta);
  linea('Agregado', valores.agregado);
  linea('Costo por paquete', r.costo, 'total');
  linea(`Precio sugerido (margen ${String(valores.ganancia).replace('.', ',')} %)`, r.precio, 'final');
  // Con precio y costo en centavos, como se guardan: da lo mismo que la seccion Lotes.
  const neta = Number(redondo(r.precio)) - Number(redondo(r.costo));
  linea('Ganancia neta por paquete', neta, 'neta');
  const n = Number(lote && lote.paquetes) || 0;
  if (n > 0) linea(`Ganancia neta del lote (${n} paquetes)`, neta * n, 'neta');
  if (r.estimado) box.appendChild(el('p', 'hint', 'Estimado con el peso de la bolsa. Cuando se termine, marcala agotada y volvé a guardar: el granel pasa a calcularse con los paquetes que rindio.'));
}

/* Columnas del precio para la fila del lote, o null si algun campo no sirve.
   Si falta algo para calcular (bolsa sin precio), quedan los valores
   cargados y el costo y el precio vacios. */
function filaPrecio(campos, pres, ids, lote) {
  const { valores, error } = leerPrecio(campos);
  if (error) return null;
  const r = calcPrecio(pres, ids, valores, lote);
  const campo = (k) => (String($(campos[k]).value || '').trim() ? redondo(valores[k]) : '');
  return {
    empaque: campo('empaque'), etiqueta: campo('etiqueta'), agregado: campo('agregado'), ganancia: campo('ganancia'),
    costoGranel: r.ok ? redondo(r.granel) : '', costo: r.ok ? redondo(r.costo) : '', precio: r.ok ? redondo(r.precio) : ''
  };
}

/* Pone en los campos los valores de `reg` o, si no tiene ninguno, los del
   ultimo lote de la misma presentacion. Devuelve el lote de donde se copiaron. */
function llenarPrecio(campos, reg, codigo, lote) {
  const conPrecio = (x) => Object.keys(campos).some((k) => String(x[k] ?? '') !== '');
  codigo = String(codigo || '').trim();
  const base = reg && conPrecio(reg) ? reg : (codigo ? cloud.lotes
    .filter((x) => String(x.codigo) === codigo && x.lote !== lote && conPrecio(x))
    .sort((a, b) => fechaLote(b).localeCompare(fechaLote(a)) || String(b.actualizado).localeCompare(String(a.actualizado)))[0] : null);
  Object.entries(campos).forEach(([k, id]) => {
    $(id).value = base ? decimalUY(base[k] ?? '') : '';
    $(id).closest('.field').classList.remove('missing');
  });
  return base && base !== reg ? base : null;
}

/* --- en Etiquetas: el lote de la etiqueta seleccionada --- */

const leerPrecioLote = () => leerPrecio(PRECIO_CAMPOS);
const loteActual = () => ({ lote: currentLote(), paquetes: lotePaquetesValor() });
const calcPrecioLote = (valores) => calcPrecio(currentLabel(), [...loteBolsasSel], valores, loteActual());
const precioLoteRow = () => filaPrecio(PRECIO_CAMPOS, currentLabel(), [...loteBolsasSel], loteActual());

function paintPrecioLote() {
  const box = $('lpCalc');
  if (!box) return;
  const lote = currentLote();
  Object.values(PRECIO_CAMPOS).forEach((id) => { $(id).disabled = !lote; });
  if (!lote) { box.innerHTML = ''; return; }
  pintarPrecio(box, PRECIO_CAMPOS, currentLabel(), [...loteBolsasSel], loteActual());
}

/* Al pasar a otro lote: los valores guardados del lote o, si es nuevo, los
   del ultimo lote registrado de la misma presentacion. */
function precioLoteDesde(reg) {
  const copia = reg ? null : llenarPrecio(PRECIO_CAMPOS, null, currentLabel().codigo, currentLote());
  if (reg) llenarPrecio(PRECIO_CAMPOS, reg, '', reg.lote);
  $('lpOrigen').textContent = copia ? `Valores copiados del lote ${copia.lote}: revisalos.` : '';
}

/* --- en la seccion Lotes: ventana Precio… de cualquier lote --- */

let loteModal = null;               // lote que se edita en la ventana
let lmSel = new Set();              // bolsas tildadas en la ventana

const presentacionLote = (l) => cloud.catalog.find((x) => String(x.codigo) === String(l.codigo)) || null;

function openLoteModal(l) {
  if (!requireCloud()) return;
  loteModal = l;
  lmSel = new Set(parseBolsas(l.bolsas));
  const pres = presentacionLote(l);
  $('lmTitulo').textContent = `Precio del lote ${l.lote}`;
  $('lmInfo').textContent = [l.producto, pres && `${pres.cantidad} ${pres.unidad}`, l.paquetes && `${l.paquetes} paquetes`, fechaUY(fechaLote(l))]
    .filter(Boolean).join(' · ');
  // Solo copia de otro lote si este no tiene ningun valor cargado.
  const copia = llenarPrecio(PRECIO_MODAL, l, l.codigo, l.lote);
  $('lmOrigen').textContent = copia ? `Este lote no tenia precio: valores copiados del lote ${copia.lote}. Revisalos.` : '';
  $('lmErr').textContent = '';
  renderLmBolsas();
  $('loteModal').classList.add('show');
  setTimeout(() => $('lmEmpaque').focus(), 30);
}

const closeLoteModal = () => { $('loteModal').classList.remove('show'); loteModal = null; };

/* Bolsas para elegir: las del producto del lote (en cualquier estado: un
   lote viejo pudo usar una que ya esta agotada) y las que el lote ya tenga. */
function renderLmBolsas() {
  const cont = $('lmBolsas');
  cont.innerHTML = '';
  const l = loteModal;
  const prod = normalizar(l.producto);
  const lista = cloud.bolsas
    .filter((b) => lmSel.has(b.id) || normalizar(b.producto) === prod)
    .sort((a, b) => b.ingreso.localeCompare(a.ingreso) || b.id.localeCompare(a.id));
  if (!lista.length) cont.appendChild(el('p', 'hint', 'No hay bolsas registradas de este producto.'));
  lista.forEach((b) => {
    const fila = el('label', 'check bolsa-opc');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = lmSel.has(b.id);
    cb.addEventListener('change', () => {
      if (cb.checked) lmSel.add(b.id); else lmSel.delete(b.id);
      paintLmPrecio();
    });
    fila.appendChild(cb);
    fila.append([b.id, `ingreso ${fechaUY(b.ingreso)}`, b.peso && kilos(b.peso), b.precio !== '' && pesos(b.precio), b.estado]
      .filter(Boolean).join(' · '));
    cont.appendChild(fila);
  });
  paintLmPrecio();
}

function paintLmPrecio() {
  if (loteModal) pintarPrecio($('lmCalc'), PRECIO_MODAL, presentacionLote(loteModal), [...lmSel], loteModal);
}

async function guardarLoteModal() {
  const l = loteModal;
  const row = filaPrecio(PRECIO_MODAL, presentacionLote(l), [...lmSel], l);
  if (!row) { $('lmErr').textContent = leerPrecio(PRECIO_MODAL).error; return; }
  const datos = { lote: l.lote, bolsas: [...lmSel].sort().join(', '), ...row };
  const ok = await cloudTask('Guardando el precio del lote…', async () => {
    await gUpsert('Lotes', 'lote', datos);
    return true;
  });
  if (!ok) return;
  Object.assign(l, datos, gStamp());
  closeLoteModal();
  // Si ese lote esta abierto en Etiquetas, se ve lo nuevo (y no se pisa
  // despues con lo viejo al tocar Actualizar registro).
  if (currentLote() === l.lote) { loteBolsasDesde(l); precioLoteDesde(l); }
  refreshLoteUI();
  refreshBolsasUI();                   // tarjetas de bolsas (lotes) y de lotes
  toast(row.precio ? `Lote ${l.lote}: precio sugerido ${pesos(row.precio)}` : `Lote ${l.lote} actualizado (sin precio: falta un dato para calcularlo)`);
}
/* ---------------- Reimprimir etiquetas de un lote ---------------- */

/* Carga en Etiquetas la presentacion del lote con SU lote y vencimiento (no
   genera uno nuevo como al elegir el producto) y la cantidad de etiquetas
   pedida, que puede ser menor que los paquetes: se reimprimen las que se
   rompieron o faltaron. El registro del lote no se toca. */
let loteReimp = null;

function openReimpModal(l) {
  loteReimp = l;
  const pres = presentacionLote(l);
  $('riTitulo').textContent = `Reimprimir etiquetas del lote ${l.lote}`;
  $('riInfo').textContent = [l.producto, pres && `${pres.cantidad} ${pres.unidad}`,
    l.vencimiento ? `vence ${l.vencimiento}` : 'sin vencimiento', l.paquetes && `${l.paquetes} paquetes`]
    .filter(Boolean).join(' · ');
  $('riCant').value = Number(l.paquetes) > 0 ? Math.min(Number(l.paquetes), MAX_QTY) : '';
  $('riCant').closest('.field').classList.remove('missing');
  $('riErr').textContent = pres ? '' : 'La presentacion de este lote ya no esta en el catalogo: se cargan producto, lote, vencimiento y codigo, y el resto queda para completar.';
  $('reimpModal').classList.add('show');
  setTimeout(() => { $('riCant').focus(); $('riCant').select(); }, 30);
}

const closeReimpModal = () => { $('reimpModal').classList.remove('show'); loteReimp = null; };

function reimprimirLote() {
  const l = loteReimp;
  if (!l) return;
  const txt = String($('riCant').value || '').trim();
  const n = Number(txt);
  if (!/^\d+$/.test(txt) || n < 1 || n > MAX_QTY) {
    $('riCant').closest('.field').classList.add('missing');
    $('riErr').textContent = `La cantidad es un numero entero entre 1 y ${MAX_QTY}.`;
    return;
  }
  const c = presentacionLote(l);
  const label = cloneLabel(c
    ? { producto: c.producto, cantidad: c.cantidad, unidad: c.unidad, codigo: c.codigo,
        ingredientes: c.ingredientes, infoExtra: c.infoExtra, nutri: c.nutri }
    : { producto: l.producto, codigo: l.codigo });
  label.lote = l.lote;
  label.venc = l.vencimiento || '';
  if (c && c.tipo && BARCODE_RULES[c.tipo] && c.tipo !== state.cfg.barcodeType) {
    state.cfg.barcodeType = c.tipo;
    bcCache.clear();
    syncControls();
    persist();
  }
  closeReimpModal();

  state.items = [];
  state.sel = 0;
  setQty(1, label);
  loteBolsasDesde(l);                  // bolsas.js: las bolsas del lote, como estan registradas
  if (!c) resetBusquedaProducto();     // cloud.js: que el buscador no muestre otro producto
  setSeccion('etiquetas');
  /* paintLote, al ver un lote distinto, arma una etiqueta por paquete: se
     corre ya y despues se fija la cantidad pedida (el lote queda "visto" y
     no se vuelve a cambiar). */
  paintLote();
  setQty(n, label);
  renderSheets();
  fillForm();
  const aviso = !l.vencimiento ? ' · el lote no tiene vencimiento: cargalo antes de imprimir'
    : !(Number(l.paquetes) > 0) ? ' · el lote no tiene paquetes registrados: cargalos en Registro de lotes para poder imprimir'
    : !c ? ' · completá los datos que faltan' : '';
  toast(`Lote ${l.lote}: ${n} etiqueta${n > 1 ? 's' : ''} lista${n > 1 ? 's' : ''} para reimprimir${aviso}`, !!aviso);
}

/* ---------------- Seccion Lotes ---------------- */

let lotesThumbObs = null;

function renderLotesList() {
  const cont = $('lList');
  if (!cont) return;
  cont.innerHTML = '';
  const dias = Number($('lPeriodo').value) || 0;
  const desde = dias ? new Date(Date.now() - dias * 864e5).toISOString().slice(0, 10) : '';
  const palabras = normalizar($('lBuscar').value).split(/\s+/).filter(Boolean);
  const lista = cloud.lotes
    .map((l) => ({ l, fecha: fechaLote(l) }))
    .filter(({ fecha }) => !desde || fecha >= desde)
    .filter(({ l }) => {
      const donde = normalizar(`${l.lote} ${l.producto} ${presentacionDeLote(l)} ${l.codigo} ${l.bolsas} ${l.vencimiento}`);
      return palabras.every((p) => donde.includes(p));
    })
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.l.lote.localeCompare(a.l.lote));

  $('lCount').textContent = cloudReady() ? `${cloud.lotes.length} registrados` : '—';
  const paquetes = lista.reduce((s, { l }) => s + (Number(l.paquetes) || 0), 0);
  $('lResumen').textContent = lista.length
    ? `${lista.length} lote${lista.length > 1 ? 's' : ''} · ${paquetes.toLocaleString('es-UY')} paquetes`
    : '';
  if (!lista.length) {
    cont.appendChild(el('p', 'hint', cloud.lotes.length ? 'Ningun lote coincide con la busqueda.' : 'Todavia no hay lotes registrados.'));
    return;
  }

  // Igual que en Bolsas: las imagenes se bajan recien cuando la tarjeta se ve.
  if (lotesThumbObs) lotesThumbObs.disconnect();
  lotesThumbObs = 'IntersectionObserver' in window
    ? new IntersectionObserver((entradas) => entradas.forEach((e) => {
        if (!e.isIntersecting) return;
        lotesThumbObs.unobserve(e.target);
        cargarFoto(e.target.dataset.foto, e.target.querySelector('img'));
      }), { rootMargin: '200px' })
    : null;

  lista.forEach(({ l, fecha }) => {
    const card = el('div', 'bolsa-card lote-card');
    const thumb = el('div', 'bolsa-thumb' + (l.imagen ? '' : ' vacia'));
    if (l.imagen) {
      const img = el('img');
      img.alt = `Imagen del lote ${l.lote}`;
      img.title = 'Abrir en tamano real';
      thumb.appendChild(img);
      thumb.dataset.foto = l.imagen;
      thumb.addEventListener('click', () => {
        const url = l.enlace || img.src;
        if (url) window.open(url, '_blank', 'noopener');
      });
      if (lotesThumbObs) lotesThumbObs.observe(thumb); else cargarFoto(l.imagen, img);
    } else {
      thumb.appendChild(el('span', null, 'sin imagen'));
    }
    card.appendChild(thumb);

    const info = el('div', 'bolsa-info');
    const cab = el('div', 'bolsa-cab');
    cab.appendChild(el('b', null, l.lote));
    cab.appendChild(el('span', 'lote-fecha', fechaUY(fecha)));
    info.appendChild(cab);
    info.appendChild(el('div', 'bolsa-prod', [l.producto, presentacionDeLote(l)].filter(Boolean).join(' · ')));
    info.appendChild(el('div', 'bolsa-det', [
      l.paquetes !== '' && `${l.paquetes} paquetes`,
      l.vencimiento ? `Vence ${l.vencimiento}` : 'Sin vencimiento',
      l.codigo && `Codigo ${l.codigo}`
    ].filter(Boolean).join(' · ')));
    if (String(l.precio ?? '') !== '') {
      info.appendChild(el('div', 'lote-precio', `Precio sugerido ${pesos(l.precio)}` +
        (String(l.costo ?? '') !== '' ? ` · costo ${pesos(l.costo)}` : '')));
      if (String(l.costo ?? '') !== '') {
        const neta = Number(l.precio) - Number(l.costo);
        const n = Number(l.paquetes) || 0;
        info.appendChild(el('div', 'lote-precio', `Ganancia neta ${pesos(neta)} por paquete` + (n > 0 ? ` · ${pesos(neta * n)} el lote` : '')));
      }
    }
    const bolsas = parseBolsas(l.bolsas);
    const fila = el('div', 'bolsa-lotes', bolsas.length ? 'Bolsas: ' : 'Sin bolsas registradas');
    bolsas.forEach((id, i) => {
      const a = el('button', 'link', id);
      a.type = 'button';
      a.title = `Ver la bolsa ${id}`;
      a.addEventListener('click', () => verBolsa(id));
      if (i) fila.appendChild(document.createTextNode(', '));
      fila.appendChild(a);
    });
    info.appendChild(fila);
    if (l.por) info.appendChild(el('div', 'bolsa-det', `Registrado por ${l.por}`));
    const editar = el('button', 'btn ghost small lote-btn', String(l.precio ?? '') !== '' ? 'Modificar precio…' : 'Precio…');
    editar.type = 'button';
    editar.addEventListener('click', () => openLoteModal(l));
    const reimp = el('button', 'btn ghost small lote-btn', 'Reimprimir etiquetas…');
    reimp.type = 'button';
    reimp.addEventListener('click', () => openReimpModal(l));
    const botones = el('div', 'lote-botones');
    botones.append(editar, reimp);
    info.appendChild(botones);
    card.appendChild(info);
    cont.appendChild(card);
  });
}

function bindLotesEvents() {
  $('lBuscar').addEventListener('input', renderLotesList);
  $('lPeriodo').addEventListener('change', renderLotesList);
  Object.values(PRECIO_CAMPOS).forEach((id) => $(id).addEventListener('input', paintPrecioLote));

  Object.values(PRECIO_MODAL).forEach((id) => $(id).addEventListener('input', paintLmPrecio));
  $('lmOk').addEventListener('click', guardarLoteModal);
  $('lmCancel').addEventListener('click', closeLoteModal);
  $('loteModal').addEventListener('click', (e) => { if (e.target === $('loteModal')) closeLoteModal(); });
  $('loteModal').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeLoteModal();
    if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type === 'text') guardarLoteModal();
  });

  $('riOk').addEventListener('click', reimprimirLote);
  $('riCancel').addEventListener('click', closeReimpModal);
  $('reimpModal').addEventListener('click', (e) => { if (e.target === $('reimpModal')) closeReimpModal(); });
  $('reimpModal').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeReimpModal();
    if (e.key === 'Enter') reimprimirLote();
  });
}
