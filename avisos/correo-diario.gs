/**
 * Ruteka · avisos por correo (Google Apps Script).
 *
 * Se instala en la cuenta de Gmail que envía los avisos (por ejemplo avisosruteka@gmail.com) y hace dos cosas:
 *  1. Correo diario: cada día hábil, a la hora que elijas, un resumen con lo que hay que gestionar
 *     (recordatorios de «Mi agenda», solicitudes por responder, despachos del día y pagos pendientes).
 *  2. Avisos al momento: cada 10 minutos revisa Ruteka y avisa una sola vez cada novedad
 *     (entregado, no entregado, nueva fecha propuesta, solicitud programada o reprogramada…).
 *     Los que van a la agencia te llegan en copia.
 *
 * MODO PRUEBA (propiedad MODO_PRUEBA = SI, el valor inicial): ningún correo sale a las agencias;
 * todos te llegan solo a ti con el asunto «[Prueba · iría a …]». Cámbiala a NO cuando estés conforme.
 *
 * Los datos privados NO van en este archivo (el repositorio es público). Se guardan en
 * Configuración del proyecto → Propiedades del script:
 *   PARA          correo que recibe los avisos
 *   RUTEKA_EMAIL  usuario de Ruteka con el que el script lee los datos
 *   RUTEKA_CLAVE  su contraseña
 * Instrucciones completas: avisos/README.md
 */

const PROYECTO = 'ruteka-f1c53';
const API_KEY = 'AIzaSyBMzlvZlBg1FZZzx3n-GRVFm9gB6iIN1Y8'; // clave web pública de Ruteka (la misma de index.html)
const URL_RUTEKA = 'https://operaciones-kennedy.github.io';
const ZONA = 'America/Santiago';
const HORA_AVISO = 8;            // hora del correo (0–23), en hora de Chile
const DIAS_PAGOS = 180;          // cuántos días hacia atrás se revisan los pagos pendientes
const BASE = 'https://firestore.googleapis.com/v1/projects/' + PROYECTO + '/databases/(default)/documents/';

/** Ejecútala una vez: programa el correo diario y los avisos al momento (cada 10 minutos). */
function instalarTodo() {
  instalarAvisoDiario();
  const props = PropertiesService.getScriptProperties();
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'revisarNovedades')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('revisarNovedades').timeBased().everyMinutes(10).create();
  // Solo se avisa lo que pase desde ahora (no se reenvía lo antiguo).
  if (!props.getProperty('INICIO')) props.setProperty('INICIO', new Date().toISOString());
  if (!props.getProperty('MODO_PRUEBA')) props.setProperty('MODO_PRUEBA', 'SI');
  Logger.log('Listo: correo diario a las ' + HORA_AVISO + ':00 y avisos cada 10 minutos. Modo prueba: ' + props.getProperty('MODO_PRUEBA'));
}

/** Programa solo el correo diario. */
function instalarAvisoDiario() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'enviarAvisosDelDia')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('enviarAvisosDelDia').timeBased().everyDays(1).atHour(HORA_AVISO).inTimezone(ZONA).create();
  Logger.log('Listo: el aviso se enviará cada día hábil cerca de las ' + HORA_AVISO + ':00.');
}

/** Ejecútala para mandar un correo de prueba ahora mismo (aunque sea fin de semana). */
function probarAhora() { enviarAvisosDelDia(true); }

