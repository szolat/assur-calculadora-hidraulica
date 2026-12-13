// ASSUR — Calculadora Isocindu → CRM ASSUR (ARM)
// Archivo nuevo dentro del proyecto "ASSUR Log" (mismo /exec que la calculadora hidráulica).
// Versión 2026-12-13 (Marina).
//
// Qué hace:
//  1. tipo "calculo": cada vez que alguien calcula, guarda una fila ANÓNIMA (sin datos personales)
//     en CRM ASSUR › "Calculadora Isocindu": CP, ciudad, estado, m², panel, flete, total y semáforo.
//     Sirve para saber qué estados cotizan aunque no dejen sus datos.
//  2. tipo "guardar": el prospecto deja nombre, WhatsApp y correo. El servidor recalcula la
//     costeabilidad (no confía en el navegador):
//       VERDE    → alta en Leads (Prioridad Alta) + Actividades + aviso a Sergio.
//       AMARILLO → alta en Leads (Prioridad Media) + Actividades + aviso a Sergio.
//       ROJO     → NO entra al embudo; queda en "Calculadora Isocindu" con sus datos y motivo.
//     Si el correo o el WhatsApp ya existen en Leads, actualiza la ficha (no duplica).
//  Solo agrega filas en Leads/Actividades/"Calculadora Isocindu"; nunca borra.
//  Umbrales editables en CRM ASSUR › Config (claves iso_*). No envía nada al prospecto
//  salvo que Config › iso_copia_cliente = "Sí" (requiere aprobación de Sergio).

var ISO_TAB = 'Calculadora Isocindu';
var ISO_ORIGEN = 'Calculadora Isocindu';
var ISO_HEAD = ['Fecha', 'Tipo', 'Sesión', 'CP', 'Ciudad', 'Estado', 'Uso', 'Aplicación', 'm²', 'Paneles',
  'Km', 'Unidades flete', 'Ocupación última unidad %', 'Paneles MXN', 'Flete MXN', 'Herrajes y MO MXN',
  'Total con IVA MXN', 'Tramo', 'Utilidad estimada MXN', 'Flete / material %', 'Semáforo', 'Motivo',
  'Nombre', 'Empresa', 'WhatsApp', 'Correo', 'Plazo de compra', 'Acepta información', 'Lead ID', 'Página'];
var ISO_DEFAULTS = {
  iso_utilidad_min_verde: 10000, iso_flete_max_verde: 0.20,
  iso_utilidad_min_amarillo: 4000, iso_flete_max_amarillo: 0.45,
  iso_copia_cliente: 'No'
};

function manejarIsocindu_(data) {
  var out = { ok: true };
  if (data.website) return isoJson_({ ok: true }); // honeypot: bots
  var crm = SpreadsheetApp.openById(CRM_ID);
  var tab = crm.getSheetByName(ISO_TAB);
  if (!tab) { tab = crm.insertSheet(ISO_TAB); tab.appendRow(ISO_HEAD); tab.setFrozenRows(1); }
  var cfg = isoConfig_(crm);
  var r = data.resultado || {};
  var ev = isoEvaluar_(r, cfg);
  out.semaforo = ev.semaforo; out.flete_pct = ev.fletePct;

  var c = { nombre: '', empresa: '', telefono: '', correo: '', plazo: '', info: '' };
  if (data.tipo === 'guardar') {
    c = isoContacto_(data.contacto || {});
    if (c.error) return isoJson_({ ok: false, error: c.error });
    var cache = CacheService.getScriptCache();
    var k = 'iso_' + (data.session_id || c.correo);
    var n = Number(cache.get(k) || 0);
    if (n >= 5) return isoJson_({ ok: false, error: 'Demasiados envíos. Escríbenos por WhatsApp.' });
    cache.put(k, String(n + 1), 3600);
  }

  var leadId = '';
  var prueba = data.tipo === 'guardar' && esPrueba_({ nombre: c.nombre, correo: c.correo, telefono: c.telefono, session_id: data.session_id });
  if (data.tipo === 'guardar' && ev.semaforo !== 'ROJO' && !prueba) {
    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try { leadId = isoUpsertLead_(crm, data, r, ev, c); } finally { lock.releaseLock(); }
  }

  tab.appendRow([
    Utilities.formatDate(new Date(), 'America/Mexico_City', 'yyyy-MM-dd HH:mm'),
    data.tipo === 'guardar' ? 'Guardado' : 'Cálculo', data.session_id || '',
    "'" + String(r.cp || ''), r.ciudad || '', r.estado || '', r.uso || '', r.aplicacion || '',
    isoNum_(r.m2), (r.paneles || []).join(' + '), isoNum_(r.km), isoNum_(r.unidades), isoNum_(r.ocupacion_pct),
    isoNum_(r.paneles_mxn), isoNum_(r.flete_mxn), isoNum_(r.herrajes_mxn), isoNum_(r.total_iva_mxn),
    r.tramo || '', Math.round(ev.utilidad), Math.round(ev.fletePct * 1000) / 10, ev.semaforo, ev.motivo,
    c.nombre, c.empresa, c.telefono ? "'" + c.telefono : '', c.correo, c.plazo, c.info, leadId, data.pagina || ''
  ]);

  if (data.tipo === 'guardar' && !prueba) {
    try { isoAvisoSergio_(data, r, ev, c, leadId); } catch (e) { registrarFallo_('FALLO EMAIL ISO', e.message); }
    if (String(cfg.iso_copia_cliente).toLowerCase().indexOf('s') === 0 && c.correo) {
      try { isoCopiaCliente_(r, c); } catch (e2) { registrarFallo_('FALLO COPIA ISO', e2.message); }
    }
  }
  if (data.tipo === 'guardar') { out.lead = !!leadId; out.prueba = prueba; }
  return isoJson_(out);
}

