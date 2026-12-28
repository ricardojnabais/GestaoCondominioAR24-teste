/**
 * Modal: Registar Pagamento.
 *
 * Suporta dois tipos:
 *   - Quota Mensal · chips são meses do ano, esperado = quota mensal × meses
 *   - Prestação de Plano · escolhe plano, chips são prestações pendentes
 *
 * Em ambos: gestão de saldo a favor (excesso + saldoUsado).
 */

import * as store from '../store/local-store.js';
import * as receipts from '../modules/receipts.js';
import * as quotasLedger from '../modules/quotas-ledger.js';
import * as planos from '../modules/planos.js';
import * as prestacoes from '../modules/prestacoes.js';
import * as contasAbertas from '../modules/contas-abertas.js';
import { todayISO, formatMoney, parseMoney, formatMonth, monthsOfYear } from '../utils/format.js';
import { escHtml } from '../utils/html.js';
import * as dialogo from './dialogo.js';

let modalEl = null;
let tenants = [];
let planosAtivos = [];
let prestacoesAtuais = [];   // prestações listadas quando tipo=prestação
let onSuccessCallback = null;
// v03.01 · meses de quota escolhidos (podem ser de anos diferentes, ex.: dez 2026 + jan 2027)
let mesesQuotaSel = new Set();
let saldoTenantAtual = 0;
// v2.28.31 · valores em aberto do condómino (dívidas antigas, planos, acordo) e escolhas
let abertos = null;
let compSel = {};      // id → { on, valor, auto (valor sugerido, recalcula), manual (o admin mexeu na caixa) }

export async function open(opts = {}) {
  tenants = await store.listDocs('tenants');
  tenants.sort((a, b) => (a.fraction || '').localeCompare(b.fraction || ''));
  planosAtivos = await planos.listar({ estado: 'ativo' });
  // Atualizar atrasos para garantir frescura
  await prestacoes.atualizarEstadosAtraso();

  onSuccessCallback = opts.onSuccess || null;
  mesesQuotaSel = new Set();

  if (modalEl) modalEl.remove();
  modalEl = document.createElement('div');
  modalEl.className = 'modal-overlay';
  modalEl.innerHTML = buildHTML(opts);
  document.body.appendChild(modalEl);
  document.body.style.overflow = 'hidden';

  bindEvents();
  modalEl.querySelector('#rp-email-auto')?.addEventListener('change', e => { e.target.dataset.tocado = '1'; });
  await prepararEmailAuto();
  popularSeletorAno();
  await refreshSaldoCard();
  await refreshAbertos();
  await refreshChips();
  refreshComputation();
}

function popularSeletorAno() {
  const anoAtual = parseInt(todayISO().split('-')[0]);
  const opts = [];
  // Ano atual + 2 anos anteriores
  for (let y = anoAtual; y >= anoAtual - 2; y--) {
    opts.push(`<option value="${y}" ${y === anoAtual ? 'selected' : ''}>${y}${y < anoAtual ? ' (atrasado)' : ''}</option>`);
  }
  const sel = modalEl.querySelector('#rp-ano-quota');
  if (sel) sel.innerHTML = opts.join('');
}

export function close() {
  if (modalEl) { modalEl.remove(); modalEl = null; }
  document.body.style.overflow = '';
}

