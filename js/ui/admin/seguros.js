/**
 * Página: Seguros · Admin · v2.28.36
 * - Seguro do condomínio (partes comuns): preenchido aqui, visível no portal (Início e Contas do prédio).
 * - Seguros das frações: indicados pelos condóminos no portal (Os meus dados) ou aqui pela administração.
 */
import * as router from '../router.js';
import * as seguros from '../../modules/seguros.js';
import * as segUI from '../seguro-ui.js';
import { icon } from '../icons.js';
import { formatMoney, parseMoney } from '../../utils/format.js';
import * as dialogo from '../dialogo.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const eur = (c) => (c ? (c / 100).toFixed(2).replace('.', ',') : '');
let root = null;
let st = { editarCond: false, aberto: null, form: null };

export async function render(container) {
  root = container;
  st = { editarCond: false, aberto: null, form: null };
  container.innerHTML = `
    <div class="app">
      <header class="header">
        <div class="brand" id="brand"><div class="brand-mark">${icon('logo-mark', 'brand-mark-svg')}</div>
          <div class="brand-text"><div class="name">Gestão do Condomínio AR24</div><div class="sub">Av. Amália Rodrigues · 24</div></div></div>
        <div class="header-actions"><button class="btn-hamburger" id="hamburger"><span class="hl"></span><span class="hl"></span><span class="hl"></span></button></div>
      </header>
      <main class="main main-pc pc-seguros">
        <div class="page-header"><div class="page-title">
          <button class="btn-home-circle" id="back-home">${icon('ic-home', 'btn-home-icon')}</button>
          <div><div class="breadcrumb">Prédio e definições</div><h1>Seguros</h1></div></div></div>
        <div id="seg-body"><div class="placeholder"><p>A carregar…</p></div></div>
      </main>
    </div>`;
  container.querySelector('#brand').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#back-home').addEventListener('click', () => router.navigate('admin/home'));
  await desenhar();
}

function formCondominio(sc = {}) {
  const cob = (sc.coberturas || []).map(c => [c.nome, eur(c.capital_centimos), c.franquia].filter((x, i) => i === 0 || x).join(' | ')).join('\n');
  return `<div class="seg-form" id="f-cond">
    <div class="field-row"><div class="field"><label>Seguradora *</label><input type="text" data-k="seguradora" value="${esc(sc.seguradora)}"></div>
      <div class="field"><label>Produto</label><input type="text" data-k="produto" value="${esc(sc.produto)}" placeholder="ex.: Multirriscos Condomínio"></div></div>
    <div class="field-row"><div class="field"><label>N.º da apólice *</label><input type="text" data-k="apolice" value="${esc(sc.apolice)}"></div>
      <div class="field"><label>Linha para participar sinistros</label><input type="tel" data-k="telefoneSinistros" value="${esc(sc.telefoneSinistros)}"></div></div>
    <div class="field-row"><div class="field"><label>Início</label><input type="date" data-k="inicio" value="${esc(sc.inicio)}"></div>
      <div class="field"><label>Válida até / renova a</label><input type="date" data-k="validade" value="${esc(sc.validade)}"></div></div>
    <div class="field-row"><div class="field"><label>Prémio anual (€)</label><input type="text" data-k="premio" inputmode="decimal" value="${eur(sc.premioAnual_centimos)}"></div>
      <div class="field"><label>Capital seguro (€)</label><input type="text" data-k="capital" inputmode="decimal" value="${eur(sc.capital_centimos)}"></div></div>
    <div class="field"><label>Mediador / contacto</label><input type="text" data-k="mediador" value="${esc(sc.mediador)}"></div>
    <div class="field"><label>Coberturas (uma por linha: nome | capital | franquia)</label><textarea data-k="coberturas" rows="6" placeholder="Incêndio | 1 200 000,00 | Sem franquia&#10;Danos por água | 1 200 000,00 | 150 €&#10;Responsabilidade civil | 250 000,00">${esc(cob)}</textarea></div>
    <div class="field"><label>Observações (visíveis no portal)</label><input type="text" data-k="notas" value="${esc(sc.notas)}"></div>
  </div>`;
}

function lerCondominio(el) {
  const v = (k) => el.querySelector(`[data-k="${k}"]`).value;
  return {
    seguradora: v('seguradora'), produto: v('produto'), apolice: v('apolice'), telefoneSinistros: v('telefoneSinistros'),
    inicio: v('inicio'), validade: v('validade'), premioAnual_centimos: parseMoney(v('premio')) || 0, capital_centimos: parseMoney(v('capital')) || 0,
    mediador: v('mediador'), notas: v('notas'),
    coberturas: v('coberturas').split('\n').map(l => l.split('|').map(x => x.trim())).filter(p => p[0])
      .map(([nome, cap, franquia]) => ({ nome, capital_centimos: parseMoney(cap || '') || 0, franquia: franquia || '' })),
  };
}