function enviarAvisosDelDia(forzar) {
  const props = PropertiesService.getScriptProperties();
  const para = props.getProperty('PARA');
  if (!para) throw new Error('Falta la propiedad PARA (correo que recibe los avisos).');
  const ahora = new Date();
  const diaSemana = Number(Utilities.formatDate(ahora, ZONA, 'u')); // 1 = lunes … 7 = domingo
  if (!forzar && diaSemana > 5) return;
  const hoy = Utilities.formatDate(ahora, ZONA, 'yyyy-MM-dd');
  const token = iniciarSesion(props.getProperty('RUTEKA_EMAIL'), props.getProperty('RUTEKA_CLAVE'));

  // 1) Recordatorios de Mi agenda: los de hoy y los atrasados que no están hechos.
  const agenda = (jsonDe(leer('hojasDeRuta/agenda', token)) || {}).items || [];
  const recordatorios = agenda.filter(x => !x.hecho && x.fecha <= hoy).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const proximos = agenda.filter(x => !x.hecho && x.fecha > hoy && x.fecha <= sumarDias(hoy, 3));

  // 2) Solicitudes por responder (este mes y el anterior).
  const meses = [hoy.slice(0, 7), Utilities.formatDate(new Date(ahora.getFullYear(), ahora.getMonth() - 1, 1), ZONA, 'yyyy-MM')];
  const sols = [].concat(...meses.map(m => ((jsonDe(leer('hojasDeRuta/sol_' + m, token)) || {}).solicitudes || [])));
  const porResponder = sols.filter(s => s.estado === 'pendiente');

  // 3) Despachos de hoy.
  const ruta = jsonDe(leer('hojasDeRuta/' + hoy, token));
  const despHoy = ((ruta && ruta.rows) || []).filter(r => r.cliente || r.direccion);
  const andinaHoy = despHoy.filter(r => r.envio === 'andina').length;
  const retiraHoy = despHoy.filter(r => r.envio === 'retira').length;

  // 4) Pagos pendientes al transportista (sin los envíos directos de Andina, que no tienen costo).
  const pagos = pagosPendientes(token, hoy);

  const n = recordatorios.length + porResponder.length;
  const asunto = 'Ruteka · ' + fechaCorta(hoy) + ': ' + (n ? n + ' cosa(s) por gestionar' : 'todo al día');
  const html = armarCorreo({ hoy, recordatorios, proximos, porResponder, despHoy, andinaHoy, retiraHoy, pagos, n });
  MailApp.sendEmail({ to: para, subject: asunto, htmlBody: html, name: 'Avisos Ruteka' });
}

function pagosPendientes(token, hoy) {
  const desde = sumarDias(hoy, -DIAS_PAGOS);
  const fechas = [];
  let pagina = '';
  do {
    const r = leer('hojasResumen?pageSize=300' + (pagina ? '&pageToken=' + encodeURIComponent(pagina) : ''), token);
    ((r && r.documents) || []).forEach(d => {
      const f = valor(d.fields && d.fields.fecha);
      const n = Number(valor(d.fields && d.fields.despachos) || 0);
      if (/^\d{4}-\d{2}-\d{2}$/.test(f || '') && f >= desde && f <= hoy && n) fechas.push(f);
    });
    pagina = r && r.nextPageToken;
  } while (pagina);
  let total = 0, despachos = 0, sinFactura = 0, masAntiguo = '';
  for (let i = 0; i < fechas.length; i += 100) {
    const nombres = fechas.slice(i, i + 100).map(f => 'projects/' + PROYECTO + '/databases/(default)/documents/hojasDeRuta/' + f);
    const resp = pedir(BASE.replace(/documents\/$/, 'documents:batchGet'), token, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ documents: nombres }) });
    resp.filter(x => x.found).forEach(x => {
      const st = jsonDe(x.found) || {};
      const fecha = x.found.name.split('/').pop();
      (st.rows || []).forEach(r => {
        const tarifa = Number(r.tarifa) || 0;
        if (r.envio === 'andina' || r.envio === 'retira' || !tarifa || r.pagado || !(r.cliente || r.direccion)) return;
        total += tarifa; despachos++;
        if (!String(r.numeroFactura || '').trim()) sinFactura++;
        if (!masAntiguo || fecha < masAntiguo) masAntiguo = fecha;
      });
    });
  }
  return { total, despachos, sinFactura, masAntiguo };
}

