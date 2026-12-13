// ASSUR — Calculadora Hidráulica → CRM ASSUR (ARM). Versión 2026-12-13 (Marina).
// 1. sheet "hidraulica", tipo "calculo": fila ANÓNIMA por módulo usado (estado, módulo) en
//    CRM ASSUR › "Calculadora Hidráulica". Sirve para saber qué estados diseñan.
// 2. Reporte PDF (sheet "reportes"): califica al diseñador y decide si entra al embudo.
//      VERDE    → comprador con obra próxima o licitación: Leads, Prioridad Alta.
//      AMARILLO → proyectista (especifica la compra) o comprador en anteproyecto: Leads, Prioridad Media.
//      GRIS     → estudiante, particular o "solo aprendiendo": NO entra a Leads; queda en la pestaña
//                 como comunidad de marca (si aceptó información, se le puede invitar a curso y novedades).
//    Si el correo o WhatsApp ya existe en Leads, actualiza la ficha (no duplica).
// Solo agrega filas; nunca borra.

var HID_TAB = 'Calculadora Hidráulica';
var HID_HEAD = ['Fecha', 'Tipo', 'Sesión', 'Módulo(s)', 'Estado', 'Nombre', 'Empresa', 'WhatsApp', 'Correo', 'Perfil',
  'Etapa', 'Acepta información', 'Semáforo', 'Motivo', 'Producto sugerido', 'Resumen técnico', 'Lead ID'];
var HID_COMPRADOR = /constructora|contratista|desarrollador|inmobiliaria|gobierno|municipio|organismo|industria|planta/i;
var HID_PROYECTISTA = /despacho|proyectista/i;
var HID_URGENTE = /pr[oó]ximos 3 meses|licitaci/i;

function hidTab_(crm) {
  var t = crm.getSheetByName(HID_TAB);
  if (!t) { t = crm.insertSheet(HID_TAB); t.appendRow(HID_HEAD); t.setFrozenRows(1); }
  return t;
}

function manejarHidraulica_(data) {
  var crm = SpreadsheetApp.openById(CRM_ID);
  var s = function (v, n) { return String(v || '').replace(/[<>]/g, '').replace(/^[=+\-@]+/, '').slice(0, n); };
  hidTab_(crm).appendRow([Utilities.formatDate(new Date(), 'America/Mexico_City', 'yyyy-MM-dd HH:mm'), 'Cálculo',
    s(data.session_id, 40), s(data.modulo, 40), s(data.estado, 40), '', '', '', '', '', '', '', '', '', '', '', '']);
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}

function hidCalificar_(d) {
  var p = String(d.perfil || ''), e = String(d.etapa || '');
  if (/aprendiendo/i.test(e) || /estudiante|acad[eé]mico|particular/i.test(p)) return { sem: 'GRIS', motivo: 'Comunidad: ' + (p || 'sin perfil') + ' / ' + (e || 'sin etapa') };
  if (HID_COMPRADOR.test(p) && HID_URGENTE.test(e)) return { sem: 'VERDE', motivo: 'Comprador con ' + e.toLowerCase() };
  if (HID_COMPRADOR.test(p) || HID_PROYECTISTA.test(p)) return { sem: 'AMARILLO', motivo: (HID_PROYECTISTA.test(p) ? 'Proyectista que especifica' : 'Comprador') + ' · ' + (e || 'sin etapa') };
  if (!p) return { sem: 'AMARILLO', motivo: 'Sin perfil (formulario anterior)' };
  return { sem: 'GRIS', motivo: 'Perfil ' + p };
}

function hidProducto_(d) {
  var x = [];
  if (d.canal_modelo) x.push('Canal ' + d.canal_modelo + ' (TECHNODRAIN)');
  else if (d.caudal_Q_ls) x.push('Canales y rejillas pluviales');
  if (d.manning_DN_mm || d.perfil_DN_mm) x.push('Tubería DN' + (d.manning_DN_mm || d.perfil_DN_mm) + ' mm');
  if (d.pozos_nPV) x.push(d.pozos_nPV + ' pozos de visita');
  if (d.agua_Di_mm) x.push('Tubería a presión DN' + d.agua_Di_mm + ' PN' + (d.agua_PN || ''));
  if (d.san_DN_mm) x.push('Tubería sanitaria DN' + d.san_DN_mm);
  if (d.inst_DN_mm || d.m10_DN_mm) x.push('Tubo de concreto DN' + (d.m10_DN_mm || d.inst_DN_mm) + (d.m10_DN_mm ? ' (hincado)' : ''));
  return x.length ? x.join(' + ') : 'Por definir (cálculo hidráulico)';
}

function hidResumen_(d) {
  return 'Módulos: ' + (d.modulos_usados || '(ninguno)') +
    (d.caudal_Q_ls ? '. Q=' + d.caudal_Q_ls + ' l/s (' + (d.caudal_estado || '') + ', Tr=' + (d.caudal_Tr_anios || '') + ' años)' : '') +
    (d.canal_modelo ? '. Canal ' + d.canal_modelo + (d.canal_S_pct ? ' S=' + d.canal_S_pct + '%' : '') : '') +
    (d.manning_DN_mm ? '. Tubería DN' + d.manning_DN_mm + ' mm' : '') +
    (d.pozos_nPV ? '. ' + d.pozos_nPV + ' pozos, L=' + (d.pozos_Ltot_m || '') + ' m' : '') +
    (d.inst_DN_mm ? '. Instalación DN' + d.inst_DN_mm + ' prof ' + (d.inst_prof_m || '') + ' m' : '') +
    (d.m10_DN_mm ? '. Jacking DN' + d.m10_DN_mm : '') + '.';
}

