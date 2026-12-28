/**
 * Página: Recibos · Admin
 *
 * Lista todos os recibos emitidos, com filtros e ação de detalhe.
 * Permite consultar histórico, abrir detalhe, e (em breve) emitir PDF.
 */

import * as exercicio from '../../modules/exercicio.js';
import * as receipts from '../../modules/receipts.js';
import * as store from '../../store/local-store.js';
import * as router from '../router.js';
import * as modalRP from '../modal-registar-pagamento.js';
import * as modalNR from '../modal-novo-recebimento.js';
import * as modalDR from '../modal-detalhe-recibo.js';
import * as exportRecibos from '../../modules/export-recibos-lista.js';
import { icon } from '../icons.js';
import { formatMoney, formatDate, formatMonth, compararFracao, letraFracao } from '../../utils/format.js';
import { codigoVerificacao, codigoConfere } from '../../utils/verificacao.js';
import { escHtml } from '../../utils/html.js';
import * as dialogo from '../dialogo.js';

let state = {
  ano: 'todos',
  tenantId: '',
  tipo: '',
  incluirCancelados: false,
  procura: ''
};
const TIPO_TXT = { quota: 'Pagamento de quota', prestacao: 'Pagamento de prestação', divida: 'Pagamento de valores em dívida', recebimento: 'Recebimento', outro: 'Outro recebimento', estorno: 'Estorno' };
let tenantsById = {};