// Costeabilidad para ambas partes:
//  - ASSUR: utilidad estimada = valor del material × margen del tramo (20/15/12/10 %).
//    Si un espesor no tiene precio de lista, se valora con el precio de referencia que manda la calculadora.
//  - Cliente: peso del flete sobre el material (si el flete se come el material, no le conviene).
function isoEvaluar_(r, cfg) {
  var valor = Number(r.valor_paneles_ref || r.paneles_mxn || 0);
  var margen = Number(r.margen || 0.2);
  var flete = Number(r.flete_mxn || 0);
  var utilidad = valor * margen;
  var fletePct = valor > 0 ? flete / valor : 9;
  var sem, motivo;
  if (!(Number(r.m2) > 0) || valor <= 0) { sem = 'ROJO'; motivo = 'Sin superficie o sin valor de material'; }
  else if (utilidad >= cfg.iso_utilidad_min_verde && fletePct <= cfg.iso_flete_max_verde) { sem = 'VERDE'; motivo = 'Volumen y flete en rango'; }
  else if (utilidad >= cfg.iso_utilidad_min_amarillo && fletePct <= cfg.iso_flete_max_amarillo) {
    sem = 'AMARILLO';
    motivo = utilidad < cfg.iso_utilidad_min_verde ? 'Volumen bajo: proponer completar tramo' : 'Flete alto: proponer completar unidad o recoger en planta';
  } else {
    sem = 'ROJO';
    motivo = utilidad < cfg.iso_utilidad_min_amarillo ? 'Volumen demasiado bajo' : 'Flete supera ' + Math.round(cfg.iso_flete_max_amarillo * 100) + '% del material';
  }
  if (sem !== 'ROJO' && Number(r.sin_precio || 0) > 0) motivo += '; espesor sin precio de lista (cotizar con Isocindu)';
  return { utilidad: utilidad, fletePct: fletePct, semaforo: sem, motivo: motivo };
}

function isoConfig_(crm) {
  var cfg = {}; for (var k in ISO_DEFAULTS) cfg[k] = ISO_DEFAULTS[k];
  var sh = crm.getSheetByName('Config');
  if (!sh) return cfg;
  sh.getDataRange().getValues().forEach(function (row) {
    var key = String(row[0] || '').trim();
    if (cfg.hasOwnProperty(key) && row[1] !== '' && row[1] !== null) {
      cfg[key] = typeof ISO_DEFAULTS[key] === 'number' ? Number(row[1]) : String(row[1]);
    }
  });
  return cfg;
}

function isoContacto_(x) {
  var s = function (v, n) { return String(v || '').replace(/[<>]/g, '').replace(/^[=+\-@]+/, '').trim().slice(0, n); };
  var c = { nombre: s(x.nombre, 80), empresa: s(x.empresa, 100), correo: s(x.correo, 120).toLowerCase(),
    telefono: String(x.telefono || '').replace(/\D/g, '').slice(-10), plazo: s(x.plazo, 40),
    info: x.acepta_info ? 'Sí' : 'No' };
  if (!x.acepta_aviso) c.error = 'Debes aceptar el Aviso de Privacidad.';
  else if (c.nombre.length < 2) c.error = 'Escribe tu nombre.';
  else if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(c.correo)) c.error = 'Revisa tu correo.';
  else if (c.telefono.length !== 10) c.error = 'Escribe tu WhatsApp a 10 dígitos.';
  return c;
}