async function desenhar() {
  const body = root.querySelector('#seg-body');
  const [sc, fr] = await Promise.all([seguros.lerCondominio(), seguros.resumoFracoes()]);
  const n = (e) => fr.filter(f => f.estado === e).length;
  const okN = n('ok'), faltaN = fr.length - okN;
  body.innerHTML = `
    <div class="seg-grid">
      <section class="settings-card">
        <div class="row-sb"><h3 class="seg-h3">${sc && !st.editarCond ? '' : 'Seguro do condomínio · partes comuns'}</h3>
          ${!st.editarCond ? `<button class="btn" id="cond-edit">${sc ? 'Editar' : '+ Registar apólice'}</button>` : ''}</div>
        ${st.editarCond ? `${formCondominio(sc || {})}<div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn ghost" id="cond-cancel">Cancelar</button><button class="btn primary" id="cond-save">Guardar</button></div>`
          : (sc ? segUI.cartaoCondominio(sc) + `<p class="orc-help" style="margin-top:8px">Visível para os condóminos no Início do portal e em Contas do prédio.${sc.premioAnual_centimos ? ` Prémio anual ${formatMoney(sc.premioAnual_centimos)} (não é mostrado no portal).` : ''}</p>`
            : '<p class="orc-help">Ainda não registou o seguro do condomínio. Depois de guardar, fica visível no portal dos condóminos.</p>')}
      </section>
      <section class="settings-card seg-legal">
        <h3 class="seg-h3">O que diz a lei</h3>
        <ul>
          <li><b>Obrigatório:</b> seguro contra o risco de incêndio do edifício, das frações e das partes comuns (art. 1429.º do Código Civil).</li>
          <li><b>Quem faz:</b> cada condómino. Se não o fizer no prazo e pelo valor fixados em assembleia, o administrador contrata-o e cobra-lhe o prémio.</li>
          <li><b>Administrador:</b> verifica se o seguro existe e propõe à assembleia o capital a segurar (art. 1436.º, al. c)).</li>
          <li><b>Atualização anual</b> obrigatória do seguro de incêndio (DL 268/94, art. 5.º).</li>
          <li>Outros riscos (água, sismos, recheio) são opcionais.</li>
        </ul>
      </section>
    </div>
    <section class="settings-card" style="margin-top:14px">
      <div class="row-sb"><h3 class="seg-h3">Seguros das frações</h3><span class="seg-chip seg-${faltaN ? 'warn' : 'ok'}">${okN} de ${fr.length} com seguro de incêndio em vigor</span></div>
      <p class="orc-help">Os condóminos indicam a apólice no portal (Os meus dados). Também pode registá-la aqui.</p>
      <div class="seg-tab">${fr.map(f => `
        <div class="seg-fr ${st.aberto === f.tenantId ? 'on' : ''}">
          <div class="seg-fr-l" data-abrir="${f.tenantId}">
            <span><b>${esc(f.fraction)}</b> <span class="mut">${esc(f.tenantName || '')}</span></span>
            <span class="seg-fr-t">${esc(f.texto)}</span>${segUI.chip(f.estado)}</div>
          ${st.aberto === f.tenantId ? `<div class="seg-fr-d">
            ${f.seguros.map(a => segUI.linhaApolice(a, `<div class="seg-acoes"><span class="s12 mut">indicado ${a.por === 'admin' ? 'pela administração' : 'pelo condómino'}</span><button class="btn" data-ed="${a.id}">Editar</button><button class="btn ghost" data-rm="${a.id}">Remover</button></div>`)).join('') || '<p class="orc-help">Sem apólices indicadas.</p>'}
            ${st.form ? `${segUI.formApolice(st.form)}<div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn ghost" id="ap-cancel">Cancelar</button><button class="btn primary" id="ap-save">Guardar apólice</button></div>`
              : `<button class="btn" id="ap-novo">+ Registar apólice desta fração</button>`}
          </div>` : ''}
        </div>`).join('')}</div>
    </section>`;

  body.querySelector('#cond-edit')?.addEventListener('click', () => { st.editarCond = true; desenhar(); });
  body.querySelector('#cond-cancel')?.addEventListener('click', () => { st.editarCond = false; desenhar(); });
  body.querySelector('#cond-save')?.addEventListener('click', async () => {
    try { await seguros.guardarCondominio(lerCondominio(body.querySelector('#f-cond'))); st.editarCond = false; desenhar(); }
    catch (e) { await dialogo.avisar(e.message || e); }
  });
  body.querySelectorAll('[data-abrir]').forEach(el => el.addEventListener('click', () => {
    st.aberto = st.aberto === el.dataset.abrir ? null : el.dataset.abrir; st.form = null; desenhar();
  }));
  const atual = fr.find(f => f.tenantId === st.aberto);
  body.querySelector('#ap-novo')?.addEventListener('click', () => { st.form = { objeto: 'edificio', incendio: true }; desenhar(); });
  body.querySelector('#ap-cancel')?.addEventListener('click', () => { st.form = null; desenhar(); });
  body.querySelector('#ap-save')?.addEventListener('click', async () => {
    try { await seguros.guardarApolice(st.aberto, segUI.lerForm(body.querySelector('.seg-fr.on .seg-form')), 'admin'); st.form = null; desenhar(); }
    catch (e) { await dialogo.avisar(e.message || e); }
  });
  body.querySelectorAll('[data-ed]').forEach(b => b.addEventListener('click', () => { st.form = atual.seguros.find(a => a.id === b.dataset.ed); desenhar(); }));
  body.querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', async () => {
    if (!await dialogo.confirmar('Remover esta apólice?')) return;
    await seguros.removerApolice(st.aberto, b.dataset.rm); desenhar();
  }));
}
