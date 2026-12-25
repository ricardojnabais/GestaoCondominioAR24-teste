/**
 * Página: Rúbricas · Admin
 * Gerir categorias de despesa. Criar, terminar, reativar.
 */

import * as rubricas from '../../modules/rubricas.js';
import * as auth from '../../auth/local-auth.js';
import * as router from '../router.js';
import { icon } from '../icons.js';
import { formatDate } from '../../utils/format.js';
import * as dialogo from '../dialogo.js';

let containerRef = null;
let filtro = 'ativas'; // 'ativas' | 'inativas' | 'todas'

export async function render(container) {
  containerRef = container;

  container.innerHTML = `
    <div class="app">
      <header class="header">
        <div class="brand" id="brand">
          <div class="brand-mark">${icon('logo-mark', 'brand-mark-svg')}</div>
          <div class="brand-text">
            <div class="name">Gestão do Condomínio AR24</div>
            <div class="sub">Av. Amália Rodrigues · 24</div>
          </div>
        </div>
        <div class="header-actions">
          <button class="btn-hamburger" id="hamburger"><span class="hl"></span><span class="hl"></span><span class="hl"></span></button>
        </div>
      </header>
      <main class="main main-pc pc-rub">
        <div class="page-header">
          <div class="page-title">
            <button class="btn-home-circle" id="back-home">${icon('ic-home', 'btn-home-icon')}</button>
            <div>
              <div class="breadcrumb">Categorias de Despesa</div>
              <h1>Rúbricas</h1>
            </div>
            <button class="btn primary" id="btn-new" style="margin-left:auto">+ Nova rúbrica</button>
          </div>
        </div>

        <div class="filters">
          <div class="filter-group">
            <label>Mostrar</label>
            <select id="f-estado">
              <option value="ativas">Ativas</option>
              <option value="inativas">Inativas</option>
              <option value="todas">Todas</option>
            </select>
          </div>
        </div>

        <div id="rubs-list"></div>
      </main>
    </div>
  `;

  await renderList();

  container.querySelector('#brand').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#back-home').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#hamburger').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#f-estado').addEventListener('change', (e) => {
    filtro = e.target.value;
    renderList();
  });
  container.querySelector('#btn-new').addEventListener('click', criarNova);
}

async function renderList() {
  const all = await rubricas.listar();
  let list;
  if (filtro === 'ativas') list = all.filter(r => !r.terminadaEm);
  else if (filtro === 'inativas') list = all.filter(r => r.terminadaEm);
  else list = all;

  const el = containerRef.querySelector('#rubs-list');
  if (list.length === 0) {
    el.innerHTML = `
      <div class="placeholder">
        <h3>Sem rúbricas ${filtro === 'todas' ? '' : filtro}</h3>
        <p>${filtro === 'inativas' ? 'Não há rúbricas inativas.' : 'Cria a primeira com "+ Nova rúbrica".'}</p>
      </div>`;
    return;
  }

  el.innerHTML = `<div class="rub-list">${list.map(buildRow).join('')}</div>`;

  containerRef.querySelectorAll('[data-action="terminar"]').forEach(elm => {
    elm.addEventListener('click', () => terminarRubrica(elm.dataset.id));
  });
  containerRef.querySelectorAll('[data-action="reactivar"]').forEach(elm => {
    elm.addEventListener('click', () => reativarRubrica(elm.dataset.id));
  });
  containerRef.querySelectorAll('[data-action="mover"]').forEach(elm => {
    elm.addEventListener('click', () => abrirMover(elm.dataset.id));
  });
}

function fmtTs(ts) {
  if (!ts) return null;
  const d = new Date(ts);
  return isNaN(d.getTime()) ? null : formatDate(d.toISOString().slice(0, 10));
}

function buildRow(r) {
  const isAtiva = !r.terminadaEm;
  const createdAt = fmtTs(r.criadaEm);
  const endedAt = fmtTs(r.terminadaEm);
  const meta = [
    createdAt ? `Criada em ${createdAt}${r.criadaPor ? ` por ${r.criadaPor}` : ''}` : '',
    endedAt ? `Inativa desde ${endedAt}` : ''
  ].filter(Boolean).join(' · ');

  return `
    <div class="rub-item ${isAtiva ? 'active' : 'terminated'}">
      <div class="rub-info">
        <div class="rub-name-main">${escapeHtml(r.nome)}
          <span style="font-size:11px;font-weight:700;color:#fff;background:${isAtiva ? '#1e8449' : '#8a93a0'};padding:2px 8px;border-radius:10px;margin-left:6px">${isAtiva ? 'Ativa' : 'Inativa'}</span>
        </div>
        ${meta ? `<div class="rub-meta">${meta}</div>` : ''}
      </div>
      <div class="rub-actions">
        <button class="btn" data-action="mover" data-id="${r.id}" title="Passar todas as despesas desta rúbrica para outra">Mover despesas</button>
        ${isAtiva
          ? `<button class="btn danger" data-action="terminar" data-id="${r.id}">Desativar</button>`
          : `<button class="btn" data-action="reactivar" data-id="${r.id}">Ativar</button>`}
      </div>
    </div>
  `;
}