// Reemplaza a agregarLeadCRM_ para los reportes PDF. Devuelve el Lead ID o ''.
function leadHidraulica_(data) {
  if (data.website) return '';
  var prueba = esPrueba_(data);
  var crm = SpreadsheetApp.openById(CRM_ID);
  var tz = 'America/Mexico_City';
  var cal = hidCalificar_(data);
  var prod = hidProducto_(data);
  var res = hidResumen_(data);
  var tel = String(data.telefono || '').replace(/\D/g, '').slice(-10);
  var correo = String(data.correo || '').toLowerCase().trim();
  var estado = data.estado_obra || data.caudal_estado || '';
  var id = '';
  if (!prueba && cal.sem !== 'GRIS') {
    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try { id = hidUpsert_(crm, data, cal, prod, res, tel, correo, estado, tz); } finally { lock.releaseLock(); }
  }
  hidTab_(crm).appendRow([Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm'), prueba ? 'Reporte PDF (prueba)' : 'Reporte PDF',
    data.session_id || '', data.modulos_usados || '', estado, data.nombre || '', data.empresa || '', tel ? "'" + tel : '', correo,
    data.perfil || '', data.etapa || '', data.acepta_info ? 'Sí' : 'No', cal.sem, cal.motivo, prod, res.slice(0, 500), id]);
  data._semaforo = cal.sem; data._motivo = cal.motivo; data._producto = prod;
  return id;
}

function hidUpsert_(crm, data, cal, prod, res, tel, correo, estado, tz) {
  var leads = crm.getSheetByName('Leads');
  var vals = leads.getDataRange().getValues();
  var hdr = vals[0];
  var col = function (n) { return hdr.indexOf(n); };
  var hoy = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var ahora = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd H:mm');
  var nota = 'Reporte PDF calculadora hidráulica (' + cal.sem + ': ' + cal.motivo + '). ' + prod + '. ' + res;
  for (var i = 1; i < vals.length; i++) {
    var em = String(vals[i][col('Email')] || '').toLowerCase().trim();
    var wa = String(vals[i][col('WhatsApp')] || '').replace(/\D/g, '').slice(-10);
    if ((correo && em === correo) || (tel && wa === tel)) {
      var lid = vals[i][col('ID')];
      var n = String(vals[i][col('Notas')] || '');
      leads.getRange(i + 1, col('Notas') + 1).setValue((n ? n + '\n' : '') + ahora + ' ' + nota.slice(0, 600));
      leads.getRange(i + 1, col('Última respuesta cliente') + 1).setValue(hoy);
      leads.getRange(i + 1, col('Actualizado') + 1).setValue(hoy);
      var act0 = crm.getSheetByName('Actividades');
      if (act0) act0.appendRow([ahora, lid, 'Respuesta del cliente', 'Web', ('Nuevo reporte PDF en la calculadora hidráulica. ' + nota).slice(0, 900), 'Calculadora', data.session_id || '']);
      return lid;
    }
  }
  var max = 0;
  for (var j = 1; j < vals.length; j++) { var m = String(vals[j][col('ID')]).match(/^L-(\d+)$/); if (m) max = Math.max(max, +m[1]); }
  var id = 'L-' + ('0000' + (max + 1)).slice(-4);
  var d = new Date(Date.now() + 864e5);
  while ([6, 7].indexOf(Number(Utilities.formatDate(d, tz, 'u'))) >= 0) d = new Date(d.getTime() + 864e5);
  var v = {
    'ID': id, 'Fecha alta': hoy, 'Nombre': data.nombre || '', 'Empresa': data.empresa || '', 'Email': correo,
    'WhatsApp': tel ? "'+52" + tel : '', 'Ciudad/Estado': estado, 'Origen': CRM_ORIGEN, 'Producto': prod,
    'Necesidad': (data.perfil ? data.perfil + ' · ' + (data.etapa || '') + '. ' : '') + res,
    'Etapa': 'Nuevo', 'Prioridad': cal.sem === 'VERDE' ? 'Alta' : 'Media',
    'Próxima acción': 'Sergio: contactar por WhatsApp, ofrecer revisión del cálculo y cotización', 'Fecha próxima acción': Utilities.formatDate(d, tz, 'yyyy-MM-dd'),
    'Seguimiento auto': 'No', 'Seguimientos enviados': 0, 'Última respuesta cliente': hoy,
    'Notas': 'Alta automática desde reporte PDF de la calculadora (sesión ' + (data.session_id || '') + '). ' + cal.sem + ': ' + cal.motivo +
      '. Acepta información: ' + (data.acepta_info ? 'Sí' : 'No') + '.',
    'Actualizado': hoy
  };
  leads.appendRow(hdr.map(function (h) { return v.hasOwnProperty(h) ? v[h] : ''; }));
  var act = crm.getSheetByName('Actividades');
  if (act) act.appendRow([ahora, id, 'Alta en CRM', 'Web', ('Lead desde reporte PDF de la Calculadora Hidráulica. ' + nota).slice(0, 900), 'Calculadora', data.session_id || '']);
  return id;
}