function armarCorreo(d) {
  const linea = t => '<p style="margin:0 0 6px;padding:8px 10px;background:#F4F7F6;border-radius:8px;font-size:14px;line-height:1.4">' + t + '</p>';
  const bloque = (titulo, color, items, vacio) => '<p style="margin:16px 0 6px;font-size:12px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:' + color + '">' + titulo + '</p>' +
    (items.length ? items.map(linea).join('') : '<p style="margin:0;font-size:14px;color:#6B8280">' + vacio + '</p>');
  const tipos = { reprogramar: 'Reprogramar entrega', pedir: 'Pedir a Andina', coordinar: 'Coordinar con Andina', otro: 'Recordatorio' };
  const rec = d.recordatorios.map(x => '<b>' + esc(tipos[x.tipo] || 'Recordatorio') + '</b>' + (x.fecha < d.hoy ? ' <span style="color:#B3261E">(atrasado, ' + fechaCorta(x.fecha) + ')</span>' : '') + ' · ' + esc([x.frente, x.texto].filter(Boolean).join(' · ') || 'sin detalle') + (x.entrega ? ' · entrega ' + fechaCorta(x.entrega) : ''));
  const prox = d.proximos.map(x => fechaCorta(x.fecha) + ' · ' + esc(tipos[x.tipo] || 'Recordatorio') + ' · ' + esc(x.frente || ''));
  const sol = d.porResponder.map(s => '<b>' + esc((s.solicitante && (s.solicitante.empresa || s.solicitante.nombre)) || 'Solicitud') + '</b> pidió ' + (s.despachos || []).length + ' despacho(s) para el ' + fechaCorta(s.fecha) + (s.envio === 'andina' ? ' · directo Andina' : s.envio === 'retira' ? ' · retira directo' : ''));
  const hoyTxt = d.despHoy.length ? [d.despHoy.length + ' despacho(s) en la ruta de hoy' + (d.andinaHoy ? ' · ' + d.andinaHoy + ' directo Andina (sin costo)' : '') + (d.retiraHoy ? ' · ' + d.retiraHoy + ' retira directo (sin costo)' : '')] : [];
  const p = d.pagos;
  const pagos = p.despachos ? [p.despachos + ' despacho(s) por pagar al transportista · <b>' + dinero(p.total) + '</b>', p.sinFactura + ' sin N° de factura · el más antiguo es del ' + fechaCorta(p.masAntiguo)] : [];
  return '<div style="font-family:Arial,Helvetica,sans-serif;color:#12302E;max-width:620px">' +
    '<div style="background:#12302E;color:#F4F7F6;padding:16px 20px;border-radius:10px 10px 0 0"><p style="margin:0;font-size:20px;font-weight:bold">' +
    (d.n ? 'Buenos días. Hoy tienes ' + d.n + ' cosa(s) por gestionar.' : 'Buenos días. Hoy no hay nada atrasado.') + '</p></div>' +
    '<div style="padding:4px 20px 20px;border:1px solid #D5E2E0;border-top:none;border-radius:0 0 10px 10px">' +
    bloque('Recordatorios de hoy', '#A04F0F', rec, 'Nada pendiente en Mi agenda.') +
    (prox.length ? bloque('Próximos 3 días', '#4A615F', prox, '') : '') +
    bloque('Solicitudes por responder', '#0B7A6B', sol, 'No hay solicitudes esperando respuesta.') +
    bloque('Despachos de hoy', '#0B7A6B', hoyTxt, 'No hay ruta cargada para hoy.') +
    bloque('Pagos al transportista', '#4A615F', pagos, 'No hay pagos pendientes.') +
    '<p style="margin:20px 0 0"><a href="' + URL_RUTEKA + '" style="background:#0B7A6B;color:#FFFFFF;text-decoration:none;font-weight:bold;padding:10px 16px;border-radius:8px;display:inline-block">Abrir Ruteka</a></p>' +
    '</div></div>';
}

