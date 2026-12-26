/**
 * Página: Quotas · Admin
 *
 * Matriz de quotas:
 *   Linhas:   10 condóminos
 *   Colunas:  12 meses do ano
 *   Células:  valor pago vs valor esperado (com codificação de cores)
 *
 * Esta tabela é INTEIRAMENTE DERIVADA da coleção receipts (não armazenada).
 * Cada célula soma os recibos válidos onde esse mês aparece em mesReferencia,
 * dividindo proporcionalmente quando o recibo cobre múltiplos meses.
 */

import * as emAberto from '../../modules/em-aberto.js';
import * as exercicio from '../../modules/exercicio.js';
import * as store from '../../store/local-store.js';
import * as receipts from '../../modules/receipts.js';
import * as quotasLedger from '../../modules/quotas-ledger.js';
import * as router from '../router.js';
import * as modalRP from '../modal-registar-pagamento.js';
import { icon } from '../icons.js';
import { formatMoney, monthsOfYear, currentMonthRef } from '../../utils/format.js';
import { escHtml } from '../../utils/html.js';
import * as dialogo from '../dialogo.js';

let state = {
  ano: new Date().getFullYear().toString()
};

const MESES_SHORT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun',
                     'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

let containerRef = null;

export async function render(container) {
  containerRef = container;

  const anoOpts = await exercicio.opcoesAnoHTML(state.ano);  // v2.15 · anos dinâmicos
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
      <main class="main main-wide">
        <div class="page-header">
          <div class="page-title">
            <button class="btn-home-circle" id="back-home">${icon('ic-home', 'btn-home-icon')}</button>
            <div>
              <div class="breadcrumb">Estado dos Pagamentos</div>
              <h1>Quotas</h1>
            </div>
            <button class="btn primary" id="btn-new" style="margin-left:auto">
              <span>+ Pagamento</span>
            </button>
          </div>
        </div>

        <div class="filters">
          <div class="filter-group">
            <label>Ano</label>
            <select id="f-ano">
              ${anoOpts}
            </select>
          </div>
          <div class="filter-group filter-legend">
            <span class="legend-item"><span class="dot ok"></span> Pago</span>
            <span class="legend-item"><span class="dot due"></span> A pagamento</span>
            <span class="legend-item"><span class="dot late"></span> Em atraso</span>
            <span class="legend-item"><span class="dot idle"></span> A vencer</span>
          </div>
          <style>
            .q-cell.due { background: rgba(59,130,246,.12); color: #1d4ed8; }
            .legend-item .dot.due { background: rgba(59,130,246,.25); border: 1px solid #1d4ed8; }
            .q-clickable { position: relative; }
            .q-clickable:hover { outline: 2px solid #b3402f; outline-offset: -2px; }
            .q-clickable:hover::after { content: '✕'; position: absolute; top: 1px; right: 2px; font-size: 9px; color: #b3402f; }
          </style>
        </div>

        <div id="quotas-aviso"></div>
        <div id="quotas-table"></div>
      </main>
    </div>
  `;

  await renderTable();

  container.querySelector('#brand').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#back-home').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#hamburger').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#f-ano').addEventListener('change', (e) => {
    state.ano = e.target.value;
    renderTable();
  });
  container.querySelector('#btn-new').addEventListener('click', () => {
    modalRP.open({ onSuccess: () => renderTable() });
  });
}

async function renderTable() {
  const ano = state.ano;
  // v2.28 · aviso de quotas provisórias (até a assembleia aprovar o orçamento)
  const avisoEl = document.querySelector('#quotas-aviso');
  if (avisoEl) {
    const prov = await exercicio.quotasSaoProvisorias(ano).catch(() => false);
    avisoEl.innerHTML = prov
      ? `<div class="q-aviso-prov">Quotas de ${ano} <strong>pendentes de aprovação na assembleia</strong>: até lá ficam iguais às de ${Number(ano) - 1}. Ao aprovar o orçamento, escolhes se a quota nova é retroativa a janeiro ou só a partir de um mês.</div>`
      : '';
  }
  const months = monthsOfYear(ano);
  const currentMonth = currentMonthRef();

  const tenants = await store.listDocs('tenants');
  tenants.sort((a, b) => (a.fraction || '').localeCompare(b.fraction || ''));

  // Calcular células
  const rows = [];
  let totalSaldosGlobal = 0;

  for (const t of tenants) {
    const cells = [];
    let totalPago = 0;
    let totalEsperado = 0;

    for (const m of months) {
      const quotaMensal = quotasLedger.quotaDoMes(t, m);   // v2.28
      const pago = await receipts.valorPagoNoMes(t.id, m);
      const isPast = m <= currentMonth;
      totalPago += pago;
      if (isPast) totalEsperado += quotaMensal;

      // v1.0.40 · estado com tolerância do dia 8 (pago / a_pagamento / atraso / futuro)
      const estado = quotasLedger.estadoQuotaMref({
        pago_centimos: pago, quota_centimos: quotaMensal, mref: m,
      });
      const mapaCls = { pago: 'ok', a_pagamento: 'due', atraso: 'late', futuro: 'idle' };
      const cls = 'q-cell ' + (mapaCls[estado] || 'idle');
      cells.push({ pago, quotaMensal, cls, m, isPast, estado });
    }

    // Saldo a favor (excesso − saldoUsado)
    const saldoFavor = await receipts.saldoCondomino(t.id);
    totalSaldosGlobal += saldoFavor;

    rows.push({ tenant: t, cells, totalPago, totalEsperado, saldoFavor });
  }

  // Totais por mês
  const monthTotals = months.map((_, i) =>
    rows.reduce((sum, r) => sum + r.cells[i].pago, 0)
  );
  const monthExpected = months.map((m, i) =>
    rows.reduce((sum, r) => sum + (m <= currentMonth ? r.cells[i].quotaMensal : 0), 0)
  );

  // Render
  const headHtml = `
    <thead>
      <tr>
        <th class="sticky-col">Fração / Condómino</th>
        ${months.map((m, i) => {
          const cls = m === currentMonth ? 'curr' : (m > currentMonth ? 'future' : '');
          return `<th class="${cls}">${MESES_SHORT[i]}</th>`;
        }).join('')}
        <th class="num total-col">Total</th>
        <th class="num saldo-col">Saldo</th>
      </tr>
    </thead>
  `;

  const bodyHtml = rows.map(r => `
    <tr>
      <td class="sticky-col">
        <div class="q-row-tenant">
          <div class="q-frac">${r.tenant.fraction}</div>
          <div class="q-name">${escHtml(r.tenant.name)}</div>
          <div class="q-quota">${quotaLabel(r.tenant, ano)} · ${r.tenant.permilage}‰</div>
        </div>
      </td>
      ${r.cells.map(c => `
        <td class="${c.cls}${c.pago > 0 ? ' q-clickable' : ''}" title="${c.pago > 0 ? 'Clicar para eliminar este pagamento' : formatMoney(c.pago) + ' de ' + formatMoney(c.quotaMensal)}"
            ${c.pago > 0 ? `data-elim-tenant="${r.tenant.id}" data-elim-mes="${c.m}" data-elim-nome="${escapeAttr(r.tenant.name)}" data-elim-pago="${c.pago}"` : ''}>
          ${c.pago > 0 ? `<span class="cell-val">${formatMoney(c.pago, false)}</span>` : ''}
        </td>
      `).join('')}
      <td class="num total-col">
        <strong>${formatMoney(r.totalPago)}</strong>
        ${r.totalPago < r.totalEsperado ? `<div class="missing">−${formatMoney(r.totalEsperado - r.totalPago)}</div>` : ''}
      </td>
      <td class="num saldo-col ${r.saldoFavor > 0 ? 'has-saldo' : ''}">
        ${r.saldoFavor > 0 ? `<strong>+${formatMoney(r.saldoFavor)}</strong>` : '—'}
      </td>
    </tr>
  `).join('');

  const footHtml = `
    <tfoot>
      <tr>
        <td class="sticky-col"><strong>TOTAL</strong></td>
        ${monthTotals.map((tot) => `
          <td class="num"><strong>${tot > 0 ? formatMoney(tot, false) : '—'}</strong></td>
        `).join('')}
        <td class="num total-col">
          <strong>${formatMoney(monthTotals.reduce((a, b) => a + b, 0))}</strong>
        </td>
        <td class="num saldo-col">
          ${totalSaldosGlobal > 0 ? `<strong>+${formatMoney(totalSaldosGlobal)}</strong>` : '—'}
        </td>
      </tr>
    </tfoot>
  `;

  const html = `
    ${await renderDividasArrastadas(ano)}
    <div class="quotas-summary">
      <div class="qs-stat">
        <div class="qs-lbl">Recebido YTD</div>
        <div class="qs-val pos">${formatMoney(monthTotals.reduce((a, b) => a + b, 0))}</div>
      </div>
      <div class="qs-stat">
        <div class="qs-lbl">Esperado YTD</div>
        <div class="qs-val">${formatMoney(monthExpected.reduce((a, b) => a + b, 0))}</div>
      </div>
      <div class="qs-stat">
        <div class="qs-lbl">Em falta</div>
        <div class="qs-val ${monthExpected.reduce((a, b) => a + b, 0) - monthTotals.reduce((a, b) => a + b, 0) > 0 ? 'neg' : 'pos'}">
          ${formatMoney(monthExpected.reduce((a, b) => a + b, 0) - monthTotals.reduce((a, b) => a + b, 0))}
        </div>
      </div>
      <div class="qs-stat">
        <div class="qs-lbl">Saldos a favor</div>
        <div class="qs-val ${totalSaldosGlobal > 0 ? 'pos' : ''}">${formatMoney(totalSaldosGlobal)}</div>
      </div>
    </div>
    <div class="table-wrap quotas-table-wrap">
      <table class="quotas-table">${headHtml}<tbody>${bodyHtml}</tbody>${footHtml}</table>
    </div>
  `;
  containerRef.querySelector('#quotas-table').innerHTML = html;

  // Ligar clique nas células com pagamento → eliminar
  containerRef.querySelectorAll('.q-clickable').forEach(cell => {
    cell.style.cursor = 'pointer';
    cell.addEventListener('click', () => eliminarPagamento({
      tenantId: cell.dataset.elimTenant,
      mes: cell.dataset.elimMes,
      nome: cell.dataset.elimNome,
      pago: parseInt(cell.dataset.elimPago, 10) || 0,
    }));
  });
}

/**
 * Elimina um pagamento de quota da matriz: remove do ledger (mês volta a em
 * aberto) e, se houver um recibo simples de 1 mês a cobrir, oferece cancelá-lo.
 */
async function eliminarPagamento({ tenantId, mes, nome, pago }) {
  const [ano, mm] = mes.split('-');
  const nomesMes = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  const mesNome = `${nomesMes[parseInt(mm,10)-1]} ${ano}`;

  if (!await dialogo.confirmar(`Eliminar o pagamento de ${formatMoney(pago)} de ${nome} em ${mesNome}?\n\nO mês volta a ficar EM ABERTO na conta corrente.`)) return;

  // v2.15 · anos com ledger (2026+) e exercício aberto. Anos anteriores a 2026
  // são derivados dos recibos · aí cancela-se o recibo na página Recibos.
  if (!quotasLedger.anoTemLedger(ano)) {
    await dialogo.avisar(`Só é possível eliminar pagamentos de ${quotasLedger.ANO_LEDGER_MIN} em diante por aqui.\nPara anos anteriores, cancela o recibo correspondente na página Recibos.`);
    return;
  }
  if (await exercicio.isFechado(ano)) {
    await dialogo.avisar(`O exercício ${ano} está fechado (só consulta).\nPara corrigir, reabre-o em Fecho de Exercício.`);
    return;
  }

  // v2.28.33 · Primeiro os RECIBOS que cobrem este mês: cancelá-los (com estorno) é o que
  // repõe tudo certo — o registo das quotas, o saldo a favor e as outras dívidas pagas no
  // mesmo recibo. Antes limpava-se só o registo e o recibo ficava válido (saldo errado).
  let doMes = [];
  try {
    doMes = (await receipts.listar({ tenantId })).filter(r =>
      !r.cancelado && !r.estornoDe && r.tipo === 'quota' &&
      Array.isArray(r.mesReferencia) && r.mesReferencia.includes(mes));
  } catch (e) { doMes = []; }

  const cancelados = [];
  for (const r of doMes) {
    const outrosMeses = r.mesReferencia.filter(m => m !== mes);
    const extra = [
      outrosMeses.length ? `\n• Também volta a abrir: ${outrosMeses.join(', ')}` : '',
      r.componentesTotal_centimos > 0 ? `\n• Também anula o que pagou de outras dívidas (${formatMoney(r.componentesTotal_centimos)})` : '',
      r.excesso_centimos > 0 ? `\n• Retira o saldo a favor criado por este recibo (${formatMoney(r.excesso_centimos)})` : '',
    ].join('');
    if (await dialogo.confirmar(`Cancelar o recibo ${r.recibo_numero} (${formatMoney(r.valor_centimos)}, ${r.descricao || ''})?\n\nÉ criado um recibo de estorno e o recibo fica registado como cancelado.${extra}`)) {
      try { await receipts.cancelar(r.id, `Pagamento eliminado · ${mesNome}`); cancelados.push(r.recibo_numero); }
      catch (e) { await dialogo.avisar(`Falhou cancelar o recibo ${r.recibo_numero}: ` + (e?.message || e)); }
    }
  }

  // O que ainda ficar no registo deste mês sem recibo (dados importados) limpa-se à parte
  const resto = await receipts.valorPagoNoMes(tenantId, mes).catch(() => 0);
  if (resto > 0) {
    const semRecibo = doMes.length === 0;
    if (semRecibo || await dialogo.confirmar(`Ainda fica ${formatMoney(resto)} registado em ${mesNome}${cancelados.length ? '' : ' (não cancelou nenhum recibo)'}.\n\nLimpar também esse valor do registo de quotas?${doMes.length > cancelados.length ? '\n\nAtenção: há recibos deste mês que continuam válidos.' : ''}`)) {
      try { await quotasLedger.reverterPagamento(tenantId, [mes], null); }
      catch (e) { await dialogo.avisar('Erro ao limpar o registo: ' + (e?.message || e)); }
    }
  }
  if (cancelados.length) await dialogo.avisar(`✓ ${mesNome} está agora em aberto. Recibo(s) cancelado(s) com estorno: ${cancelados.join(', ')}.`);

  renderTable();
}

function escapeAttr(s) {
  return String(s ?? '').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

async function renderDividasArrastadas(ano) {
  // v2.15 · explícitas (meta.config) + calculadas dos ledgers de anos anteriores
  const itens = await emAberto.dividasArrastadas(Number(ano));
  if (!itens.length) return '';

  const total = itens.reduce((s, d) => s + (d.valor_centimos || 0), 0);

  return `
    <div class="divida-arrastada-banner">
      <div class="dab-head">
        <span class="dab-icon">⚠</span>
        <span class="dab-title">Dívidas arrastadas de anos anteriores</span>
        <span class="dab-total">${formatMoney(total)}</span>
      </div>
      <div class="dab-list">
        ${itens.map(d => `
          <div class="dab-item">
            <span class="dab-tenant">${d.fraction} · ${escHtml(d.tenantName)}</span>
            <span class="dab-origem">${d.origem}${d.detalhe ? ' · ' + d.detalhe : ''}</span>
            <span class="dab-valor neg">${formatMoney(d.valor_centimos)}</span>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}


/** "48,00 €/mês" ou, com alteração a meio do ano, "48,00 € → 52,00 €/mês (abr)". */
function quotaLabel(t, ano) {
  const atual = t.rentByYear?.[ano] || 0;
  const alt = quotasLedger.alteracaoQuota(t, ano);
  if (alt && alt.desdeMes > 1 && alt.anterior !== atual) {
    return `${formatMoney(alt.anterior)} → ${formatMoney(atual)}/mês (${MESES_SHORT[alt.desdeMes - 1].toLowerCase()})`;
  }
  return `${formatMoney(atual)}/mês`;
}
