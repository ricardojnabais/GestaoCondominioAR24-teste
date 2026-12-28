/**
 * v03.01 · Moldura V3 "vidro claro" (aplicada pelo router depois de cada página).
 *
 * Sem mexer nas ~30 páginas, junta à volta delas:
 *  - admin no PC (≥ 1100 px): menu lateral fixo em vidro, com pesquisa e grupos;
 *  - admin no telemóvel: barra inferior Início · Quotas · Despesas · Recibos · Mais
 *    e botão + (Registar pagamento); "Mais" abre o menu completo como folha de baixo;
 *  - portal do condómino: barra inferior Início · Conta · Prédio · Assembleia · Eu
 *    e atalho de Mensagens (com contador) no cabeçalho.
 * O botão ☰ antigo de cada página passa a abrir o menu (antes, nalgumas páginas, voltava ao Início).
 */
import * as auth from '../auth/local-auth.js';
import * as router from './router.js';
import * as drawer from './drawer.js';
import { escHtml } from '../utils/html.js';
import { APP_VERSION } from '../version.js';

const sv = (d, sz = 20) => `<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  home: sv('<path d="M3 11 12 4l9 7v9H3z"/>'),
  quotas: sv('<rect x="3" y="4" width="18" height="17" rx="3"/><path d="M8 2v4M16 2v4M3 10h18M8 14h3M8 17h6"/>'),
  despesas: sv('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>'),
  recibos: sv('<path d="M4 6h16v12H4z"/><path d="m4 7 8 6 8-6"/>'),
  mais: sv('<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>'),
  carteira: sv('<path d="M4 7.5V6a2 2 0 0 1 2-2h11"/><rect x="3" y="7" width="18" height="13" rx="3"/><path d="M21 11h-4a2 2 0 0 0 0 4h4"/>'),
  predio: sv('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  assembleia: sv('<path d="M4 5h16v15H4z"/><path d="M4 9h16M9 3v4M15 3v4"/>'),
  eu: sv('<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>'),
  msg: sv('<path d="M4 5h16v11H8l-4 4z"/>'),
  ajuda: sv('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.2a2.6 2.6 0 0 1 5 .9c0 1.7-2.5 2.2-2.5 3.9"/><path d="M12 17.2v.1"/>'),
  plus: sv('<path d="M12 5v14M5 12h14"/>', 26),
  search: sv('<circle cx="11" cy="11" r="6"/><path d="m20 20-4-4"/>', 18),
  sair: sv('<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>', 18),
  plano: sv('<path d="M7 3h10v18l-5-3-5 3z"/>'), aviso: sv('<path d="M4 5h16v11H8l-4 4z"/>'),
  decl: sv('<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>'),
  banco: sv('<path d="M3 10 12 4l9 6M5 10v8M19 10v8M9 10v8M15 10v8M3 20h18"/>'),
  orc: sv('<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/><path d="M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/>'),
  fecho: sv('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  sim: sv('<circle cx="12" cy="12" r="9"/><path d="M12 3v9l6 4"/>'),
  cog: sv('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>'),
  rub: sv('<path d="M4 6h16M4 12h16M4 18h10"/>'),
  backup: sv('<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v3h16v-3"/>'),
  seguro: sv('<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>'),
};
// ícone de cada entrada do menu admin
const ICONE_ROTA = {
  'admin/home': 'home', 'admin/quotas': 'quotas', 'admin/recibos': 'recibos', 'admin/planos': 'plano',
  'admin/avisos': 'aviso', 'admin/declaracoes': 'decl', 'admin/despesas': 'despesas', 'admin/banco': 'banco',
  'admin/reunioes': 'assembleia', 'admin/orcamento': 'orc', 'admin/fecho': 'fecho', 'admin/analise': 'predio',
  'admin/simulador': 'sim', 'admin/condominos': 'eu', 'admin/comunicacoes': 'msg', 'admin/manutencao': 'assembleia',
  'admin/seguros': 'seguro', 'admin/definicoes-dados': 'cog', 'admin/rubricas': 'rub', 'admin/importar-dados': 'backup', 'admin/ajuda': 'ajuda',
};
// páginas que pertencem a outra entrada do menu (para a marcar como ativa)
const PAI = {
  'admin/acordos': 'admin/planos', 'admin/despesas-mensal': 'admin/despesas', 'admin/reuniao': 'admin/reunioes',
  'admin/definicoes': 'admin/definicoes-dados',
};

const TAB_ADMIN = [
  ['admin/home', 'home', 'Início'], ['admin/quotas', 'quotas', 'Quotas'],
  ['admin/despesas', 'despesas', 'Despesas'], ['admin/recibos', 'recibos', 'Recibos'],
];
const TAB_COND = [
  ['condomino/home', 'home', 'Início'], ['condomino/conta', 'carteira', 'Conta'],
  ['condomino/contas', 'predio', 'Prédio'], ['condomino/assembleia', 'assembleia', 'Assembleia'],
  ['condomino/dados', 'eu', 'Eu'],
];

const papelDe = (path) => (path.startsWith('admin/') ? 'admin' : path.startsWith('condomino/') && path !== 'condomino/password' ? 'condomino' : null);

/** Chamado pelo router depois de desenhar cada página. */
export function aplicar(path, container) {
  const papel = papelDe(path);
  const b = document.body;
  b.classList.toggle('v3', true);
  b.classList.toggle('v3-admin', papel === 'admin');
  b.classList.toggle('v3-cond', papel === 'condomino');
  b.classList.toggle('v3-fora', !papel);
  if (!papel) { remover(); return; }
  const ativo = PAI[path] || path;

  // ☰ de cada página → abre o menu completo (uniforme em todas as páginas)
  const ham = container.querySelector('#hamburger');
  if (ham) {
    const novo = ham.cloneNode(true);
    novo.setAttribute('aria-label', 'Menu');
    ham.replaceWith(novo);
    novo.addEventListener('click', (e) => { e.preventDefault(); drawer.open(papel); });
  }

  if (papel === 'admin') {
    lateralAdmin(ativo);
    barraInferior('v3-tab-a', TAB_ADMIN, ativo, true);
    document.getElementById('v3-tab-c')?.remove();
  } else {
    barraInferior('v3-tab-c', TAB_COND, ativo, false);
    ['v3-side', 'v3-tab-a', 'v3-fab'].forEach(id => document.getElementById(id)?.remove());
    if (path !== 'condomino/comunicacoes') atalhoMensagens(container);
    if (path !== 'condomino/ajuda') atalhoAjuda(container);
    sinalSeguro();
    contadorTopo();
  }
}

function remover() {
  ['v3-side', 'v3-tab-a', 'v3-tab-c', 'v3-fab'].forEach(id => document.getElementById(id)?.remove());
}

// ─────────────── admin · menu lateral (PC) ───────────────
function lateralAdmin(ativo) {
  let side = document.getElementById('v3-side');
  if (!side) {
    const s = auth.getSession() || {};
    side = document.createElement('aside');
    side.id = 'v3-side';
    side.className = 'v3-glass';
    side.setAttribute('aria-label', 'Menu principal');
    const grupos = drawer.GRUPOS_ADMIN.map(g => `
      <div class="v3-grp" data-grp>
        <div class="v3-grp-t">${escHtml(g.label)}</div>
        ${g.itens.map(it => item(it.route, it.label)).join('')}
      </div>`).join('');
    side.innerHTML = `
      <a class="v3-logo" href="#" data-r="admin/home"><img src="assets/logo-mark-azul.png" alt=""><span><b>AR24</b><small>Av. Amália Rodrigues 24 · ${APP_VERSION}</small></span></a>
      <label class="v3-busca">${I.search}<input type="search" placeholder="Procurar no menu" aria-label="Procurar no menu"></label>
      <nav class="v3-nav">${item('admin/home', 'Início')}${grupos}</nav>
      <div class="v3-user">
        <span class="v3-av">${escHtml((s.operatorName || 'A').trim().charAt(0).toUpperCase())}</span>
        <span class="v3-un"><b>${escHtml(s.operatorName || 'Administração')}</b><small>Administração</small></span>
        <button type="button" class="v3-sair" title="Terminar sessão" aria-label="Terminar sessão">${I.sair}</button>
      </div>`;
    document.body.appendChild(side);
    side.addEventListener('click', (e) => {
      const a = e.target.closest('[data-r]');
      if (a) { e.preventDefault(); router.navigate(a.dataset.r); }
    });
    side.querySelector('.v3-sair').addEventListener('click', () => { auth.logout(); router.navigate('login'); });
    const inp = side.querySelector('input');
    inp.addEventListener('input', () => {
      const q = inp.value.trim().toLowerCase();
      side.querySelectorAll('.v3-it').forEach(a => { a.hidden = !!q && !a.textContent.toLowerCase().includes(q); });
      side.querySelectorAll('[data-grp]').forEach(g => { g.hidden = !!q && ![...g.querySelectorAll('.v3-it')].some(a => !a.hidden); });
    });
    // ⌘K / Ctrl+K: ir à pesquisa do menu
    document.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && document.body.classList.contains('v3-admin')) {
        e.preventDefault(); inp.focus();
      }
    });
  }
  side.querySelectorAll('.v3-it').forEach(a => {
    const on = a.dataset.r === ativo;
    a.classList.toggle('on', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}

function item(route, label) {
  return `<a class="v3-it" href="#" data-r="${route}">${I[ICONE_ROTA[route]] || I.cog}<span>${escHtml(label)}</span></a>`;
}

// ─────────────── barra inferior (telemóvel; portal também no PC) ───────────────
function barraInferior(id, tabs, ativo, comMais) {
  let bar = document.getElementById(id);
  if (!bar) {
    bar = document.createElement('nav');
    bar.id = id;
    bar.className = 'v3-tab v3-glass';
    bar.setAttribute('aria-label', 'Navegação');
    bar.innerHTML = (comMais ? '' : `<a href="#" class="v3-tab-logo" data-r="condomino/home" aria-label="Início"><img src="assets/logo-mark-azul.png" alt=""><b>AR24</b></a>`)
      + tabs.map(([r, ic, l]) => `<a href="#" data-r="${r}">${I[ic]}<span>${l}</span></a>`).join('')
      + (comMais ? `<a href="#" data-mais>${I.mais}<span>Mais</span></a>` : `<a href="#" class="v3-tab-msg v3-tab-ajuda" data-r="condomino/ajuda" aria-label="Ajuda">${I.ajuda}</a><a href="#" class="v3-tab-msg" data-r="condomino/comunicacoes" aria-label="Mensagens">${I.msg}</a>`);
    document.body.appendChild(bar);
    bar.addEventListener('click', (e) => {
      const a = e.target.closest('a'); if (!a) return;
      e.preventDefault();
      if (a.hasAttribute('data-mais')) drawer.open('admin', { folha: true });
      else router.navigate(a.dataset.r);
    });
    if (comMais) {
      const fab = document.createElement('button');
      fab.id = 'v3-fab'; fab.type = 'button'; fab.className = 'v3-fab';
      fab.setAttribute('aria-label', 'Registar pagamento');
      fab.innerHTML = I.plus;
      document.body.appendChild(fab);
      fab.addEventListener('click', async () => {
        const [modal, resumo] = await Promise.all([import('./modal-registar-pagamento.js'), import('../modules/resumo-publico.js')]);
        modal.open({ onSuccess: () => { resumo.publicarAtual?.().catch(() => {}); router.navigate(router.getCurrentRoute() || 'admin/home'); } });
      });
    }
  }
  bar.querySelectorAll('a[data-r]:not(.v3-tab-logo)').forEach(a => {
    const on = a.dataset.r === ativo;
    a.classList.toggle('on', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}

// ─────────────── portal · atalho de mensagens no cabeçalho ───────────────
// v03.03 · portal: botão "?" (Ajuda) ao lado das mensagens, em todas as páginas
function atalhoAjuda(container) {
  const msg = container.querySelector('.v3-msg');
  const acoes = msg?.parentElement || container.querySelector('.page-header') || container.querySelector('.pt-head') || container.querySelector('.header .header-actions');
  if (!acoes || acoes.querySelector('.v3-ajuda')) return;
  const btn = document.createElement('a');
  btn.href = '#'; btn.className = 'v3-msg v3-ajuda'; btn.setAttribute('aria-label', 'Ajuda');
  btn.innerHTML = I.ajuda;
  btn.addEventListener('click', (e) => { e.preventDefault(); router.navigate('condomino/ajuda'); });
  if (msg) acoes.insertBefore(btn, msg); else acoes.appendChild(btn);
}

async function atalhoMensagens(container) {
  // v03.01 · o cabeçalho com o logótipo fica escondido no portal (repetia-se em todas as páginas): o atalho vai para o título da página
  const acoes = container.querySelector('.page-header') || container.querySelector('.pt-head') || container.querySelector('.header .header-actions');
  if (!acoes || acoes.querySelector('.v3-msg')) return;
  const s = auth.getSession();
  const btn = document.createElement('a');
  btn.href = '#'; btn.className = 'v3-msg'; btn.setAttribute('aria-label', 'Mensagens');
  btn.innerHTML = I.msg;
  btn.addEventListener('click', (e) => { e.preventDefault(); router.navigate('condomino/comunicacoes'); });
  acoes.appendChild(btn);
  try {
    const com = await import('../modules/comunicacoes.js');
    const n = await com.contagemNaoLidasCondomino(s?.tenantId);
    if (n > 0) { btn.insertAdjacentHTML('beforeend', `<b>${n > 9 ? '9+' : n}</b>`); btn.setAttribute('aria-label', `Mensagens, ${n} por ler`); }

  } catch (e) { /* sem contador */ }
}

// ─────────────── portal · ponto vermelho no "Eu" se o seguro da fração precisar de atenção ───────────────
async function sinalSeguro() {
  const eu = document.querySelector('#v3-tab-c a[data-r="condomino/dados"]');
  if (!eu) return;
  try {
    const s = auth.getSession();
    const [store, seguros] = await Promise.all([import('../store/local-store.js'), import('../modules/seguros.js')]);
    const t = await store.getDoc('tenants', s?.tenantId);
    const est = t ? seguros.situacaoFracao(t).estado : 'ok';
    const precisa = est !== 'ok';
    eu.classList.toggle('v3-ponto', precisa);
    eu.setAttribute('aria-label', precisa ? 'Eu · seguro da fração por rever' : 'Eu');
    eu.title = precisa ? 'O seguro da sua fração precisa de atenção' : '';
  } catch (e) { /* sem sinal */ }
}

// contador de mensagens por ler na barra de topo (computador)
async function contadorTopo() {
  const topo = document.querySelector('#v3-tab-c .v3-tab-msg:not(.v3-tab-ajuda)');
  if (!topo) return;
  try {
    const com = await import('../modules/comunicacoes.js');
    const n = await com.contagemNaoLidasCondomino(auth.getSession()?.tenantId);
    topo.querySelector('b')?.remove();
    if (n > 0) topo.insertAdjacentHTML('beforeend', `<b>${n > 9 ? '9+' : n}</b>`);
    topo.setAttribute('aria-label', n > 0 ? `Mensagens, ${n} por ler` : 'Mensagens');
  } catch (e) { /* sem contador */ }
}