function buildHTML(opts) {
  const today = todayISO();
  const tenantOptions = tenants.map(t =>
    `<option value="${t.id}" ${t.id === opts.tenantId ? 'selected' : ''}>${t.fraction} · ${escHtml(t.name)}</option>`
  ).join('');

  const planoOptions = planosAtivos.map(p =>
    `<option value="${p.id}">${escHtml(p.nome)}</option>`
  ).join('');

  const temPlanos = planosAtivos.length > 0;

  return `
    <div class="modal modal-md">
      <div class="modal-head">
        <h2>Registar Pagamento</h2>
        <button class="modal-close" id="rp-close">×</button>
      </div>

      <div class="modal-body">
        <div class="field">
          <label>Condómino</label>
          <select id="rp-tenant">
            <option value="">— Escolher —</option>
            ${tenantOptions}
          </select>
        </div>

        <div id="rp-saldo-card" class="saldo-card" style="display:none">
          <div class="saldo-card-ic">€</div>
          <div class="saldo-card-info">
            <div class="saldo-card-lbl">Saldo a favor</div>
            <div class="saldo-card-val" id="rp-saldo-val">0,00 €</div>
          </div>
        </div>

        <div class="field-row">
          <div class="field">
            <label>Data do pagamento</label>
            <input type="date" id="rp-data" value="${today}">
          </div>
          <div class="field">
            <label>Tipo</label>
            <select id="rp-tipo">
              <option value="quota">Quota Mensal</option>
              <option value="prestacao" ${!temPlanos ? 'disabled' : ''}>${temPlanos ? 'Prestação de Plano' : 'Prestação · sem planos ativos'}</option>
            </select>
          </div>
        </div>

        <div class="field-row">
          <div class="field">
            <label>Forma de pagamento</label>
            <select id="rp-forma">
              <option value="transferencia">Transferência bancária</option>
              <option value="mbway">MB Way</option>
              <option value="numerario">Numerário</option>
              <option value="cheque">Cheque</option>
            </select>
          </div>
          <div class="field">
            <label>Referência <span class="hint" style="display:inline">(opcional)</span></label>
            <input type="text" id="rp-ref" maxlength="60" placeholder="ex.: descrição no extrato">
          </div>
        </div>

        <div class="field" id="rp-plano-wrap" style="display:none">
          <label>Plano de Pagamento</label>
          <select id="rp-plano">
            <option value="">— Escolher plano —</option>
            ${planoOptions}
          </select>
        </div>

        <div class="field" id="rp-ano-wrap">
          <label>Ano dos meses a cobrir</label>
          <select id="rp-ano-quota"></select>
          <div class="hint">Podes juntar meses de anos diferentes no mesmo recibo: escolhe o mês, muda o ano e escolhe o seguinte.</div>
        </div>

        <div class="field">
          <label id="rp-chips-label">Mês(es) Abrangidos · Clica para selecionar</label>
          <div class="chips-grid" id="rp-meses"></div>
          <div class="hint" id="rp-chips-hint">Selecciona vários para pagamentos semestrais ou anuais</div>
          <div class="rp-sel" id="rp-sel"></div>
        </div>

        <div class="field">
          <label>Valor Total Recebido</label>
          <input type="text" id="rp-valor" placeholder="0,00" inputmode="decimal">
        </div>

        <div id="rp-abertos" class="rp-abertos" style="display:none"></div>

        <div id="rp-usar-saldo-wrap" class="usar-saldo-wrap" style="display:none">
          <label class="checkbox-label">
            <input type="checkbox" id="rp-usar-saldo">
            <span>Usar saldo a favor (<strong id="rp-usar-saldo-val">0,00 €</strong>) para acertar</span>
          </label>
        </div>

        <div id="rp-distribuicao" class="distribuicao-panel" style="display:none">
          <div class="dp-title">Distribuição</div>
          <div id="rp-distribuicao-rows"></div>
          <div class="dp-totals">
            <div><span>Esperado</span> <strong id="rp-esperado">0,00 €</strong></div>
            <div><span>Inserido</span> <strong id="rp-inserido">0,00 €</strong></div>
            <div id="rp-saldo-aplicado-row" style="display:none">
              <span>+ Saldo aplicado</span> <strong id="rp-saldo-aplicado">0,00 €</strong>
            </div>
            <div class="dp-diff"><span>Diferença</span> <strong id="rp-diff">0,00 €</strong></div>
          </div>
          <div id="rp-aviso" class="dp-aviso" style="display:none"></div>
        </div>

        <label class="checkbox-label rp-email-auto" id="rp-email-wrap" style="display:none">
          <input type="checkbox" id="rp-email-auto" checked>
          <span id="rp-email-txt">Enviar email ao condómino ao emitir</span>
        </label>

        <div class="field">
          <label>Descrição (opcional)</label>
          <input type="text" id="rp-descricao" placeholder="(gerada automaticamente se vazio)">
        </div>
      </div>

      <div class="modal-foot">
        <button class="btn ghost" id="rp-cancel">Cancelar</button>
        <button class="btn primary" id="rp-submit">Emitir Recibo</button>
      </div>
    </div>
  `;
}

// v03.01 · email automático do recibo (só com modelo configurado e condómino com email)
let templateRecibo = false;   // v03.02 · envio automático ligado em Dados do condomínio
async function prepararEmailAuto() {
  try { templateRecibo = !!(await store.getDoc('meta', 'condominio'))?.emailReciboAutomatico; } catch (e) { templateRecibo = false; }
  atualizarCaixaEmail();
}
function atualizarCaixaEmail() {
  const wrap = modalEl?.querySelector('#rp-email-wrap');
  if (!wrap) return;
  const t = tenants.find(x => x.id === modalEl.querySelector('#rp-tenant').value);
  const email = (t?.email || '').trim();
  wrap.style.display = templateRecibo && t ? '' : 'none';
  const cb = modalEl.querySelector('#rp-email-auto');
  cb.disabled = !email; if (!email) cb.checked = false; else if (cb.dataset.tocado !== '1') cb.checked = true;
  modalEl.querySelector('#rp-email-txt').textContent = email ? `Enviar email ao condómino ao emitir (${email})` : 'Sem email registado · não é possível enviar';
}

