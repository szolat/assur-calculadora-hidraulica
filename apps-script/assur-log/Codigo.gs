// ASSUR — Log de la Calculadora Hidráulica (Web App de Apps Script)
// Proyecto en Drive: "Proyecto sin título" (id 1hvkRoI4-pfopNEpJ4Wsq6nieSnaF7e0zM8PkX2MKKcgPVPS1cGYwHYww)
// URL /exec usada por calculadora.assur.mx: AKfycbzy7I-zlqZs2nkNGvormIacpM7O0V8ni255ylOyk84LGGQsQ4PqokReMsHBJ18U9BD-
// Revisión 2026-12-02:
//  - El token de WhatsApp ya no va en el código: Propiedades del script > WA_TOKEN.
//  - Scopes explícitos en appsscript.json + función autorizar() para corregir "FALLO EMAIL".
//  - Aviso a szola@assur.mx y zolasergiot@gmail.com.
//  - Cada reporte PDF real se agrega a CRM ASSUR › Leads (Origen "Calculadora Hidráulica")
//    y a Actividades ("Alta en CRM"). Solo agrega filas; nunca borra ni edita existentes.
var SHEET_ID        = "10iF60hv6dgfsZKGxIRPvl1iQ1NOZEjPpuPuNzBpkZxE";
var TAB_EVENTOS     = "eventos";
var TAB_REPORTES    = "reportes";
var NOTIFY_EMAIL    = "szola@assur.mx,zolasergiot@gmail.com";
var CRM_ID          = "1uslDHH4UvATJ10089sK6mubSYvQnQnmhngMmmaMT7vw";
var CRM_ORIGEN      = "Calculadora Hidráulica";
var WA_PHONE_ID     = "256026066207129";
var WA_TOKEN        = PropertiesService.getScriptProperties().getProperty("WA_TOKEN") || "";
var WA_RECIPIENT    = PropertiesService.getScriptProperties().getProperty("WA_RECIPIENT") || "522281398833"; // no puede ser el mismo número de ASSUR
var WA_TEMPLATE     = "aviso_reporte_calculadora"; // plantilla UTILITY es_MX aprobada por Meta

