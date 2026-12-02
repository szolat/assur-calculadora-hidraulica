// Medición GA4 y registro M9 (2026-12-02): sin red, con jsdom.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM, VirtualConsole} = require('jsdom');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function app() {
  const errors = [], posts = [], vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(e.message));
  const dom = new JSDOM(html, {
    url: 'https://calculadora.assur.mx/', runScripts: 'dangerously', virtualConsole: vc,
    beforeParse(w) {
      w.HTMLCanvasElement.prototype.getContext = () => ({});
      w.Chart = class {destroy() {} update() {}};
      w.alert = m => errors.push('alert: ' + m);
      w.fetch = (url, opts) => { posts.push(JSON.parse(opts.body)); return Promise.resolve({}); };
    }
  });
  return {w: dom.window, errors, posts, close: () => dom.window.close()};
}
const wait = ms => new Promise(r => setTimeout(r, ms));
const eventos = w => w.dataLayer.filter(x => x[0] === 'event').map(x => ({name: x[1], params: x[2]}));

test('GA4 G-4WYW3NN9VY configurado con cross-domain assur.mx', () => {
  assert.match(html, /googletagmanager\.com\/gtag\/js\?id=G-4WYW3NN9VY/);
  const a = app();
  const cfg = a.w.dataLayer.find(x => x[0] === 'config');
  assert.equal(cfg[1], 'G-4WYW3NN9VY');
  assert.equal(JSON.stringify(cfg[2].linker.domains), JSON.stringify(['assur.mx', 'www.assur.mx', 'calculadora.assur.mx']));
  a.close();
});

test('El cálculo automático al cargar NO se registra en el log M9', async () => {
  const a = app();
  await wait(1700);
  assert.equal(a.posts.filter(p => p.sheet !== 'reportes').length, 0);
  a.close();
});

test('Tras una edición del usuario en M9 se registra un solo evento (debounce y sin duplicados)', async () => {
  const a = app();
  a.w.__assurM9UserEdit = true;            // equivale a un input real (isTrusted) en #sec-disenio-concreto
  a.w.calcM9(); a.w.calcM9(); a.w.calcM9();
  await wait(1700);
  a.w.calcM9();                            // mismo diseño: no se repite
  await wait(1700);
  const logs = a.posts.filter(p => p.sheet !== 'reportes');
  assert.equal(logs.length, 1);
  assert.equal(logs[0].dn, 610);
  a.close();
});

test('Eventos sintéticos no disparan calc_hidraulica_calculo ni marcan uso de M9', async () => {
  const a = app();
  const el = a.w.document.getElementById('m9-hr');
  el.dispatchEvent(new a.w.Event('input', {bubbles: true}));
  await wait(1400);
  assert.equal(eventos(a.w).filter(e => e.name === 'calc_hidraulica_calculo').length, 0);
  assert.equal(a.w.__assurM9UserEdit, undefined);
  a.close();
});

test('assurTrack envía eventos a dataLayer y el PDF dispara calc_hidraulica_pdf + generate_lead sin datos personales', () => {
  const src = html.slice(html.indexOf('function generarPDF()'), html.indexOf('function pdfTexto('));
  assert.match(src, /assurTrack\('calc_hidraulica_pdf'/);
  assert.match(src, /assurTrack\('generate_lead'/);
  const a = app();
  a.w.assurTrack('calc_hidraulica_pdf', {modulos: 'caudal'});
  const ev = eventos(a.w).pop();
  assert.equal(ev.name, 'calc_hidraulica_pdf');
  assert.equal(JSON.stringify(Object.keys(ev.params)), '["modulos"]');
  a.close();
});