function isoUpsertLead_(crm, data, r, ev, c) {
  var leads = crm.getSheetByName('Leads');
  var vals = leads.getDataRange().getValues();
  var hdr = vals[0];
  var col = function (n) { return hdr.indexOf(n); };
  var tz = 'America/Mexico_City';
  var hoy = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var ahora = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd H:mm');
  var prox = isoSiguienteHabil_(tz);
  var resumen = 'Calculadora Isocindu: ' + (r.paneles || []).join(' + ') + ', ' + isoNum_(r.m2) + ' m², ' +
    (r.uso || '') + ' (' + (r.aplicacion || '') + '), ' + (r.ciudad || '') + ', ' + (r.estado || '') + ' (CP ' + (r.cp || '') + '), ' +
    isoNum_(r.km) + ' km desde Silao, ' + isoNum_(r.unidades) + ' unidad(es) de flete. Total estimado web $' +
    Math.round(Number(r.total_iva_mxn || 0)).toLocaleString('es-MX') + ' con IVA. Plazo: ' + (c.plazo || 'no indicó') +
    '. Semáforo ' + ev.semaforo + ' (' + ev.motivo + ').';

  var cEmail = col('Email'), cWa = col('WhatsApp');
  for (var i = 1; i < vals.length; i++) {
    var em = String(vals[i][cEmail] || '').toLowerCase().trim();
    var wa = String(vals[i][cWa] || '').replace(/\D/g, '').slice(-10);
    if ((c.correo && em === c.correo) || (c.telefono && wa === c.telefono)) {
      var id = vals[i][col('ID')];
      var notas = String(vals[i][col('Notas')] || '');
      leads.getRange(i + 1, col('Notas') + 1).setValue((notas ? notas + '\n' : '') + ahora + ' ' + resumen);
      leads.getRange(i + 1, col('Última respuesta cliente') + 1).setValue(hoy);
      leads.getRange(i + 1, col('Actualizado') + 1).setValue(hoy);
      isoActividad_(crm, ahora, id, 'Respuesta del cliente', 'Nueva estimación en calculadora Isocindu. ' + resumen, data.session_id);
      return id;
    }
  }
  var max = 0;
  for (var j = 1; j < vals.length; j++) { var m = String(vals[j][col('ID')]).match(/^L-(\d+)$/); if (m) max = Math.max(max, +m[1]); }
  var nuevo = 'L-' + ('0000' + (max + 1)).slice(-4);
  var v = {
    'ID': nuevo, 'Fecha alta': hoy, 'Nombre': c.nombre, 'Empresa': c.empresa, 'Email': c.correo,
    'WhatsApp': "'+52" + c.telefono, 'Ciudad/Estado': [r.ciudad, r.estado].filter(String).join(', '),
    'Origen': ISO_ORIGEN, 'Producto': 'Paneles Isocindu: ' + (r.paneles || []).join(' + '),
    'Necesidad': resumen, 'Monto estimado MXN': Math.round(Number(r.total_iva_mxn || 0)),
    'Etapa': 'Cotización solicitada', 'Prioridad': ev.semaforo === 'VERDE' ? 'Alta' : 'Media',
    'Próxima acción': 'Sergio: validar costos y flete con Isocindu y enviar cotización formal', 'Fecha próxima acción': prox,
    'Seguimiento auto': 'No', 'Seguimientos enviados': 0, 'Última respuesta cliente': hoy,
    'Notas': 'Alta automática desde la calculadora Isocindu (sesión ' + (data.session_id || '') + '). Acepta información de ASSUR: ' + c.info + '.',
    'Actualizado': hoy
  };
  leads.appendRow(hdr.map(function (h) { return v.hasOwnProperty(h) ? v[h] : ''; }));
  isoActividad_(crm, ahora, nuevo, 'Alta en CRM', 'Lead desde calculadora Isocindu. ' + resumen, data.session_id);
  return nuevo;
}

function isoActividad_(crm, cuando, id, tipo, resumen, ref) {
  var act = crm.getSheetByName('Actividades');
  if (act) act.appendRow([cuando, id, tipo, 'Web', String(resumen).slice(0, 900), 'Calculadora Isocindu', ref || '']);
}

function isoSiguienteHabil_(tz) {
  var d = new Date(Date.now() + 864e5);
  while ([0, 6].indexOf(Number(Utilities.formatDate(d, tz, 'u')) % 7) >= 0) d = new Date(d.getTime() + 864e5);
  return Utilities.formatDate(d, tz, 'yyyy-MM-dd');
}