function doPost(e) {
  try {
    var data    = JSON.parse(e.postData.contents);
    if (data.sheet === 'isocindu') return manejarIsocindu_(data); // Calculadora Isocindu → CRM (2026-12-13)
    if (data.sheet === 'hidraulica') return manejarHidraulica_(data); // uso anónimo por estado (2026-12-13)
    var ss      = SpreadsheetApp.openById(SHEET_ID);
    var tabName = (data.sheet === TAB_REPORTES) ? TAB_REPORTES : TAB_EVENTOS;
    var sheet   = ss.getSheetByName(tabName) || ss.getSheetByName(TAB_EVENTOS);
    var row;

    if (tabName === TAB_REPORTES) {
      row = [
        data.ts               || new Date().toISOString(),
        data.nombre           || "",
        data.telefono ? "'" + String(data.telefono) : "",
        data.correo           || "",
        data.session_id       || "",
        data.modulos_usados   || "",
        data.caudal_Q_ls      || "",
        data.caudal_estado    || "",
        data.caudal_Tr_anios  || "",
        data.canal_modelo     || "",
        data.canal_Q_dis_ls   || "",
        data.canal_S_pct      || "",
        data.manning_DN_mm    || "",
        data.manning_Di_mm    || "",
        data.manning_Smin_pct || "",
        data.manning_vel_ms   || "",
        data.pozos_nPV        || "",
        data.pozos_Ltot_m     || "",
        data.pozos_profMax_m  || "",
        data.pozos_DN_mm      || "",
        data.agua_Di_mm       || "",
        data.agua_PN          || "",
        data.agua_Q_ls        || "",
        data.agua_vel_ms      || "",
        data.perfil_DN_mm     || "",
        data.perfil_S_dis_pct || "",
        data.perfil_profExcav || "",
        data.inst_DN_mm       || "",
        data.inst_prof_m      || "",
        data.inst_clase       || "",
        data.inst_defl_pct    || "",
        data.m10_DN_mm        || "",
        data.m10_H_m          || "",
        data.m10_Wt_kNm       || "",
        data.m10_Dload        || "",
        data.m10_Pmax_kN      || "",
        data.san_DN_mm        || "",
        data.san_Qmed_ls      || "",
        data.san_vel_ms       || "",
        data.san_Smin_pct     || ""
      ];

      sheet.appendRow(row);
      var leadId = "";
      try { leadId = leadHidraulica_(data); } catch (crmErr) { registrarFallo_("FALLO CRM", crmErr.message); }
      data._leadId = leadId;
      enviarEmail_(data);
      enviarWhatsApp_(data);

    } else {
      row = [
        data.ts         || new Date().toISOString(),
        data.dn         || "",
        data.carga_tipo || "",
        data.q_traf     || "",
        data.qCalc      || "",
        data.bf         || "",
        data.tipo       || "",
        data.hr         || "",
        data.session_id || ""
      ];
      sheet.appendRow(row);
    }

    return ContentService
      .createTextOutput(JSON.stringify({ ok: true, tab: tabName }))
      .setMimeType(ContentService.MimeType.JSON);

  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: err.message }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

// ── Email con triple fallback ─────────────────────────────────────────────────
function enviarEmail_(data) {
  var nombre   = data.nombre   || "(sin nombre)";
  var telefono = data.telefono || "(sin teléfono)";
  var correo   = data.correo   || "(sin correo)";
  var modulos  = data.modulos_usados || "(ninguno)";
  var ts;
  try { ts = new Date(data.ts).toLocaleString("es-MX", { timeZone: "America/Mexico_City" }); }
  catch(e) { ts = new Date().toLocaleString("es-MX", { timeZone: "America/Mexico_City" }); }

  var asunto = "ASSUR — Nuevo reporte" + (data._semaforo ? " " + data._semaforo : "") + ": " + nombre + (data._leadId ? " (" + data._leadId + ")" : (data._semaforo === "GRIS" ? " (comunidad, no entra al embudo)" : ""));
  var cuerpo =
    "Nuevo reporte PDF generado en la Calculadora Hidráulica ASSUR.\n\n" +
    "CONTACTO\n" +
    "Nombre:   " + nombre   + "\n" +
    "Teléfono: " + telefono + "\n" +
    "Correo:   " + correo   + "\n" +
    "Empresa:  " + (data.empresa || "-") + "\n" +
    "Estado:   " + (data.estado_obra || data.caudal_estado || "-") + "\n" +
    "Perfil:   " + (data.perfil || "-") + " · " + (data.etapa || "-") + "\n" +
    "Calificación: " + (data._semaforo || "-") + " (" + (data._motivo || "") + ")\n" +
    "Producto sugerido: " + (data._producto || "-") + "\n" +
    "Acepta información: " + (data.acepta_info ? "Sí" : "No") + "\n" +
    "Fecha:    " + ts       + "\n\n" +
    "MÓDULOS USADOS\n" + modulos + "\n\n" +
    "DATOS TÉCNICOS\n" +
    (data.caudal_Q_ls   ? "Caudal Q:     " + data.caudal_Q_ls   + " l/s (" + (data.caudal_estado||"") + ", Tr=" + (data.caudal_Tr_anios||"") + " años)\n" : "") +
    (data.manning_DN_mm ? "Manning DN:   " + data.manning_DN_mm  + " mm  vel=" + (data.manning_vel_ms||"") + " m/s\n" : "") +
    (data.pozos_nPV     ? "Pozos:        " + data.pozos_nPV      + " PV  L=" + (data.pozos_Ltot_m||"") + " m\n" : "") +
    (data.agua_Di_mm    ? "Agua presión: DN" + data.agua_Di_mm   + " PN" + (data.agua_PN||"") + " Q=" + (data.agua_Q_ls||"") + " l/s\n" : "") +
    (data.perfil_DN_mm  ? "Perfil:       DN" + data.perfil_DN_mm + " S=" + (data.perfil_S_dis_pct||"") + "%\n" : "") +
    (data.inst_DN_mm    ? "Instalación:  DN" + data.inst_DN_mm   + " prof=" + (data.inst_prof_m||"") + " m\n" : "") +
    (data.m10_DN_mm     ? "Jacking:      DN" + data.m10_DN_mm    + " Pmax=" + (data.m10_Pmax_kN||"") + " kN\n" : "") +
    (data.san_DN_mm     ? "Sanitario:    DN" + data.san_DN_mm    + " Qmed=" + (data.san_Qmed_ls||"") + " l/s\n" : "") +
    "\nVer Sheet:\nhttps://docs.google.com/spreadsheets/d/" + SHEET_ID + "/edit#gid=1165257334\n";

  var enviado = false, errores = [];
  try { MailApp.sendEmail({ to: NOTIFY_EMAIL, subject: asunto, body: cuerpo, replyTo: data.correo || "" }); enviado = true; Logger.log("Email OK via MailApp"); }
  catch(e) { errores.push("MailApp: " + e.message); }
  if (!enviado) {
    try { GmailApp.sendEmail(NOTIFY_EMAIL, asunto, cuerpo); enviado = true; Logger.log("Email OK via GmailApp"); }
    catch(e) { errores.push("GmailApp: " + e.message); }
  }
  // Ahora se guarda el motivo real del fallo (antes solo decía "FALLO EMAIL").
  registrarFallo_(enviado ? "EMAIL OK" : "FALLO EMAIL", asunto + (errores.length ? " | " + errores.join(" | ") : ""));
}

// ── WhatsApp via Meta Cloud API ───────────────────────────────────────────────
function enviarWhatsApp_(data) {
  if (!WA_TOKEN) { registrarFallo_("FALLO WA", "Falta la propiedad del script WA_TOKEN"); return; }
  try {
    var nombre   = data.nombre        || "(sin nombre)";
    var telefono = data.telefono      || "(sin tel)";
    var correo   = data.correo        || "(sin correo)";
    var modulos  = data.modulos_usados|| "(ninguno)";

    var corta = function (v) { return String(v).replace(/[\n\t]+/g, " ").replace(/ {4,}/g, " ").slice(0, 200); };
    var url     = "https://graph.facebook.com/v19.0/" + WA_PHONE_ID + "/messages";
    // Fuera de la ventana de 24 h Meta solo entrega plantillas aprobadas.
    var payload = JSON.stringify({
      messaging_product: "whatsapp",
      to:   WA_RECIPIENT,
      type: "template",
      template: {
        name: WA_TEMPLATE,
        language: { code: "es_MX" },
        components: [{
          type: "body",
          parameters: [
            { type: "text", text: corta(nombre) },
            { type: "text", text: corta(telefono) },
            { type: "text", text: corta(correo) },
            { type: "text", text: corta(modulos) }
          ]
        }]
      }
    });

    var options = {
      method:  "post",
      contentType: "application/json",
      headers: { "Authorization": "Bearer " + WA_TOKEN },
      payload: payload,
      muteHttpExceptions: true
    };

    var response = UrlFetchApp.fetch(url, options);
    var code     = response.getResponseCode();
    var body     = response.getContentText();
    Logger.log("WhatsApp response " + code + ": " + body);

    if (code !== 200) {
      // Token expirado o error — registrar en Sheet
      var ss  = SpreadsheetApp.openById(SHEET_ID);
      var log = ss.getSheetByName("email_log") || ss.insertSheet("email_log");
      log.appendRow([new Date().toISOString(), "FALLO WA code=" + code, mensaje.substring(0,300), body]);
    }

  } catch (waErr) {
    Logger.log("WhatsApp error: " + waErr.message);
  }
}

function doGet(e) {
  return ContentService
    .createTextOutput(JSON.stringify({
      status:         "ASSUR Log activo",
      tabs:           [TAB_EVENTOS, TAB_REPORTES],
      cols_reportes:  40,
      notify_email:   NOTIFY_EMAIL,
      notify_wa:      "+" + WA_RECIPIENT,
      email_fallback: ["MailApp", "GmailApp", "email_log tab"],
      wa_fallback:    "email_log tab"
    }))
    .setMimeType(ContentService.MimeType.JSON);
}

// ── CRM: alta del lead (solo agrega filas) ────────────────────────────────────
function esPrueba_(data) {
  var t = [data.nombre, data.correo, data.telefono].join(" ").toLowerCase();
  return /\btest\b|prueba|\bqa\b|example\.com|sess_test/.test(t + " " + (data.session_id || ""));
}

function agregarLeadCRM_(data) {
  if (esPrueba_(data)) return "";
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var crm   = SpreadsheetApp.openById(CRM_ID);
    var leads = crm.getSheetByName("Leads");
    var hdr   = leads.getRange(1, 1, 1, leads.getLastColumn()).getValues()[0];
    var col   = function (n) { return hdr.indexOf(n); };
    // Siguiente ID L-#### a partir del máximo existente.
    var ids = leads.getLastRow() > 1 ? leads.getRange(2, col("ID") + 1, leads.getLastRow() - 1, 1).getValues() : [];
    var max = 0;
    ids.forEach(function (r) { var m = String(r[0]).match(/^L-(\d+)$/); if (m) max = Math.max(max, +m[1]); });
    var id   = "L-" + ("0000" + (max + 1)).slice(-4);
    var tz   = "America/Mexico_City";
    var hoy  = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
    var man  = Utilities.formatDate(new Date(Date.now() + 864e5), tz, "yyyy-MM-dd");
    var necesidad = "Generó reporte PDF en calculadora.assur.mx. Módulos: " + (data.modulos_usados || "(ninguno)") +
      (data.caudal_Q_ls   ? ". Q=" + data.caudal_Q_ls + " l/s (" + (data.caudal_estado || "") + ", Tr=" + (data.caudal_Tr_anios || "") + " años)" : "") +
      (data.canal_modelo  ? ". Canal " + data.canal_modelo : "") +
      (data.manning_DN_mm ? ". Tubería DN" + data.manning_DN_mm + " mm" : "") +
      (data.pozos_nPV     ? ". " + data.pozos_nPV + " pozos, L=" + (data.pozos_Ltot_m || "") + " m" : "") +
      (data.inst_DN_mm    ? ". Instalación DN" + data.inst_DN_mm + " prof " + (data.inst_prof_m || "") + " m" : "") +
      (data.m10_DN_mm     ? ". Jacking DN" + data.m10_DN_mm : "") + ".";
    var valores = {
      "ID": id, "Fecha alta": hoy, "Nombre": data.nombre || "", "Email": data.correo || "",
      "WhatsApp": data.telefono ? "'" + String(data.telefono).replace(/^=/, "") : "",
      "Origen": CRM_ORIGEN, "Producto": "Por definir (cálculo hidráulico)", "Necesidad": necesidad,
      "Etapa": "Nuevo", "Prioridad": "Alta",
      "Próxima acción": "Sergio: contactar por WhatsApp y ofrecer revisión del cálculo + cotización",
      "Fecha próxima acción": man, "Seguimiento auto": "No", "Seguimientos enviados": 0,
      "Notas": "Alta automática desde reporte PDF de la calculadora (session_id " + (data.session_id || "") + ").",
      "Actualizado": hoy
    };
    var fila = hdr.map(function (h) { return valores.hasOwnProperty(h) ? valores[h] : ""; });
    leads.appendRow(fila);
    var act = crm.getSheetByName("Actividades");
    if (act) act.appendRow([Utilities.formatDate(new Date(), tz, "yyyy-MM-dd H:mm"), id, "Alta en CRM", "Sistema",
      "Lead cargado desde reporte PDF de la Calculadora Hidráulica.", "Calculadora", data.session_id || ""]);
    return id;
  } finally {
    lock.releaseLock();
  }
}

function registrarFallo_(estado, detalle) {
  try {
    var ss  = SpreadsheetApp.openById(SHEET_ID);
    var log = ss.getSheetByName("email_log") || ss.insertSheet("email_log");
    log.appendRow([new Date().toISOString(), estado, String(detalle || "").substring(0, 500)]);
  } catch (e) { Logger.log("Log de error falló: " + e.message); }
}

// Ejecutar UNA vez desde el editor (Ejecutar > autorizar) para conceder los permisos
// de correo, hojas y UrlFetch. Envía un correo de prueba a NOTIFY_EMAIL.
function autorizar() {
  SpreadsheetApp.openById(SHEET_ID).getName();
  SpreadsheetApp.openById(CRM_ID).getName();
  MailApp.sendEmail(NOTIFY_EMAIL, "ASSUR — prueba de aviso de la calculadora", "Si recibes este correo, los avisos de reportes PDF ya funcionan. Cuota restante hoy: " + MailApp.getRemainingDailyQuota());
  Logger.log("Autorización OK. Cuota: " + MailApp.getRemainingDailyQuota());
}