function bindEvents() {
  modalEl.querySelector('#rp-close').addEventListener('click', close);
  modalEl.querySelector('#rp-cancel').addEventListener('click', close);
  modalEl.addEventListener('click', (e) => { if (e.target === modalEl) close(); });

  modalEl.querySelector('#rp-tenant').addEventListener('change', async () => {
    mesesQuotaSel = new Set();
    atualizarCaixaEmail();
    await refreshSaldoCard();
    await refreshAbertos();
    await refreshChips();
    refreshComputation();
  });
  modalEl.querySelector('#rp-tipo').addEventListener('change', async () => {
    const isPrest = modalEl.querySelector('#rp-tipo').value === 'prestacao';
    mesesQuotaSel = new Set();
    modalEl.querySelector('#rp-plano-wrap').style.display = isPrest ? 'block' : 'none';
    modalEl.querySelector('#rp-ano-wrap').style.display = isPrest ? 'none' : 'block';
    modalEl.querySelector('#rp-chips-label').textContent = isPrest
      ? 'Prestações Pendentes · Clica para selecionar'
      : 'Mês(es) Abrangidos · Clica para selecionar';
    modalEl.querySelector('#rp-chips-hint').textContent = isPrest
      ? 'Toca na prestação para a selecionar (fica azul). Podes selecionar várias.'
      : 'Selecciona vários para pagamentos semestrais ou anuais';
    await refreshChips();
    desenharAbertos();
    refreshComputation();
  });
  modalEl.querySelector('#rp-ano-quota').addEventListener('change', async () => {
    await refreshChips();
    refreshComputation();
  });
  modalEl.querySelector('#rp-plano').addEventListener('change', async () => {
    await refreshChips();
    refreshComputation();
  });

  modalEl.querySelector('#rp-valor').addEventListener('input', async () => { await refreshComputation(); if (resugerir()) { desenharAbertos(); refreshComputation(); } });
  modalEl.querySelector('#rp-usar-saldo').addEventListener('change', refreshComputation);
  modalEl.querySelector('#rp-submit').addEventListener('click', submit);
}

async function refreshSaldoCard() {
  const tenantId = modalEl.querySelector('#rp-tenant').value;
  const card = modalEl.querySelector('#rp-saldo-card');
  const usarWrap = modalEl.querySelector('#rp-usar-saldo-wrap');

  if (!tenantId) {
    saldoTenantAtual = 0;
    card.style.display = 'none';
    usarWrap.style.display = 'none';
    return;
  }

  saldoTenantAtual = await receipts.saldoCondomino(tenantId);

  if (saldoTenantAtual > 0) {
    modalEl.querySelector('#rp-saldo-val').textContent = formatMoney(saldoTenantAtual);
    modalEl.querySelector('#rp-usar-saldo-val').textContent = formatMoney(saldoTenantAtual);
    card.style.display = 'flex';
  } else {
    card.style.display = 'none';
    usarWrap.style.display = 'none';
  }
}

/**
 * Carregar chips consoante o tipo selecionado.
 * Para Quota: 12 meses do ano atual.
 * Para Prestação: prestações pendentes/atraso do condómino no plano.
 */
async function refreshChips() {
  const tenantId = modalEl.querySelector('#rp-tenant').value;
  const tipo = modalEl.querySelector('#rp-tipo').value;
  const grid = modalEl.querySelector('#rp-meses');
  prestacoesAtuais = [];

  if (tipo === 'quota') {
    const year = modalEl.querySelector('#rp-ano-quota')?.value || todayISO().split('-')[0];
    const months = monthsOfYear(year);
    grid.innerHTML = months.map(m =>
      `<button type="button" class="chip-month" data-kind="quota" data-month="${m}">
        ${formatMonth(m, true).split(' ')[0]}
      </button>`
    ).join('');
    bindChipsClick();

    // Marcar estado dos chips (pago/parcial)
    if (tenantId) {
      const tenant = tenants.find(t => t.id === tenantId);
      for (const chip of grid.querySelectorAll('.chip-month')) {
        const month = chip.dataset.month;
        const quotaMensal = quotasLedger.quotaDoMes(tenant, month);
        const pago = await receipts.valorPagoNoMes(tenantId, month);
        chip.classList.remove('disabled', 'partial');
        if (mesesQuotaSel.has(month)) chip.classList.add('selected');
        if (pago > 0 && pago >= quotaMensal) {
          chip.classList.add('disabled'); chip.classList.remove('selected'); mesesQuotaSel.delete(month);
          chip.title = `Já pago: ${formatMoney(pago)}`;
        } else if (pago > 0) {
          chip.classList.add('partial');
          chip.title = `Pago parcial: ${formatMoney(pago)} de ${formatMoney(quotaMensal)}`;
        }
      }
    }
  } else if (tipo === 'prestacao') {
    const planoId = modalEl.querySelector('#rp-plano').value;
    if (!planoId || !tenantId) {
      grid.innerHTML = `<div class="hint" style="grid-column:1/-1;padding:14px;text-align:center">Escolhe primeiro o plano e o condómino.</div>`;
      return;
    }
    const pend = await prestacoes.pendentesParaCondominoPlano(tenantId, planoId);
    prestacoesAtuais = pend;
    if (pend.length === 0) {
      grid.innerHTML = `<div class="hint" style="grid-column:1/-1;padding:14px;text-align:center">Não há prestações pendentes para este condómino neste plano.</div>`;
      return;
    }
    grid.innerHTML = pend.map(p => {
      const isAtraso = p.estado === 'em_atraso';
      const jaPago = p.valorPago_centimos || 0;
      const falta = prestacoes.emFalta(p);
      const parcial = jaPago > 0;
      const [y, m] = p.mesReferencia.split('-');
      const meses = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
      return `
        <button type="button" class="chip-month chip-prest ${isAtraso || parcial ? 'partial' : ''}" data-kind="prest" data-prest-id="${p.id}" data-month="${p.mesReferencia}" data-valor="${falta}" title="${isAtraso ? 'Em atraso · ' : ''}${parcial ? `Já pago ${formatMoney(jaPago)} de ${formatMoney(p.valor_centimos)} · ` : ''}Em falta ${formatMoney(falta)}">
          <div>${meses[parseInt(m, 10) - 1]} ${y.slice(2)}${parcial ? ' · parcial' : ''}</div>
          <div style="font-size:10.5px;opacity:.8">${formatMoney(falta, false)}</div>
        </button>
      `;
    }).join('');
    bindChipsClick();
  }
}

