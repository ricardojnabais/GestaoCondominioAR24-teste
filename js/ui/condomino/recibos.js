/**
 * Portal do Condómino · Os Meus Recibos
 *
 * Lista de recibos do próprio condómino.
 * Filtro por ano. Clique abre detalhe (modal simples) com download PDF.
 */

import * as auth from '../../auth/local-auth.js';
import * as router from '../router.js';
import * as receipts from '../../modules/receipts.js';
import * as exportPdf from '../../modules/export-pdf.js';

import { formatMoney, formatDate, formatMonth, letraFracao } from '../../utils/format.js';
import { codigoVerificacao } from '../../utils/verificacao.js';

let state = { ano: 'todos' };
let containerRef = null;

export async function render(container) {
  // v2.24 · "Os Meus Recibos" passou a ser o separador Recibos de "A minha conta".
  try { sessionStorage.setItem('ar24:contaTab', 'recibos'); } catch (e) { /* ignora */ }
  return router.navigate('condomino/conta');
}

/** v2.24 · Lista de recibos dentro de outro ecrã (A minha conta › Recibos). */
export async function renderListaEm(el, tenantId, ano) {
  state.ano = ano || state.ano;
  return renderLista(tenantId, el);
}

async function renderLista(tenantId, alvo = null) {
  const listEl = alvo || containerRef.querySelector('#lista');
  // Buscar TODOS os recibos do condómino (sem filtrar por ano no módulo, que
  // compara com === e falha quando o campo 'ano' está como número nuns recibos
  // e como string noutros). Filtramos aqui, de forma robusta.
  let recs = (await receipts.listar({ tenantId }))
    .filter(r => !r.cancelado || r.estornoDe);  // mostra estornos, esconde cancelados puros

  // Filtro por ano · "todos" mostra tudo; caso contrário compara como STRING
  // (resolve 2026 número vs '2026' string nos recibos antigos).
  if (state.ano && state.ano !== 'todos') {
    recs = recs.filter(r => String(r.ano) === String(state.ano));
  }

  recs.sort((a, b) => (b.data || '').localeCompare(a.data || '') ||
                      (b.recibo_seq || 0) - (a.recibo_seq || 0));

  if (recs.length === 0) {
    listEl.innerHTML = `
      <div class="placeholder" style="text-align:center;padding:40px 20px">
        <div style="font-size:32px;margin-bottom:8px">📄</div>
        <p style="color:var(--text-muted)">${state.ano === 'todos' ? 'Ainda não há recibos seus.' : `Sem recibos em ${state.ano}.`}</p>
      </div>
    `;
    return;
  }

  listEl.innerHTML = `
    <div class="rec-cards">
      ${recs.map(r => buildCard(r)).join('')}
    </div>
  `;

  listEl.querySelectorAll('.rec-card').forEach(card => {
    card.addEventListener('click', () => abrirDetalhe(card.dataset.id));
  });
}

function buildCard(r) {
  const isEstorno = !!r.estornoDe;
  const cls = isEstorno ? 'rec-card-estorno' : 'rec-card';
  const tipo = r.tipo === 'quota' ? 'Quota'
              : r.tipo === 'prestacao' ? 'Prestação'
              : r.tipo === 'divida' ? 'Valores em dívida'
              : r.tipo === 'outro' ? 'Outro'
              : r.tipo;
  const meses = (r.mesReferencia || []).length;
  const mesesTxt = meses === 1 ? `1 mês` : meses > 0 ? `${meses} meses` : '';

  return `
    <div class="${cls}" data-id="${r.id}">
      <div class="rcc-head">
        <div class="rcc-num">${r.recibo_numero || ''}</div>
        <div class="rcc-data">${formatDate(r.data)}</div>
      </div>
      <div class="rcc-desc">${escapeHtml(r.descricao || tipo)}</div>
      <div class="rcc-meta">
        <span class="rcc-tipo">${tipo}${mesesTxt ? ' · ' + mesesTxt : ''}</span>
        <span class="rcc-val">${formatMoney(r.valor_centimos)}</span>
      </div>
      <div class="rcc-codrow" style="font-size:12px;color:#5B6B80;margin-top:4px">Código <span class="rcc-cod">${codigoVerificacao(r)}</span></div>
      ${isEstorno ? '<div class="rcc-badge">Estorno</div>' : ''}
    </div>
  `;
}

