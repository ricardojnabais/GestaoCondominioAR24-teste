/**
 * v03.03 · Página "Ajuda" (admin/ajuda e condomino/ajuda) · assistente sem IA.
 * Pergunta escrita → pesquisa nas perguntas frequentes do perfil → respostas com botão para a página.
 * Sem resposta (condómino) → "Enviar a pergunta à administração" (cria uma mensagem do tipo "pergunta").
 */
import * as auth from '../auth/local-auth.js';
import * as router from './router.js';
import * as ajuda from '../modules/ajuda.js';
import { icon } from './icons.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let perfil = 'condomino';
let ref = null;

export async function render(container) {
  ref = container;
  const s = auth.getSession();
  perfil = s?.role === 'admin' ? 'admin' : 'condomino';
  const nome = perfil === 'condomino' ? (s?.tenantName || '').split(' ')[0] : '';

  container.innerHTML = `
    <div class="app">
      <header class="header">
        <div class="brand"><div class="brand-mark">${icon('logo-mark', 'brand-mark-svg')}</div>
          <div class="brand-text"><div class="name">Gestão do Condomínio AR24</div><div class="sub">Av. Amália Rodrigues · 24</div></div></div>
      </header>
      <main class="main aj-main">
        <div class="page-header">
          <div class="page-title">
            <button class="btn-home-circle" id="aj-home" aria-label="Início">${icon('ic-home', 'btn-home-icon')}</button>
            <div><div class="breadcrumb">Assistente</div><h1>Ajuda</h1></div>
          </div>
        </div>

        <div class="aj-ola">
          <div class="aj-bot" aria-hidden="true">?</div>
          <div>
            <div class="aj-ola-t">Olá${nome ? ', ' + esc(nome) : ''}! Em que posso ajudar?</div>
            <div class="aj-ola-s">Escreva a sua dúvida sobre como usar a app ou escolha uma das perguntas abaixo.${perfil === 'condomino' ? ' Para questões sobre a sua conta, fale com a administração.' : ''}</div>
          </div>
        </div>

        <form class="aj-form" id="aj-form" autocomplete="off">
          <label class="sr-only" for="aj-q">A sua pergunta</label>
          <input type="search" id="aj-q" placeholder="Ex.: onde está o meu recibo?" maxlength="120" enterkeyhint="search">
          <button class="btn primary" type="submit">Perguntar</button>
        </form>

        <div id="aj-res" aria-live="polite"></div>

        <div class="aj-sec">Perguntas frequentes</div>
        <div class="aj-chips" id="aj-chips">
          ${ajuda.destaques(perfil).map(q => `<button type="button" class="aj-chip" data-id="${q.id}">${esc(q.p)}</button>`).join('')}
        </div>

        <details class="aj-todas">
          <summary>Ver todas as perguntas (${ajuda.PERGUNTAS[perfil].length})</summary>
          <div class="aj-lista">${ajuda.PERGUNTAS[perfil].map(cartao).join('')}</div>
        </details>
      </main>
    </div>`;

  const q = container.querySelector('#aj-q');
  container.querySelector('#aj-home').addEventListener('click', () => router.navigate(perfil === 'admin' ? 'admin/home' : 'condomino/home'));
  container.querySelector('#aj-form').addEventListener('submit', e => { e.preventDefault(); responder(q.value); });
  container.querySelector('#aj-chips').addEventListener('click', e => {
    const b = e.target.closest('.aj-chip'); if (!b) return;
    const p = ajuda.PERGUNTAS[perfil].find(x => x.id === b.dataset.id);
    q.value = p.p; mostrar([p], p.p);
  });
  container.addEventListener('click', e => {
    const ir = e.target.closest('[data-ir]');
    if (ir) { e.preventDefault(); router.navigate(ir.dataset.ir); }
  });
}

function cartao(q) {
  return `
    <article class="aj-card">
      <h3>${esc(q.p)}</h3>
      ${q.r.split('\n').map(l => `<p>${esc(l)}</p>`).join('')}
      ${q.rota && q.botao ? `<a href="#" class="btn aj-ir" data-ir="${esc(q.rota)}">${esc(q.botao)} ›</a>` : ''}
    </article>`;
}

function responder(texto) {
  const t = String(texto || '').trim();
  if (!t) { ref.querySelector('#aj-res').innerHTML = `<p class="aj-erro">Escreva primeiro a sua pergunta.</p>`; return; }
  mostrar(ajuda.pesquisar(t, perfil, 3), t);
}

function mostrar(lista, pergunta) {
  const el = ref.querySelector('#aj-res');
  if (lista.length) {
    el.innerHTML = `<div class="aj-pergunta">${esc(pergunta)}</div>${lista.map(cartao).join('')}`;
  } else {
    el.innerHTML = `
      <div class="aj-pergunta">${esc(pergunta)}</div>
      <article class="aj-card aj-semres">
        <h3>Não encontrei resposta para isso.</h3>
        <p>Experimente outras palavras ou veja as perguntas frequentes abaixo.</p>
        ${perfil === 'condomino' ? `<button class="btn primary" id="aj-enviar">Enviar a pergunta à administração</button><p class="aj-nota" id="aj-nota"></p>` : ''}
      </article>`;
    el.querySelector('#aj-enviar')?.addEventListener('click', () => enviar(pergunta));
  }
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function enviar(pergunta) {
  const btn = ref.querySelector('#aj-enviar'), nota = ref.querySelector('#aj-nota');
  btn.disabled = true; btn.textContent = 'A enviar…';
  try {
    const s = auth.getSession();
    const com = await import('../modules/comunicacoes.js');
    await com.criarPorCondomino({ tenantId: s?.tenantId, tipo: 'pergunta', assunto: 'Pergunta enviada pela Ajuda', mensagem: pergunta.slice(0, 500) });
    btn.remove();
    nota.textContent = '✓ Enviada. A resposta aparece nas suas mensagens.';
  } catch (e) {
    btn.disabled = false; btn.textContent = 'Enviar a pergunta à administração';
    nota.textContent = 'Não foi possível enviar: ' + (e?.message || e);
  }
}