function bindChipsClick() {
  modalEl.querySelectorAll('.chip-month').forEach(chip => {
    chip.addEventListener('click', () => {
      if (chip.classList.contains('disabled')) return;
      chip.classList.toggle('selected');
      if (chip.dataset.kind === 'quota') {
        if (chip.classList.contains('selected')) mesesQuotaSel.add(chip.dataset.month); else mesesQuotaSel.delete(chip.dataset.month);
      }
      sugerirAcordo();
      refreshComputation().then(() => { if (resugerir()) { desenharAbertos(); refreshComputation(); } });
    });
  });
}

// ───────────── v2.28.31 · valores em aberto + pagamento combinado ─────────────
const fmtMes = (mref) => { const [y, m] = mref.split('-'); return `${['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'][Number(m) - 1]} ${y}`; };

async function refreshAbertos() {
  const tenantId = modalEl.querySelector('#rp-tenant').value;
  compSel = {};
  abertos = tenantId ? await contasAbertas.itensEmAberto(tenantId) : null;
  desenharAbertos();
}

function itensSelecionaveis() {
  return abertos ? [...abertos.dividas, ...abertos.planos] : [];
}

function desenharAbertos() {
  const box = modalEl.querySelector('#rp-abertos');
  const tipo = modalEl.querySelector('#rp-tipo').value;
  if (!abertos || tipo !== 'quota') { box.style.display = 'none'; return; }
  box.style.display = 'block';
  const q = abertos.quotas;
  const itens = itensSelecionaveis();
  if (!q.length && !itens.length) {
    box.innerHTML = `<div class="rp-ab-tit">Valores em aberto</div><div class="rp-ab-ok">✓ Sem valores em atraso</div>`;
    return;
  }
  const totalQ = q.reduce((s, x) => s + x.emFalta, 0);
  box.innerHTML = `
    <div class="rp-ab-tit row-sb"><span>Valores em aberto</span><b>${formatMoney(abertos.totalEmFalta)}</b></div>
    ${q.length ? `<div class="rp-ab-linha"><div><b>Quotas em atraso</b><div class="hint">${q.map(x => fmtMes(x.mref)).join(', ')} · selecione os meses acima</div></div><span>${formatMoney(totalQ)}</span></div>` : ''}
    ${itens.map(it => {
      const s = compSel[it.id] || {};
      const sub = it.tipo === 'divida' ? 'Dívida de anos anteriores'
        : it.acordo ? `Acordo de pagamento${it.vencido ? ` · em atraso ${formatMoney(it.vencido)}` : ''}${it.proxima ? ` · prestação de ${fmtMes(it.proxima.mref)}: ${formatMoney(it.proxima.valor)}` : ''}`
        : `Plano de pagamento${it.vencido ? ` · vencido ${formatMoney(it.vencido)}` : ' · sem prestações vencidas'}`;
      return `<div class="rp-ab-linha ${s.on ? 'on' : ''}">
        <label class="rp-ab-chk"><input type="checkbox" data-comp="${it.id}" ${s.on ? 'checked' : ''}>
          <div><b>${it.acordo ? 'Acordo de pagamento' : escHtml(it.descricao)}</b><div class="hint">${sub} · em falta ${formatMoney(it.emFalta)}</div></div></label>
        <input type="text" inputmode="decimal" class="rp-ab-val" data-comp-val="${it.id}" placeholder="0,00" value="${s.on && s.valor ? (s.valor / 100).toFixed(2).replace('.', ',') : ''}" ${s.on ? '' : 'disabled'}>
      </div>`;
    }).join('')}
    <div class="hint">Marque o que este pagamento também paga e indique o valor. Fica tudo no mesmo recibo, com o valor de cada parte.</div>`;
  box.querySelectorAll('[data-comp]').forEach(cb => cb.addEventListener('change', () => {
    const it = itensSelecionaveis().find(x => x.id === cb.dataset.comp);
    if (cb.checked) compSel[it.id] = { on: true, valor: valorSugerido(it), auto: true, manual: true };
    else compSel[it.id] = { on: false, valor: 0, auto: false, manual: true };
    desenharAbertos();
    refreshComputation();
  }));
  box.querySelectorAll('[data-comp-val]').forEach(inp => inp.addEventListener('input', () => {
    const it = itensSelecionaveis().find(x => x.id === inp.dataset.compVal);
    const v = Math.max(0, Math.min(parseMoney(inp.value) || 0, it.emFalta));
    compSel[it.id] = { on: true, valor: v, auto: false, manual: true };
    refreshComputation();
  }));
}