function isoAvisoSergio_(data, r, ev, c, leadId) {
  var asunto = 'ASSUR Isocindu — ' + ev.semaforo + ': ' + c.nombre + ' · ' + isoNum_(r.m2) + ' m² · ' + (r.estado || r.ciudad || '') +
    (leadId ? ' (' + leadId + ')' : ' (no entra al embudo)');
  var cuerpo = 'Nueva estimación guardada en https://www.assur.mx/paneles-isocindu\n\n' +
    'CONTACTO\nNombre: ' + c.nombre + '\nEmpresa: ' + (c.empresa || '-') + '\nWhatsApp: +52 ' + c.telefono +
    '  https://wa.me/52' + c.telefono + '\nCorreo: ' + c.correo + '\nPlazo de compra: ' + (c.plazo || '-') +
    '\nAcepta información: ' + c.info + '\n\nPROYECTO\n' + (r.paneles || []).join(' + ') + '\n' + isoNum_(r.m2) + ' m² · ' +
    (r.uso || '') + ' · ' + (r.aplicacion || '') + '\n' + (r.ciudad || '') + ', ' + (r.estado || '') + ' (CP ' + (r.cp || '') + ') · ' +
    isoNum_(r.km) + ' km desde Silao\n\nESTIMACIÓN WEB (precios de lista)\nPaneles: $' + isoMx_(r.paneles_mxn) +
    (Number(r.sin_precio || 0) > 0 ? ' (hay espesor sin precio de lista)' : '') + '\nFlete: $' + isoMx_(r.flete_mxn) + ' (' +
    isoNum_(r.unidades) + ' unidad(es), ' + isoNum_(r.ocupacion_pct) + '% última)\nHerrajes y MO: $' + isoMx_(r.herrajes_mxn) +
    '\nTotal con IVA: $' + isoMx_(r.total_iva_mxn) + '\nTramo: ' + (r.tramo || '') + '\n\nCOSTEABILIDAD\nSemáforo: ' + ev.semaforo +
    '\nUtilidad estimada: $' + isoMx_(ev.utilidad) + '\nFlete / material: ' + Math.round(ev.fletePct * 100) + '%\nMotivo: ' + ev.motivo +
    '\n\n' + (leadId ? 'Lead ' + leadId + ' en CRM ASSUR › Leads (Etapa: Cotización solicitada).' :
      'No se dio de alta en Leads (ROJO). Queda en CRM ASSUR › ' + ISO_TAB + '.') +
    '\nhttps://docs.google.com/spreadsheets/d/' + CRM_ID + '/edit\n';
  MailApp.sendEmail({ to: NOTIFY_EMAIL, subject: asunto, body: cuerpo, replyTo: c.correo || '' });
}

// Copia al prospecto (DESACTIVADA por defecto: Config › iso_copia_cliente = "No").
function isoCopiaCliente_(r, c) {
  var cuerpo = 'Hola ' + c.nombre + ',\n\nGracias por usar la calculadora de paneles Isocindu de ASSUR. Guardamos tu estimación:\n\n' +
    '• ' + (r.paneles || []).join(' + ') + '\n• ' + isoNum_(r.m2) + ' m² para ' + (r.ciudad || '') + ', ' + (r.estado || '') + '\n' +
    '• Total estimado: $' + isoMx_(r.total_iva_mxn) + ' MXN con IVA (precios de lista; no es cotización formal)\n\n' +
    'Un asesor valida espesores, existencias y flete con el fabricante y te envía la cotización formal.\n\n' +
    'Fichas técnicas y catálogo: https://www.assur.mx/paneles-isocindu\nWhatsApp: https://wa.me/5215545715720\n\n' +
    'Saludos cordiales,\n\nSergio Zola\nASSUR · Agua y Saneamiento del Sur\nDrenaje pluvial, canales TECHNODRAIN y paneles Isocindu\n' +
    'Oficina: +52 55 7607 9021\nCelular y WhatsApp: +52 55 4571 5720 · https://wa.me/5215545715720\nszola@assur.mx · https://www.assur.mx\nXalapa, Veracruz, México\n\n' +
    'Aviso de privacidad: https://www.assur.mx/aviso-de-privacidad';
  MailApp.sendEmail({ to: c.correo, subject: 'Tu estimación de paneles Isocindu — ASSUR', body: cuerpo, replyTo: 'szola@assur.mx', name: 'ASSUR · Sergio Zola' });
}

function isoNum_(v) { var n = Number(v); return isFinite(n) ? Math.round(n * 100) / 100 : ''; }
function isoMx_(v) { return Math.round(Number(v || 0)).toLocaleString('es-MX'); }
function isoJson_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// Prueba desde el editor: no crea lead (nombre "TEST").
function probarIsocindu() {
  var r = { cp: '91000', ciudad: 'Xalapa', estado: 'Veracruz', uso: 'nave_industrial', aplicacion: 'cubierta', m2: 300,
    paneles: ['Isocop 4 2" (50.8 mm)'], km: 700, unidades: 1, ocupacion_pct: 40, paneles_mxn: 213333, valor_paneles_ref: 213333,
    margen: 0.15, flete_mxn: 25200, herrajes_mxn: 90000, total_iva_mxn: 382000, tramo: '300 a 699 m²', sin_precio: 0 };
  Logger.log(isoEvaluar_(r, isoConfig_(SpreadsheetApp.openById(CRM_ID))));
}
