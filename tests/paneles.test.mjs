// Paneles extra por usuario: KPIs del día, Historial y reportes, Reporte de gestión y Liquidación del período
// para transportistas; KPIs del día e Historial y reportes (sin montos) para agencias.
import { launch, open, check, sinErrores } from './harness.mjs';
const b = await launch();
const DIA = '2026-10-01';
const rows = [{ id: 'a', cliente: 'Radio Infinita', direccion: 'Vicuña Mackenna 1370', comuna: 'Ñuñoa', estado: 'entregado', tarifa: 35000, pagado: false }];
const setup = (email, cfg) => `(() => {
  localStorage.setItem('hojaDeRuta_actual', '${DIA}');
  window.__fakeParams = { email: '${email}', admins: ['jefe@prueba.cl'], seed: [
    ['hojasDeRuta/${DIA}', { json: JSON.stringify({ titulo: 't', fecha: '${DIA}', transportista: 'Transportes Barrientos', rows: ${JSON.stringify(rows)} }) }],
    ['hojasResumen/${DIA}', { fecha: '${DIA}', despachos: 1 }],
    ['config/app', ${JSON.stringify(cfg)}]
  ] };
})()`;
const menu = p => p.$$eval('.sidebar .side-item[data-view] span', ss => ss.filter(x => x.offsetWidth).map(x => x.textContent).join(','));
const visible = (p, sel) => p.$eval(sel, e => !!(e.offsetWidth || e.offsetHeight));

console.log('Transportista con KPIs del día y Liquidación del período');
{
  const p = await open(b, { setup: setup('trs@fletes.cl', { transportistas: ['trs@fletes.cl'], conKpis: ['trs@fletes.cl'], conLiqPeriodo: ['trs@fletes.cl'] }), width: 1280 });
  await p.waitForTimeout(800);
  const m = await menu(p);
  check('el menú suma KPIs del día y Liquidación del período (y nada más de administrador)', m === 'Entregas,KPIs del día,Liquidación del período', m);
  await p.click('.side-item[data-view="reportes"]'); await p.waitForTimeout(300);
  check('abre KPIs del día', !(await p.$eval('#viewReportes', e => e.hidden)));
  check('sin «Ve la liquidación» no ve los montos de los KPIs', !(await visible(p, '#statTotalTarifa')));
  await p.click('.side-item[data-view="liqperiodo"]'); await p.waitForTimeout(300);
  check('abre la Liquidación del período', !(await p.$eval('#viewLiqPeriodo', e => e.hidden)));
  sinErrores(p);
  await p.context().close();
}

console.log('Transportista sin paneles extra');
{
  const p = await open(b, { setup: setup('trs@fletes.cl', { transportistas: ['trs@fletes.cl'] }), width: 1280 });
  await p.waitForTimeout(800);
  check('solo ve Entregas', (await menu(p)) === 'Entregas', await menu(p));
  sinErrores(p);
  await p.context().close();
}

console.log('Agencia con KPIs del día e Historial y reportes');
{
  const p = await open(b, { setup: setup('ops@burson.com', { agencias: ['ops@burson.com'], conKpis: ['ops@burson.com'], conHistReportes: ['ops@burson.com'] }), width: 1280 });
  await p.waitForTimeout(800);
  const m = await menu(p);
  check('su menú suma los dos paneles', m.includes('KPIs del día') && m.includes('Historial y reportes') && m.includes('Mis despachos') && !m.includes('Liquidación'), m);
  await p.click('.side-item[data-view="historial"]'); await p.waitForTimeout(600);
  check('abre Historial y reportes sin montos', !(await p.$eval('#viewHistorial', e => e.hidden)) && !(await visible(p, '#hTarifa')));
  check('y la búsqueda no muestra la columna Tarifa', !(await p.$$eval('#viewHistorial th', ths => ths.filter(t => t.offsetWidth).map(t => t.textContent))).includes('Tarifa'));
  sinErrores(p);
  await p.context().close();
}

console.log('El administrador marca los paneles de la agencia');
{
  const p = await open(b, { setup: setup('jefe@prueba.cl', { agencias: ['ops@burson.com'] }), width: 1280 });
  await p.waitForTimeout(600);
  await p.click('.side-item[data-view="config"]'); await p.waitForTimeout(200);
  const cas = await p.$$eval('#agenciaLista li .config-liq', ls => ls.map(l => l.textContent.trim()).join(','));
  check('la agencia tiene sus casillas', cas === 'Ve los KPIs del día,Ve historial y reportes', cas);
  await p.check('#agenciaLista li [data-permiso="conKpis"] input'); await p.waitForTimeout(400);
  const cfg = await p.evaluate(() => window.__fs.docs['config/app']);
  check('se guarda en config/app', (cfg.conKpis || []).join() === 'ops@burson.com', JSON.stringify(cfg));
  sinErrores(p);
  await p.context().close();
}
await b.close();