/** Valor sugerido ao marcar uma dívida: o que sobra do valor recebido (limitado ao que falta), senão o vencido. */
function valorSugerido(it) {
  const valor = parseMoney(modalEl.querySelector('#rp-valor').value) || 0;
  const outros = Object.entries(compSel).filter(([id, s]) => id !== it.id && s.on).reduce((s, [, x]) => s + (x.valor || 0), 0);
  const sobra = valor - (Number(modalEl.dataset.esperadoQuotas) || 0) - outros;
  if (sobra > 0) return Math.min(sobra, it.emFalta);
  return Math.min(it.vencido || it.proxima?.valor || it.emFalta, it.emFalta);
}

/** Recalcula os valores sugeridos (marcados mas não escritos à mão) quando muda o valor recebido ou os meses. */
function resugerir() {
  let mudou = false;
  for (const it of itensSelecionaveis()) {
    const s = compSel[it.id];
    if (!s?.on || !s.auto || !s.manual) continue;
    const v = valorSugerido(it);
    if (v !== s.valor) { s.valor = v; mudou = true; }
  }
  return mudou;
}

/** "Quota + acordo": ao escolher meses, junta a prestação do acordo desses meses (se o admin não mexeu). */
function sugerirAcordo() {
  const ac = abertos?.planos.find(p => p.acordo);
  if (!ac || compSel[ac.id]?.manual) return;
  const meses = getSelectedChips().map(c => c.dataset.month);
  const v = Math.min(ac.emFalta, meses.reduce((s, m) => s + (ac.porMes?.[m] || 0), 0));
  compSel[ac.id] = v > 0 ? { on: true, valor: v, manual: false } : { on: false, valor: 0, manual: false };
  desenharAbertos();
}

function componentesEscolhidos() {
  return itensSelecionaveis().filter(it => compSel[it.id]?.on && compSel[it.id].valor > 0).map(it => ({
    tipo: it.tipo, planoId: it.planoId || null, anoChave: it.anoChave || null,
    descricao: it.tipo === 'divida' ? `Amortização · ${escHtml(it.descricao)}` : it.acordo ? 'Acordo de pagamento' : `Amortização · ${escHtml(it.descricao)}`,
    valor_centimos: compSel[it.id].valor,
  }));
}

function getSelectedChips() {
  // v03.01 · nas quotas, a seleção guarda-se fora da grelha (sobrevive à mudança de ano)
  if (modalEl.querySelector('#rp-tipo')?.value === 'quota') {
    const meses = [...mesesQuotaSel].sort();
    const el = modalEl.querySelector('#rp-sel');
    if (el) el.textContent = meses.length && new Set(meses.map(m => m.slice(0, 4))).size > 1
      ? 'Neste recibo: ' + meses.map(m => fmtMes(m)).join(', ') : '';
    return meses.map(m => ({ dataset: { month: m } }));
  }
  return Array.from(modalEl.querySelectorAll('.chip-month.selected'));
}