/* ---------- Acceso a Ruteka (Firebase) ---------- */
function iniciarSesion(email, clave) {
  if (!email || !clave) throw new Error('Faltan las propiedades RUTEKA_EMAIL y RUTEKA_CLAVE.');
  const r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + API_KEY, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    payload: JSON.stringify({ email: email, password: clave, returnSecureToken: true })
  });
  if (r.getResponseCode() !== 200) throw new Error('No se pudo entrar a Ruteka con ' + email + ': ' + r.getContentText());
  return JSON.parse(r.getContentText()).idToken;
}
function leer(ruta, token) {
  const r = UrlFetchApp.fetch(BASE + ruta, { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  if (r.getResponseCode() === 404) return null;
  if (r.getResponseCode() !== 200) throw new Error('Error al leer ' + ruta + ': ' + r.getContentText());
  return JSON.parse(r.getContentText());
}
function pedir(url, token, opciones) {
  const r = UrlFetchApp.fetch(url, Object.assign({ headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true }, opciones));
  if (r.getResponseCode() !== 200) throw new Error('Error en ' + url + ': ' + r.getContentText());
  return JSON.parse(r.getContentText());
}
function jsonDe(doc) {
  const s = doc && doc.fields && doc.fields.json && doc.fields.json.stringValue;
  return s ? JSON.parse(s) : null;
}
function valor(v) {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  return null;
}

/* ---------- Utilidades ---------- */
function sumarDias(f, n) {
  const [y, m, d] = f.split('-').map(Number);
  return Utilities.formatDate(new Date(y, m - 1, d + n, 12), ZONA, 'yyyy-MM-dd');
}
function fechaCorta(f) { return f ? f.split('-').reverse().slice(0, 2).join('/') : '—'; }
function dinero(n) { return '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
function esc(t) { return String(t || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

/* ====================== Avisos al momento ====================== */
const DIAS_NOVEDADES = 3; // se revisan las novedades de los últimos días

/** Manda ahora un ejemplo de cada aviso, solo a ti, para ver cómo se ven. */
function probarAvisos() {
  const para = PropertiesService.getScriptProperties().getProperty('PARA');
  if (!para) throw new Error('Falta la propiedad PARA.');
  const ej = { cliente: 'Teatro Municipal', direccion: 'Agustinas 794', comuna: 'Santiago', productos: '2 cajas' };
  const ejemplos = [
    aviso('entregado', { row: Object.assign({}, ej, { entrega: { horaEntrega: '11:40', recibidoPor: 'Carolina', fotoUrl: URL_RUTEKA } }), fecha: hoyChile(), sol: { solicitante: { nombre: 'Colomba', empresa: 'Burson' } } }),
    aviso('no-entregado', { row: Object.assign({}, ej, { entrega: { motivo: 'Local cerrado' } }), fecha: hoyChile(), sol: { solicitante: { nombre: 'Colomba', empresa: 'Burson' } } }),
    aviso('propuesta', { sol: { solicitante: { nombre: 'Colomba', empresa: 'Burson' }, fecha: sumarDias(hoyChile(), 1), despachos: [ej] }, paso: { fecha: sumarDias(hoyChile(), 2), comentario: 'Ese día el camión va lleno' } }),
    aviso('programada', { sol: { solicitante: { nombre: 'Colomba', empresa: 'Burson' }, despachos: [ej] }, paso: { fecha: sumarDias(hoyChile(), 2) } })
  ];
  ejemplos.forEach(a => MailApp.sendEmail({ to: para, subject: '[Ejemplo] ' + a.asunto, htmlBody: a.html, name: 'Avisos Ruteka' }));
  Logger.log('Se enviaron ' + ejemplos.length + ' ejemplos a ' + para + '.');
}

function revisarNovedades() {
  const props = PropertiesService.getScriptProperties();
  const yo = String(props.getProperty('PARA') || '').trim();
  if (!yo) throw new Error('Falta la propiedad PARA.');
  const prueba = String(props.getProperty('MODO_PRUEBA') || 'SI').toUpperCase() !== 'NO';
  const inicio = props.getProperty('INICIO') || new Date().toISOString();
  const desde = new Date(Math.max(Date.parse(inicio), Date.now() - DIAS_NOVEDADES * 86400000)).toISOString();
  const enviados = JSON.parse(props.getProperty('ENVIADOS') || '{}');
  const token = iniciarSesion(props.getProperty('RUTEKA_EMAIL'), props.getProperty('RUTEKA_CLAVE'));
  const hoy = hoyChile();
  const ahora = new Date();
  const meses = [hoy.slice(0, 7), Utilities.formatDate(new Date(ahora.getFullYear(), ahora.getMonth() - 1, 1), ZONA, 'yyyy-MM')];
  const sols = [].concat(...meses.map(m => ((jsonDe(leer('hojasDeRuta/sol_' + m, token)) || {}).solicitudes || [])));
  const solPorId = {}; sols.forEach(x => { solPorId[x.id] = x; });
  const novedades = [];

  // Solicitudes: cada paso del historial.
  const PARA_AGENCIA = { propuesta: 1, programada: 1, reprogramada: 1, rechazada: 1 };
  const PARA_MI = { solicitada: 1, contrapropuesta: 1, aceptada: 1, cancelada: 1 };
  sols.forEach(sol => (sol.historial || []).forEach(paso => {
    if (!paso.at || paso.at < desde || !(PARA_AGENCIA[paso.accion] || PARA_MI[paso.accion])) return;
    novedades.push({ clave: 's|' + sol.id + '|' + paso.accion + '|' + paso.at, tipo: paso.accion, sol, paso, aAgencia: !!PARA_AGENCIA[paso.accion] });
  }));

  // Despachos de hoy y de ayer: entregado / no entregado.
  [sumarDias(hoy, -1), hoy].forEach(fecha => {
    const st = jsonDe(leer('hojasDeRuta/' + fecha, token));
    ((st && st.rows) || []).forEach(r => {
      if (r.estado !== 'entregado' && r.estado !== 'no-entregado') return;
      const ev = (r.eventos || []).filter(e => e.tipo === r.estado).map(e => e.at).pop() || (r.entrega && r.entrega.registradoAt) || '';
      if (!ev || ev < desde) return;
      const sol = r.solicitudId ? solPorId[r.solicitudId] : null;
      if (r.estado === 'entregado' && !destinatarios(sol, yo)) return; // las entregas sin agencia a quien avisar no generan aviso
      novedades.push({ clave: 'r|' + fecha + '|' + r.id + '|' + r.estado + '|' + ev, tipo: r.estado, row: r, fecha, sol, aAgencia: !!sol });
    });
  });

  let n = 0;
  novedades.forEach(nv => {
    if (enviados[nv.clave]) return;
    const a = aviso(nv.tipo, nv);
    const agencia = nv.aAgencia ? destinatarios(nv.sol, yo) : '';
    const vaAAgencia = !!agencia;
    if (vaAAgencia && prueba) {
      MailApp.sendEmail({ to: yo, subject: '[Prueba · iría a ' + agencia + '] ' + a.asunto, htmlBody: a.html, name: 'Avisos Ruteka' });
    } else if (vaAAgencia) {
      MailApp.sendEmail({ to: agencia, cc: yo, subject: a.asunto, htmlBody: a.html, name: 'Avisos Ruteka' });
    } else {
      MailApp.sendEmail({ to: yo, subject: a.asunto, htmlBody: a.html, name: 'Avisos Ruteka' });
    }
    enviados[nv.clave] = new Date().toISOString();
    n++;
  });
  // Se olvidan los avisos de hace más de 10 días (la lista no crece sin fin).
  const limite = new Date(Date.now() - 10 * 86400000).toISOString();
  Object.keys(enviados).forEach(k => { if (enviados[k] < limite) delete enviados[k]; });
  props.setProperty('ENVIADOS', JSON.stringify(enviados));
  if (n) Logger.log('Avisos enviados: ' + n + (prueba ? ' (modo prueba)' : ''));
}

/**
 * Correos de la agencia para una solicitud: quien la pidió en Ruteka (si no fue la operación)
 * más los «Correos para avisos» de la solicitud. Sin repetir y sin el tuyo (vas en copia).
 */
function destinatarios(sol, yo) {
  if (!sol) return '';
  const valido = x => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x);
  const lista = [].concat(sol.porOperacion ? [] : [sol.por], sol.avisar || [])
    .map(x => String(x || '').trim().toLowerCase())
    .filter(x => valido(x) && x !== String(yo).trim().toLowerCase());
  return lista.filter((x, i) => lista.indexOf(x) === i).join(', ');
}

/** Arma el asunto y el cuerpo de cada aviso. */
function aviso(tipo, d) {
  const sol = d.sol || {};
  const quien = (sol.solicitante && (sol.solicitante.empresa || sol.solicitante.nombre)) || 'la agencia';
  const hola = '<p>Hola' + (sol.solicitante && sol.solicitante.nombre ? ' ' + esc(sol.solicitante.nombre) : '') + ',</p>';
  const lista = (sol.despachos || []).map(x => '<li>' + esc([x.cliente, x.direccion, x.comuna].filter(Boolean).join(' · ')) + '</li>').join('');
  const r = d.row || {};
  const e = r.entrega || {};
  const donde = esc([r.direccion, r.comuna].filter(Boolean).join(', '));
  const p = d.paso || {};
  const c = {
    'entregado': ['Entregado: ' + (r.cliente || 'tu despacho'),
      hola + '<p>Tu despacho a <b>' + esc(r.cliente || '') + '</b> (' + donde + ') <b>fue entregado</b> el ' + fechaCorta(d.fecha) + (e.horaEntrega ? ' a las ' + esc(e.horaEntrega) : '') + '.</p>' +
      (e.recibidoPor ? '<p>Recibió: ' + esc(e.recibidoPor) + '</p>' : '') + (/^https?:/.test(e.fotoUrl || '') ? '<p><a href="' + esc(e.fotoUrl) + '">Ver la foto de la entrega</a></p>' : '')],
    'no-entregado': ['No entregado: ' + (r.cliente || 'despacho'),
      (d.sol ? hola : '<p>Aviso de Ruteka:</p>') + '<p>El despacho a <b>' + esc(r.cliente || '') + '</b> (' + donde + ') <b>no se pudo entregar</b> el ' + fechaCorta(d.fecha) + (e.motivo ? '.<br>Motivo: <b>' + esc(e.motivo) + '</b>' : '') + '.</p><p>Lo vamos a reprogramar y te avisamos la nueva fecha.</p>'],
    'propuesta': ['Te proponemos otra fecha para tu despacho',
      hola + '<p>Para tu solicitud' + (sol.fecha ? ' del ' + fechaCorta(sol.fecha) : '') + ' te proponemos el <b>' + fechaCorta(p.fecha) + '</b>.' + (p.comentario ? '<br>Comentario: ' + esc(p.comentario) : '') + '</p><ul>' + lista + '</ul><p>Entra a Ruteka para aceptarla o proponer otra.</p>'],
    'programada': ['Tu despacho quedó programado para el ' + fechaCorta(p.fecha || sol.rutaFecha),
      hola + '<p>Tu solicitud quedó <b>programada para el ' + fechaCorta(p.fecha || sol.rutaFecha) + '</b>.</p><ul>' + lista + '</ul>'],
    'reprogramada': ['Cambió la fecha de tu despacho: ' + fechaCorta(p.fecha),
      hola + '<p>Tu despacho pasó del <b>' + fechaCorta(p.desde) + '</b> al <b>' + fechaCorta(p.fecha) + '</b>.</p><ul>' + lista + '</ul>'],
    'rechazada': ['Tu solicitud no se pudo programar',
      hola + '<p>Tu solicitud' + (sol.fecha ? ' del ' + fechaCorta(sol.fecha) : '') + ' no se pudo programar.' + (p.comentario ? '<br>Motivo: ' + esc(p.comentario) : '') + '</p><ul>' + lista + '</ul>'],
    'solicitada': ['Nueva solicitud de ' + quien, '<p><b>' + esc(quien) + '</b> pidió ' + (sol.despachos || []).length + ' despacho(s) para el <b>' + fechaCorta(sol.fecha) + '</b>.</p><ul>' + lista + '</ul>'],
    'contrapropuesta': [quien + ' propuso otra fecha', '<p><b>' + esc(quien) + '</b> propuso el <b>' + fechaCorta(p.fecha) + '</b>.' + (p.comentario ? '<br>Comentario: ' + esc(p.comentario) : '') + '</p><ul>' + lista + '</ul>'],
    'aceptada': [quien + ' aceptó la fecha', '<p><b>' + esc(quien) + '</b> aceptó el <b>' + fechaCorta(p.fecha) + '</b>. Ya quedó en la ruta.</p><ul>' + lista + '</ul>'],
    'cancelada': [quien + ' canceló una solicitud', '<p><b>' + esc(quien) + '</b> canceló su solicitud.' + (p.comentario ? '<br>Motivo: ' + esc(p.comentario) : '') + '</p><ul>' + lista + '</ul>']
  }[tipo];
  return {
    asunto: 'Ruteka · ' + c[0],
    html: '<div style="font-family:Arial,Helvetica,sans-serif;color:#12302E;max-width:600px">' +
      '<div style="background:#12302E;color:#F4F7F6;padding:14px 18px;border-radius:10px 10px 0 0;font-size:18px;font-weight:bold">' + esc(c[0]) + '</div>' +
      '<div style="padding:8px 18px 18px;border:1px solid #D5E2E0;border-top:none;border-radius:0 0 10px 10px;font-size:14px;line-height:1.5">' + c[1] +
      '<p style="margin-top:18px"><a href="' + URL_RUTEKA + '" style="background:#0B7A6B;color:#FFFFFF;text-decoration:none;font-weight:bold;padding:9px 14px;border-radius:8px;display:inline-block">Abrir Ruteka</a></p></div></div>'
  };
}
function hoyChile() { return Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd'); }