function escapeHtml(s) { return String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

async function criarNova() {
  const nome = await dialogo.pedir('Nome da nova rúbrica:');
  if (!nome || !nome.trim()) return;
  try {
    const session = auth.getSession();
    await rubricas.criar({ nome: nome.trim() }, session?.operatorName);
    renderList();
  } catch (e) {
    await dialogo.avisar('Erro: ' + e.message);
  }
}

async function terminarRubrica(id) {
  if (!await dialogo.confirmar('Desativar esta rúbrica? Não desaparece nem afeta despesas históricas — apenas deixa de estar disponível para novas despesas e some das ativas.')) return;
  try {
    const session = auth.getSession();
    await rubricas.terminar(id, session?.operatorName);
    renderList();
  } catch (e) {
    await dialogo.avisar('Erro: ' + e.message);
  }
}

async function reativarRubrica(id) {
  if (!await dialogo.confirmar('Ativar esta rúbrica? Volta a ficar disponível para novas despesas.')) return;
  try {
    await rubricas.reactivar(id);
    renderList();
  } catch (e) {
    await dialogo.avisar('Erro: ' + e.message);
  }
}

// ───────── v2.20 · Mover despesas para outra rúbrica ─────────
async function abrirMover(origemId) {
  const todas = await rubricas.listar();
  const origem = todas.find(r => r.id === origemId);
  if (!origem) return;
  const resumo = await rubricas.resumoDespesas(origemId);
  const fmt = (c) => ((c || 0) / 100).toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  const opts = todas.filter(r => r.id !== origemId && !r.terminadaEm)
    .map(r => `<option value="${r.id}">${escapeHtml(r.nome)}</option>`).join('');

  const ov = document.createElement('div');
  ov.className = 'modal-overlay';
  ov.innerHTML = `
    <div class="modal modal-md">
      <div class="modal-head">
        <h2>Mover despesas</h2>
        <button class="modal-close" id="mv-close" aria-label="Fechar">×</button>
      </div>
      <div class="modal-body">
        <p style="margin:0 0 12px">
          <strong>${escapeHtml(origem.nome)}</strong> tem <strong>${resumo.n}</strong> despesa(s) válida(s) · <strong>${fmt(resumo.total_centimos)}</strong>
          ${resumo.anos.length ? `<br><span style="color:var(--text-muted);font-size:13px">Anos: ${resumo.anos.join(', ')}${resumo.nTotal > resumo.n ? ` · inclui ${resumo.nTotal - resumo.n} anulada(s)/estorno(s), que também passam` : ''}</span>` : ''}
        </p>
        ${resumo.nTotal === 0 ? `<p style="color:var(--text-muted)">Não há despesas para mover.</p>` : `
        <div class="field">
          <label for="mv-destino">Passar para a rúbrica</label>
          <select id="mv-destino"><option value="">— Escolher —</option>${opts}</select>
        </div>
        <label style="display:flex;gap:8px;align-items:center;font-size:14px;margin-top:8px">
          <input type="checkbox" id="mv-desativar" ${origem.terminadaEm ? 'disabled' : 'checked'}>
          Desativar "${escapeHtml(origem.nome)}" depois de mover (fica vazia)
        </label>
        <p style="font-size:12px;color:var(--text-muted);margin:10px 0 0">
          Os valores, datas e o saldo bancário não mudam. Muda só a rúbrica, por isso a Análise e o Orçamento passam a contar estas despesas na rúbrica de destino.
          Cada despesa guarda o registo da mudança.
        </p>`}
        <div id="mv-msg" style="margin-top:10px"></div>
      </div>
      <div class="modal-foot">
        <button class="btn ghost" id="mv-cancel">Cancelar</button>
        ${resumo.nTotal ? `<button class="btn primary" id="mv-ok" disabled>Mover ${resumo.nTotal} despesa(s)</button>` : ''}
      </div>
    </div>`;
  document.body.appendChild(ov);
  const fechar = () => ov.remove();
  ov.querySelector('#mv-close').addEventListener('click', fechar);
  ov.querySelector('#mv-cancel').addEventListener('click', fechar);
  ov.addEventListener('click', (e) => { if (e.target === ov) fechar(); });
  const sel = ov.querySelector('#mv-destino');
  const ok = ov.querySelector('#mv-ok');
  sel?.addEventListener('change', () => { ok.disabled = !sel.value; });
  ok?.addEventListener('click', async () => {
    const destino = todas.find(r => r.id === sel.value);
    if (!destino) return;
    if (!await dialogo.confirmar(`Mover ${resumo.nTotal} despesa(s) de "${origem.nome}" para "${destino.nome}"?`)) return;
    ok.disabled = true;
    try {
      const session = auth.getSession();
      const r = await rubricas.moverDespesas(origemId, destino.id, session?.operatorName,
        { desativarOrigem: !!ov.querySelector('#mv-desativar')?.checked });
      fechar();
      await dialogo.avisar(`✓ ${r.n} despesa(s) · ${fmt(r.total_centimos)} passaram para "${destino.nome}".`);
      renderList();
    } catch (e) {
      ov.querySelector('#mv-msg').innerHTML = `<div style="color:#b3402f">${escapeHtml(e.message || String(e))}</div>`;
      ok.disabled = false;
    }
  });
}