async function refreshComputation() {
  const tenantId = modalEl.querySelector('#rp-tenant').value;
  const tipo = modalEl.querySelector('#rp-tipo').value;
  const selectedChips = getSelectedChips();
  const valor = parseMoney(modalEl.querySelector('#rp-valor').value) || 0;
  const usarSaldo = modalEl.querySelector('#rp-usar-saldo').checked;

  const panel = modalEl.querySelector('#rp-distribuicao');
  const submit = modalEl.querySelector('#rp-submit');
  const usarWrap = modalEl.querySelector('#rp-usar-saldo-wrap');

  const comps = tipo === 'quota' ? componentesEscolhidos() : [];
  if (!tenantId || (selectedChips.length === 0 && comps.length === 0)) {
    modalEl.dataset.esperadoQuotas = 0;
    panel.style.display = 'none';
    submit.disabled = false;
    usarWrap.style.display = 'none';
    return;
  }

  let esperado = 0;
  const rowsHtml = [];

  if (tipo === 'quota') {
    const tenant = tenants.find(t => t.id === tenantId);
    for (const chip of selectedChips) {
      const m = chip.dataset.month;
      const quotaMensal = quotasLedger.quotaDoMes(tenant, m);   // v2.28
      const jaPago = await receipts.valorPagoNoMes(tenantId, m);
      const emFalta = Math.max(0, quotaMensal - jaPago);
      esperado += emFalta;
      if (jaPago > 0) {
        rowsHtml.push(`
          <div class="dp-row dp-row-partial">
            <div class="dp-row-info">
              <div class="dp-month">${formatMonth(m)} <span class="dp-tag">parcial</span></div>
              <div class="dp-detail">Já pago ${formatMoney(jaPago)} de ${formatMoney(quotaMensal)}</div>
            </div>
            <strong>${formatMoney(emFalta)}</strong>
          </div>
        `);
      } else {
        rowsHtml.push(`
          <div class="dp-row">
            <span>${formatMonth(m)}</span>
            <strong>${formatMoney(quotaMensal)}</strong>
          </div>
        `);
      }
    }
  } else if (tipo === 'prestacao') {
    for (const chip of selectedChips) {
      const v = parseInt(chip.dataset.valor, 10) || 0; // em falta
      const m = chip.dataset.month;
      esperado += v;
      const prest = prestacoesAtuais.find(p => p.id === chip.dataset.prestId);
      const numLabel = prest ? `Prestação ${prest.numeroPrestacao}/${prest.totalPrestacoes}` : 'Prestação';
      const isAtraso = prest?.estado === 'em_atraso';
      const jaPago = prest?.valorPago_centimos || 0;
      rowsHtml.push(`
        <div class="dp-row ${isAtraso || jaPago > 0 ? 'dp-row-partial' : ''}">
          <div class="dp-row-info">
            <div class="dp-month">${formatMonth(m)} <span class="dp-tag" style="background:var(--primary)">${numLabel}</span>${isAtraso ? '<span class="dp-tag">em atraso</span>' : ''}</div>
            ${jaPago > 0 ? `<div class="dp-detail">Já pago ${formatMoney(jaPago)} de ${formatMoney(prest.valor_centimos)}</div>` : ''}
          </div>
          <strong>${formatMoney(v)}</strong>
        </div>
      `);
    }
  }

  modalEl.dataset.esperadoQuotas = esperado;
  for (const c of comps) {
    esperado += c.valor_centimos;
    rowsHtml.push(`<div class="dp-row"><span>${escHtml(c.descricao)}</span><strong>${formatMoney(c.valor_centimos)}</strong></div>`);
  }

  // Calcular saldoUsado / excesso
  let saldoUsado = 0;
  let excesso = 0;
  let diff = valor - esperado;
  if (diff > 0) {
    excesso = diff;
  } else if (diff < 0 && usarSaldo && saldoTenantAtual > 0) {
    saldoUsado = Math.min(saldoTenantAtual, -diff);
    diff = diff + saldoUsado;
  }

  if (saldoTenantAtual > 0 && valor < esperado) {
    usarWrap.style.display = 'block';
  } else {
    usarWrap.style.display = 'none';
  }

  modalEl.querySelector('#rp-distribuicao-rows').innerHTML = rowsHtml.join('');
  modalEl.querySelector('#rp-esperado').textContent = formatMoney(esperado);
  modalEl.querySelector('#rp-inserido').textContent = formatMoney(valor);

  const saldoRow = modalEl.querySelector('#rp-saldo-aplicado-row');
  if (saldoUsado > 0) {
    saldoRow.style.display = 'flex';
    modalEl.querySelector('#rp-saldo-aplicado').textContent = formatMoney(saldoUsado);
  } else {
    saldoRow.style.display = 'none';
  }

  const diffEl = modalEl.querySelector('#rp-diff');
  diffEl.textContent = formatMoney(diff);
  diffEl.className = diff === 0 ? 'ok' : (diff > 0 ? 'pos' : 'neg');

  const aviso = modalEl.querySelector('#rp-aviso');
  if (valor > 0) {
    aviso.style.display = 'block';
    if (diff === 0 && excesso === 0 && saldoUsado === 0) {
      aviso.className = 'dp-aviso ok';
      aviso.innerHTML = `✓ Valor confere com o esperado.`;
    } else if (diff === 0 && saldoUsado > 0) {
      aviso.className = 'dp-aviso ok';
      aviso.innerHTML = `✓ Acertado com ${formatMoney(saldoUsado)} de saldo. Saldo final: ${formatMoney(saldoTenantAtual - saldoUsado)}.`;
    } else if (excesso > 0) {
      aviso.className = 'dp-aviso warn';
      aviso.innerHTML = `⚠ Excesso de <strong>${formatMoney(excesso)}</strong> · disponível como saldo a favor. Saldo final: <strong>${formatMoney(saldoTenantAtual + excesso)}</strong>.`;
    } else if (diff < 0) {
      aviso.className = 'dp-aviso warn';
      aviso.innerHTML = `⚠ Valor em falta: <strong>${formatMoney(-diff)}</strong>.`;
    } else {
      aviso.style.display = 'none';
    }
  } else {
    aviso.style.display = 'none';
  }

  panel.style.display = 'block';
  submit.disabled = false;

  modalEl.dataset.excesso = excesso;
  modalEl.dataset.saldoUsado = saldoUsado;
}