let containerRef = null;
let ultimaLista = [];  // última lista filtrada (para exportar)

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
          <button class="btn-hamburger" id="logout-btn"><span class="hl"></span><span class="hl"></span><span class="hl"></span></button>
        </div>
      </header>
      <main class="main main-pc pc-rec">
        <div class="page-header">
          <div class="page-title">
            <button class="btn-home-circle" id="back-home">${icon('ic-home', 'btn-home-icon')}</button>
            <div>
              <div class="breadcrumb">Histórico de Pagamentos</div>
              <h1>Recibos</h1>
            </div>
            <button class="btn primary" id="btn-new" style="margin-left:auto">
              ${icon('ic-quota-in', 'btn-icon-sm')}
              <span>Registar Pagamento</span>
            </button>
            <button class="btn ghost" id="btn-new-receb" style="margin-left:8px">
              ${icon('ic-receipt', 'btn-icon-sm')}
              <span>Recibo de Recebimento</span>
            </button>
            <button class="btn ghost" id="btn-export-recibos" style="margin-left:8px">
              ${icon('ic-receipt', 'btn-icon-sm')}
              <span>Exportar Excel</span>
            </button>
          </div>
        </div>

        <div class="filters" id="filters"></div>

        <div id="receipts-list"></div>
      </main>
    </div>
  `;

  await renderFilters();
  await renderList();

  container.querySelector('#brand').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#back-home').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#logout-btn').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#btn-new').addEventListener('click', () => {
    modalRP.open({ onSuccess: () => renderList() });
  });
  container.querySelector('#btn-new-receb').addEventListener('click', () => {
    modalNR.open({ onSuccess: () => renderList() });
  });

  container.querySelector('#btn-export-recibos').addEventListener('click', async () => {
    const btn = container.querySelector('#btn-export-recibos');
    const original = btn.innerHTML;
    btn.disabled = true;
    btn.querySelector('span').textContent = 'A exportar…';
    try {
      // Nome do condómino selecionado (se houver) para o nome do ficheiro
      let tenantNome = '';
      if (state.tenantId) {
        const t = await store.getDoc('tenants', state.tenantId);
        tenantNome = t?.name || '';
      }
      await exportRecibos.exportarRecibos(ultimaLista, {
        ano: state.ano,
        tenantNome,
        tipo: state.tipo
      });
    } catch (e) {
      await dialogo.avisar(e.message || 'Erro ao exportar.');
    } finally {
      btn.disabled = false;
      btn.innerHTML = original;
    }
  });
}

async function renderFilters() {
  const tenants = await store.listDocs('tenants');
  tenants.sort((a, b) => compararFracao(a.fraction, b.fraction));
  tenantsById = Object.fromEntries(tenants.map(t => [t.id, t]));

  const tenantOpts = tenants.map(t =>
    `<option value="${t.id}" ${state.tenantId === t.id ? 'selected' : ''}>${t.fraction} · ${escHtml(t.name)}</option>`
  ).join('');

  const yearOpts = await exercicio.opcoesAnoHTML(state.ano, { todos: true });  // v2.15

  const html = `
    <div class="filter-group" style="flex:1;min-width:220px">
      <label>Procurar</label>
      <input type="search" id="f-procura" value="${state.procura.replace(/"/g, '&quot;')}" placeholder="Nº, código de verificação, nome, fração…">
    </div>
    <div class="filter-group">
      <label>Ano</label>
      <select id="f-ano">${yearOpts}</select>
    </div>
    <div class="filter-group">
      <label>Condómino</label>
      <select id="f-tenant">
        <option value="">— Todos —</option>
        ${tenantOpts}
      </select>
    </div>
    <div class="filter-group">
      <label>Tipo</label>
      <select id="f-tipo">
        <option value="">— Todos —</option>
        <option value="quota" ${state.tipo === 'quota' ? 'selected' : ''}>Quotas</option>
        <option value="prestacao" ${state.tipo === 'prestacao' ? 'selected' : ''}>Prestações</option>
        <option value="divida" ${state.tipo === 'divida' ? 'selected' : ''}>Valores em dívida</option>
        <option value="recebimento" ${state.tipo === 'recebimento' ? 'selected' : ''}>Recebimentos</option>
        <option value="estorno" ${state.tipo === 'estorno' ? 'selected' : ''}>Estornos</option>
      </select>
    </div>
    <div class="filter-group filter-toggle">
      <label class="checkbox-label">
        <input type="checkbox" id="f-cancelados" ${state.incluirCancelados ? 'checked' : ''}>
        <span>Incluir cancelados</span>
      </label>
    </div>
  `;
  containerRef.querySelector('#filters').innerHTML = html;

  containerRef.querySelector('#f-ano').addEventListener('change', (e) => { state.ano = e.target.value; renderList(); });
  containerRef.querySelector('#f-tenant').addEventListener('change', (e) => { state.tenantId = e.target.value; renderList(); });
  containerRef.querySelector('#f-tipo').addEventListener('change', (e) => { state.tipo = e.target.value; renderList(); });
  containerRef.querySelector('#f-cancelados').addEventListener('change', (e) => { state.incluirCancelados = e.target.checked; renderList(); });
  let tProc = null;
  containerRef.querySelector('#f-procura').addEventListener('input', (e) => {
    clearTimeout(tProc);
    tProc = setTimeout(() => { state.procura = e.target.value.trim(); renderList(); }, 200);
  });
}

async function renderList() {
  // Não passamos 'ano' ao módulo (ele compara com === e falha quando 'ano'
  // está como número nuns recibos e string noutros). Filtramos aqui.
  const filters = {};
  if (state.tenantId) filters.tenantId = state.tenantId;
  if (state.tipo) filters.tipo = state.tipo;

  let list = await receipts.listar(filters);

  // Filtro por ano · "todos" mostra tudo; senão compara como STRING
  if (state.ano && state.ano !== 'todos') {
    list = list.filter(r => String(r.ano) === String(state.ano));
  }
  if (!state.incluirCancelados) {
    list = list.filter(r => !r.cancelado && r.tipo !== 'estorno');
  }

  // v2.28.11 · procura por nº, código de verificação, nome, fração/letra ou descrição.
  // Um código de verificação completo mostra o recibo mesmo cancelado (para confirmar recibos).
  if (state.procura) {
    const q = state.procura.toLowerCase();
    const pareceCodigo = /^ar24-/i.test(state.procura);
    const base = pareceCodigo ? await receipts.listar({}) : list;
    list = base.filter(r => {
      if (pareceCodigo) return codigoConfere(r, state.procura) || codigoVerificacao(r).toLowerCase().startsWith(q);
      const t = tenantsById[r.tenantId] || {};
      return [r.recibo_numero, codigoVerificacao(r), r.tenantName, r.fraction, letraFracao(r.fraction, t.letra), r.descricao, t.nif]
        .some(v => String(v || '').toLowerCase().includes(q));
    });
  }

  ultimaLista = list;  // guardar para exportação

  const totalEntradas = list.filter(r => r.valor_centimos > 0).reduce((s, r) => s + r.valor_centimos, 0);
  const totalSaidas = list.filter(r => r.valor_centimos < 0).reduce((s, r) => s + r.valor_centimos, 0);

  const summaryHtml = `
    <div class="list-summary">
      <div><span class="ls-lbl">Recibos</span> <span class="ls-val">${list.length}</span></div>
      <div><span class="ls-lbl">Total entradas</span> <span class="ls-val pos">${formatMoney(totalEntradas)}</span></div>
      ${totalSaidas < 0 ? `<div><span class="ls-lbl">Total estornos</span> <span class="ls-val neg">${formatMoney(totalSaidas)}</span></div>` : ''}
    </div>
  `;

  if (list.length === 0) {
    containerRef.querySelector('#receipts-list').innerHTML = summaryHtml + `
      <div class="placeholder">
        <h3>Sem recibos para estes filtros</h3>
        <p>Ajusta os filtros ou regista um novo pagamento.</p>
      </div>
    `;
    return;
  }

  const rowsHtml = list.map(r => buildRow(r)).join('');
  containerRef.querySelector('#receipts-list').innerHTML = summaryHtml + `<div class="movements">${rowsHtml}</div>`;

  // Bind click em cada linha
  containerRef.querySelectorAll('.mov[data-id]').forEach(el => {
    el.addEventListener('click', () => {
      modalDR.open(el.dataset.id, { onUpdate: () => renderList() });
    });
  });
}

function buildRow(r) {
  const isEstorno = r.tipo === 'estorno';
  const isReceb = r.tipo === 'recebimento';
  const isCancelled = r.cancelado;
  const meses = (r.mesReferencia || []).slice().sort();
  const mesesStr = meses.length === 1
    ? formatMonth(meses[0], true)
    : (meses.length > 1 ? `${formatMonth(meses[0], true)} → ${formatMonth(meses[meses.length-1], true)} (${meses.length})` : '—');

  const ic = isEstorno ? 'ic-payment-out' : 'ic-receipt';
  const sign = isEstorno ? 'out' : 'in';
  const cls = isCancelled ? 'mov cancelled' : 'mov';
  const valorCls = r.valor_centimos < 0 ? 'neg' : 'pos';

  if (isReceb) {
    return `
    <div class="${cls}" data-id="${r.id}">
      <div class="mov-ic ${sign}">${icon(ic, 'm-ic')}</div>
      <div class="mov-txt">
        <div class="mov-title">
          ${isCancelled ? '<span class="badge-cancelled">CANCELADO</span> ' : ''}
          RCB ${r.recibo_numero} · Recebimento
        </div>
        <div class="mov-meta">
          ${formatDate(r.data)}${r.tenantName && r.tenantName !== '—' ? ' · ' + r.tenantName : ''}
        </div>
        <div class="mov-desc">${r.descricao || ''}</div>
        ${dadosExtra(r)}
      </div>
      <div class="mov-val ${valorCls}">${formatMoney(r.valor_centimos)}</div>
    </div>
  `;
  }

  return `
    <div class="${cls}" data-id="${r.id}">
      <div class="mov-ic ${sign}">${icon(ic, 'm-ic')}</div>
      <div class="mov-txt">
        <div class="mov-title">
          ${isCancelled ? '<span class="badge-cancelled">CANCELADO</span> ' : ''}
          RCB ${r.recibo_numero} · ${fracaoComLetra(r)}
        </div>
        <div class="mov-meta">
          ${formatDate(r.data)} · ${escHtml(r.tenantName || '')} · ${mesesStr}${receipts.FORMAS_PAGAMENTO[r.formaPagamento] ? ` · ${receipts.FORMAS_PAGAMENTO[r.formaPagamento]}` : ''}
        </div>
        <div class="mov-desc">${escHtml(r.descricao || '')}</div>
        ${dadosExtra(r)}
      </div>
      <div class="mov-val ${valorCls}">${formatMoney(r.valor_centimos)}</div>
    </div>
  `;
}

function fracaoComLetra(r) {
  const t = tenantsById[r.tenantId] || {};
  const l = letraFracao(r.fraction, t.letra);
  return l ? `${l} · ${r.fraction || ''}` : (r.fraction || '');
}

/** v2.28.11 · restantes dados do recibo: tipo, NIF e código de verificação. */
function dadosExtra(r) {
  const t = tenantsById[r.tenantId] || {};
  const partes = [TIPO_TXT[r.tipo] || r.tipo];
  if (t.nif || r.pagadorNif) partes.push(`NIF ${t.nif || r.pagadorNif}`);
  return `<div class="mov-cod">${partes.join(' · ')} · <span class="cod">${codigoVerificacao(r)}</span></div>`;
}