async function abrirDetalhe(reciboId) {
  const r = await (await import('../../store/local-store.js')).getDoc('receipts', reciboId);
  if (!r) return;

  const session = auth.getSession();
  if (r.tenantId !== session?.tenantId) {
    alert('Sem acesso a este recibo.');
    return;
  }

  // Modal simplificado · só visualização + download
  const modal = document.createElement('div');
  modal.className = 'modal-overlay';
  modal.innerHTML = `
    <div class="modal">
      <div class="modal-head">
        <h3>Recibo ${escapeHtml(r.recibo_numero || '')}</h3>
        <button class="btn-close" id="rc-close">✕</button>
      </div>
      <div class="modal-body">
        <div class="info-row"><span class="info-lbl">Nº do recibo</span><span class="info-val">${escapeHtml(r.recibo_numero || '')}</span></div>
        <div class="info-row"><span class="info-lbl">Código de verificação</span><span class="info-val rcc-cod">${codigoVerificacao(r)}</span></div>
        <div class="info-row"><span class="info-lbl">Data</span><span class="info-val">${formatDate(r.data)}</span></div>
        <div class="info-row"><span class="info-lbl">Recebido de</span><span class="info-val">${escapeHtml(r.tenantName || '')}</span></div>
        <div class="info-row"><span class="info-lbl">Fração</span><span class="info-val">${escapeHtml((letraFracao(r.fraction) ? letraFracao(r.fraction) + ' · ' : '') + (r.fraction || ''))}</span></div>
        <div class="info-row"><span class="info-lbl">Tipo de pagamento</span><span class="info-val">${({ quota: 'Pagamento de quota', prestacao: 'Pagamento de prestação', outro: 'Outro recebimento', recebimento: 'Recebimento', estorno: 'Estorno' })[r.tipo] || r.tipo}</span></div>
        <div class="info-row"><span class="info-lbl">Referente a</span><span class="info-val">${escapeHtml(r.descricao || '')}</span></div>
        ${(r.mesReferencia || []).length > 0 ? `<div class="info-row"><span class="info-lbl">Meses</span><span class="info-val">${r.mesReferencia.map(m => formatMonth(m)).join(', ')}</span></div>` : ''}
        <div class="info-row"><span class="info-lbl">Valor recebido</span><span class="info-val val-emph">${formatMoney(r.valor_centimos)}</span></div>
        ${r.excesso_centimos > 0 ? `<div class="info-row"><span class="info-lbl">Excesso (para saldo)</span><span class="info-val">${formatMoney(r.excesso_centimos)}</span></div>` : ''}
        ${r.saldoUsado_centimos > 0 ? `<div class="info-row"><span class="info-lbl">Saldo usado</span><span class="info-val">${formatMoney(r.saldoUsado_centimos)}</span></div>` : ''}
        ${r.estornoDe ? `<div class="info-card" style="background:var(--amber-light);margin-top:8px;font-size:12px">Este recibo é um estorno.</div>` : ''}
      </div>
      <div class="modal-actions">
        <button class="btn ghost" id="rc-cancel">Fechar</button>
        <button class="btn primary" id="rc-pdf">📄 Descarregar PDF</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  const close = () => modal.remove();
  modal.querySelector('#rc-close').addEventListener('click', close);
  modal.querySelector('#rc-cancel').addEventListener('click', close);
  modal.addEventListener('click', e => { if (e.target === modal) close(); });

  modal.querySelector('#rc-pdf').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '⏳ A gerar...';
    try {
      await exportPdf.gerarReciboPDF(r.id, session?.tenantName);
      btn.textContent = '✓ Descarregado';
      setTimeout(close, 1200);
    } catch (err) {
      alert('Erro: ' + err.message);
      btn.disabled = false;
      btn.textContent = '📄 Descarregar PDF';
    }
  });
}

function escapeHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