async function submit() {
  const tenantId = modalEl.querySelector('#rp-tenant').value;
  const data = modalEl.querySelector('#rp-data').value;
  const tipo = modalEl.querySelector('#rp-tipo').value;
  const valor = parseMoney(modalEl.querySelector('#rp-valor').value);
  const descricao = modalEl.querySelector('#rp-descricao').value.trim();
  const formaPagamento = modalEl.querySelector('#rp-forma')?.value || 'transferencia';
  const referenciaPagamento = modalEl.querySelector('#rp-ref')?.value.trim().slice(0, 60) || '';

  const excesso = parseInt(modalEl.dataset.excesso || '0', 10);
  const saldoUsado = parseInt(modalEl.dataset.saldoUsado || '0', 10);

  const chips = getSelectedChips();

  // Validação com mensagem clara (em vez de botão inativo silencioso)
  if (!tenantId) return await dialogo.avisar('Falta escolher o condómino.');
  const comps = tipo === 'quota' ? componentesEscolhidos() : [];
  if (chips.length === 0 && comps.length === 0) {
    return await dialogo.avisar('Toca na prestação (ou mês) que queres pagar para a selecionar — fica azul quando selecionada — ou marca um valor em aberto. Só depois "Emitir Recibo".');
  }
  if (!valor || valor <= 0) return await dialogo.avisar('Indica o valor recebido.');

  let payload;

  if (tipo === 'quota') {
    const meses = chips.map(c => c.dataset.month).sort();
    payload = {
      tenantId, tipo: meses.length ? 'quota' : 'divida', data,
      mesReferencia: meses,
      componentes: comps,
      valor_centimos: valor,
      excesso_centimos: excesso,
      saldoUsado_centimos: saldoUsado,
      descricao: descricao || undefined
    };
  } else if (tipo === 'prestacao') {
    const planoId = modalEl.querySelector('#rp-plano').value;
    if (!planoId) return await dialogo.avisar('Falta escolher o plano.');
    const prestacoesIds = chips.map(c => c.dataset.prestId);
    const meses = chips.map(c => c.dataset.month).sort();
    payload = {
      tenantId, tipo: 'prestacao', data,
      planoId,
      prestacoesIds,
      mesReferencia: meses,
      valor_centimos: valor,
      excesso_centimos: excesso,
      saldoUsado_centimos: saldoUsado,
      descricao: descricao || undefined
    };
  }

  payload.formaPagamento = formaPagamento;
  if (referenciaPagamento) payload.referenciaPagamento = referenciaPagamento;

  // v03.01 · aviso de possível duplicado: mesmo condómino, mesmo valor, até 10 dias de distância
  try {
    const parecidos = await receipts.possiveisDuplicados(tenantId, valor, data);
    if (parecidos.length) {
      const r = parecidos[0];
      const ok = await dialogo.confirmar(`Já existe o recibo ${r.recibo_numero} de ${formatMoney(r.valor_centimos)} para ${r.fraction || 'esta fração'}, de ${r.data} (${r.descricao || ''}).\n\nÉ um pagamento diferente? Se for a mesma transferência, cancela.`, { ok: 'Sim, é outro pagamento', cancelar: 'Cancelar' });
      if (!ok) return;
    }
  } catch (e) { console.warn('[pagamento] verificação de duplicados:', e); }

  // v2.28.33 · evita recibos em duplicado (duplo clique / clique repetido enquanto grava)
  const btn = modalEl.querySelector('#rp-submit');
  if (btn.dataset.aEmitir) return;
  btn.dataset.aEmitir = '1'; btn.disabled = true; btn.textContent = 'A emitir…';
  try {
    const enviarEmail = !!(templateRecibo && modalEl.querySelector('#rp-email-auto')?.checked);
    const recibo = await receipts.emitir(payload);
    close();
    const tenant = tenants.find(t => t.id === tenantId);
    // v03.01 · email automático (o recibo já está emitido: uma falha aqui não o desfaz)
    let envio = null;
    if (enviarEmail) {
      try {
        const av = await import('../modules/avisos-atraso.js');
        const { assunto, corpo } = await textoEmailRecibo(recibo, tenant);
        envio = { ok: true, para: await av.enviarEmailRecibo(recibo, tenant, assunto, corpo) };
      } catch (e) { envio = { ok: false, erro: e?.message || String(e) }; }
    }
    await mostrarPosEmissao(recibo, tenant, { saldoUsado, excesso, envio });
    if (onSuccessCallback) onSuccessCallback(recibo);
  } catch (e) {
    await dialogo.avisar('Erro: ' + e.message);
    if (modalEl) { const b = modalEl.querySelector('#rp-submit'); delete b.dataset.aEmitir; b.disabled = false; b.textContent = 'Emitir Recibo'; }
  }
}

/** v03.02 · assunto e texto do email do recibo (o mesmo para o envio automático e para o botão manual). */
async function textoEmailRecibo(recibo, tenant) {
  const condominio = await store.getDoc('meta', 'condominio') || {};
  const template = condominio?.templateEmailRecibo || templateEmailDefault();
  const forma = receipts.FORMAS_PAGAMENTO[recibo.formaPagamento] || '';
  const [y, m, d] = String(recibo.data || '').split('-');
  const corpo = template
    .replace(/{forma}/g, forma)
    .replace(/{nome}/g, recibo.tenantName || tenant?.name || '')
    .replace(/{fraction}/g, recibo.fraction || tenant?.fraction || '')
    .replace(/{numero}/g, recibo.recibo_numero || '')
    .replace(/{valor}/g, formatMoney(recibo.valor_centimos))
    .replace(/{descricao}/g, recibo.descricao || '')
    .replace(/{data}/g, d ? `${d}/${m}/${y}` : '')
    .replace(/{condominio}/g, condominio.nome || 'Condomínio AR24')
    .replace(/{morada}/g, condominio.morada || 'Av. Amália Rodrigues, 24')
    .replace(/{iban}/g, condominio.iban || '— IBAN não definido —')
    .replace(/{email_condominio}/g, condominio.email || '');
  const assunto = `Recibo ${recibo.recibo_numero} · ${condominio.nome || 'Condomínio AR24'}`;
  return { assunto, corpo };
}

async function mostrarPosEmissao(recibo, tenant, info) {
  const { assunto, corpo } = await textoEmailRecibo(recibo, tenant);
  const email = tenant?.email || '';

  let extra = '';
  if (info.saldoUsado > 0) extra += `<div class="post-info">Saldo usado: ${formatMoney(info.saldoUsado)}</div>`;
  if (info.excesso > 0) extra += `<div class="post-info">Excesso · saldo a favor: ${formatMoney(info.excesso)}</div>`;

  const dlg = document.createElement('div');
  dlg.className = 'modal-overlay';
  dlg.innerHTML = `
    <div class="modal">
      <div class="modal-head">
        <h3>✓ Recibo Emitido</h3>
        <button class="btn-close" id="pe-close">✕</button>
      </div>
      <div class="modal-body">
        <div class="post-success">
          <div class="post-num">${recibo.recibo_numero}</div>
          <div class="post-val">${formatMoney(recibo.valor_centimos)}</div>
        </div>
        ${extra}
        <div class="post-info">O recibo já aparece na conta do condómino no portal.</div>
        ${info.envio?.ok ? `<div class="post-info post-ok">✓ Email enviado para ${escHtml(info.envio.para)}.</div>` : ''}
        ${info.envio && !info.envio.ok ? `<div class="post-info post-erro">O email não foi enviado: ${escHtml(info.envio.erro)}. Pode usar o botão abaixo.</div>` : ''}
        <div class="post-info" id="pe-nota"></div>
        <div class="post-actions" style="margin-top:18px;display:flex;gap:10px;flex-wrap:wrap">
          <button class="btn" id="pe-pdf">📄 Ver PDF</button>
          <button class="btn ${info.envio?.ok ? '' : 'primary'}" id="pe-email" ${!email ? 'disabled title="O condómino não tem email registado"' : ''}>${info.envio?.ok ? '📧 Abrir no meu email (com PDF)' : '📧 Enviar por email (com PDF)'}</button>
          <button class="btn ghost" id="pe-ok">Fechar</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(dlg);
  const close = () => dlg.remove();
  dlg.querySelector('#pe-close').addEventListener('click', close);
  dlg.querySelector('#pe-ok').addEventListener('click', close);
  dlg.querySelector('#pe-pdf').addEventListener('click', async () => {
    const { gerarReciboPDF } = await import('../modules/export-pdf.js');
    const { getSession } = await import('../auth/local-auth.js');
    const session = getSession();
    await gerarReciboPDF(recibo.id, session?.operatorName || '');
  });
  if (email) {
    dlg.querySelector('#pe-email').addEventListener('click', async () => {
      // v03.01 · um só passo: descarrega o PDF do recibo e abre o email já preenchido (anexar o PDF descarregado)
      try {
        const { gerarReciboPDF } = await import('../modules/export-pdf.js');
        const { getSession } = await import('../auth/local-auth.js');
        await gerarReciboPDF(recibo.id, getSession()?.operatorName || '');
      } catch (e) { console.warn('[recibo] PDF:', e); }
      const nota = dlg.querySelector('#pe-nota'); if (nota) nota.textContent = 'O PDF foi descarregado: anexe-o ao email que abriu.';
      const mailto = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(corpo)}`;
      window.location.href = mailto;
    });
  }
}

function templateEmailDefault() {
  return `Caro(a) {nome},

Foi emitido o recibo n.º {numero}, referente a {descricao}, no valor de {valor}, emitido a {data}.
Pode ver e descarregar o recibo em PDF na app do condomínio, em Conta.

Para sua referência:
• Fração: {fraction}
• Condomínio: {condominio}

Para pagamentos por transferência bancária, utilize:
• IBAN: {iban}
• Titular: {condominio}
• Referência: indicar a fração ({fraction}) e o mês de referência

Em caso de dúvida, contacte a administração através de {email_condominio}.

Com os melhores cumprimentos,
A Administração
{condominio}
{morada}`;
}
