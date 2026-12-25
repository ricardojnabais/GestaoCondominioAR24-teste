/**
 * Página: Acordos de pagamento · Admin · v2.28.31
 *
 * Um acordo junta as dívidas de um condómino (quotas de anos anteriores, dívidas
 * antigas, prestações de planos) e divide-as em N prestações mensais, que se somam
 * à quota do mês. Ver js/modules/acordos.js.
 */

import * as store from '../../store/local-store.js';
import * as router from '../router.js';
import * as auth from '../../auth/local-auth.js';
import * as acordos from '../../modules/acordos.js';
import { quotaDoMes } from '../../modules/contas-abertas.js';
import { icon } from '../icons.js';
import { formatMoney, currentMonthRef } from '../../utils/format.js';
import * as separadores from '../separadores.js';
import * as dialogo from '../dialogo.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const mesTxt = (mref) => { const [y, m] = mref.split('-'); return `${MES[Number(m) - 1]} ${y}`; };
function proximoMes() {
  const [y, m] = currentMonthRef().split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

let containerRef = null;
let state = { novo: false, cand: [], tenantId: '', sel: {}, meses: 6, inicio: proximoMes(), aberto: null };

export async function render(container) {
  containerRef = container;
  state = { novo: false, cand: [], tenantId: '', sel: {}, meses: 6, inicio: proximoMes(), aberto: null };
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
      <main class="main main-pc pc-acordos">
        <div class="page-header">
          <div class="page-title">
            <button class="btn-home-circle" id="back-home">${icon('ic-home', 'btn-home-icon')}</button>
            <div>
              <div class="breadcrumb">Recebimentos</div>
              <h1>Acordos de pagamento</h1>
            </div>
            <button class="btn primary" id="btn-novo" style="margin-left:auto">+ Novo acordo</button>
          </div>
        </div>
        <div id="ac-novo"></div>
        <div id="ac-lista"></div>
      </main>
    </div>`;
  separadores.montar(container, 'planos', 'admin/acordos');   // v03.01
  container.querySelector('#brand').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#back-home').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#btn-novo').addEventListener('click', abrirNovo);
  await desenharLista();
}

// ───────────────────────── lista ─────────────────────────
async function desenharLista() {
  const el = containerRef.querySelector('#ac-lista');
  const planos = (await store.listDocs('planos')).filter(p => p.tipo === 'acordo')
    .sort((a, b) => (a.estado === 'ativo' ? 0 : 1) - (b.estado === 'ativo' ? 0 : 1) || (b.criadoEm || 0) - (a.criadoEm || 0));
  if (!planos.length) {
    el.innerHTML = `<div class="placeholder"><h3>Sem acordos de pagamento</h3><p>Use "+ Novo acordo" para dividir as dívidas de anos anteriores de um condómino em prestações mensais, que se somam à quota.</p></div>`;
    return;
  }
  const prest = await store.listDocs('prestacoes');
  el.innerHTML = `<div class="ac-lista">${planos.map(p => {
    const minhas = prest.filter(x => x.planoId === p.id && x.estado !== 'cancelada').sort((a, b) => a.mesReferencia.localeCompare(b.mesReferencia));
    const pago = minhas.reduce((s, x) => s + (x.estado === 'paga' ? x.valor_centimos : (x.valorPago_centimos || 0)), 0);
    const pagas = minhas.filter(x => x.estado === 'paga').length;
    const atraso = minhas.filter(x => x.estado === 'em_atraso').length;
    const pct = p.valorTotal_centimos ? Math.round(pago / p.valorTotal_centimos * 100) : 0;
    const aberto = state.aberto === p.id;
    return `<div class="dh-card ac-card" data-id="${p.id}">
      <div class="row-sb"><div><b>${esc(p.distribuicao?.[p.tenantId]?.fraction || '')} · ${esc(p.distribuicao?.[p.tenantId]?.tenantName || '')}</b>
        <div class="dh-mut">${formatMoney(p.valorTotal_centimos)} em ${p.numeroPrestacoes} meses · ${mesTxt(p.dataInicio)} → ${mesTxt(p.dataPrevisaoFim)}</div></div>
        <span class="dg-chip ${p.estado === 'ativo' ? (atraso ? 'dg-chip-bad' : 'dg-chip-ok') : ''}">${p.estado === 'ativo' ? (atraso ? `${atraso} em atraso` : 'Ativo') : p.estado === 'cancelado' ? 'Cancelado' : 'Concluído'}</span></div>
      <div class="pp-bar" style="margin:8px 0 4px"><div class="pp-bar-fill" style="width:${pct}%"></div></div>
      <div class="row-sb dh-mut"><span>${pagas}/${minhas.length} prestações pagas</span><span><b>${formatMoney(pago)}</b> / ${formatMoney(p.valorTotal_centimos)}</span></div>
      ${aberto ? `<div class="ac-det">
        <div class="dh-lbl" style="margin-top:10px">Dívidas incluídas (cada pagamento é repartido proporcionalmente)</div>
        ${(p.itens || []).map(it => `<div class="da-atr"><span>${esc(it.descricao)}</span><span>${formatMoney(it.amortizado_centimos || 0)} / ${formatMoney(it.valor_centimos)}</span></div>`).join('')}
        <div class="dh-lbl" style="margin-top:10px">Prestações</div>
        ${minhas.map(x => `<div class="da-atr"><span>${x.numeroPrestacao}/${x.totalPrestacoes} · ${mesTxt(x.mesReferencia)}</span><span>${formatMoney(x.valor_centimos)} <span class="dg-chip ${x.estado === 'paga' ? 'dg-chip-ok' : x.estado === 'em_atraso' ? 'dg-chip-bad' : ''}">${x.estado === 'paga' ? 'paga' : x.estado === 'em_atraso' ? 'em atraso' : (x.valorPago_centimos ? `pago ${formatMoney(x.valorPago_centimos)}` : 'por pagar')}</span></span></div>`).join('')}
        ${p.estado === 'ativo' ? `<button class="btn danger" data-cancelar="${p.id}" style="margin-top:10px">Cancelar acordo</button>` : ''}
      </div>` : '<div class="dh-mut" style="margin-top:4px">Toque para ver o detalhe.</div>'}
    </div>`;
  }).join('')}</div>`;
  el.querySelectorAll('.ac-card').forEach(c => c.addEventListener('click', (e) => {
    if (e.target.closest('[data-cancelar]')) return;
    state.aberto = state.aberto === c.dataset.id ? null : c.dataset.id;
    desenharLista();
  }));
  el.querySelectorAll('[data-cancelar]').forEach(b => b.addEventListener('click', async () => {
    const motivo = await dialogo.pedir('Cancelar o acordo? As prestações por pagar são anuladas e as dívidas voltam a aparecer à parte, com o valor que ainda falta.\n\nMotivo (opcional):');
    if (motivo === null) return;
    try { await acordos.cancelar(b.dataset.cancelar, motivo, auth.getSession()?.operatorName); await desenharLista(); }
    catch (e) { await dialogo.avisar('Erro: ' + (e.message || e)); }
  }));
}

// ───────────────────────── novo acordo ─────────────────────────
async function abrirNovo() {
  state.novo = true;
  state.cand = await acordos.candidatos();
  state.tenantId = state.cand.length === 1 ? state.cand[0].tenantId : '';
  preSelecionar();
  desenharNovo();
  containerRef.querySelector('#ac-novo').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function preSelecionar() {
  state.sel = {};
  const c = state.cand.find(x => x.tenantId === state.tenantId);
  (c?.itens || []).forEach(it => { state.sel[it.id] = true; });
}

async function desenharNovo() {
  const el = containerRef.querySelector('#ac-novo');
  if (!state.novo) { el.innerHTML = ''; return; }
  if (!state.cand.length) {
    el.innerHTML = `<div class="dh-card"><b>Ninguém tem valores em atraso de anos anteriores.</b><div class="dh-mut">Só os condóminos com dívidas de anos anteriores podem ter um acordo de pagamento.</div>
      <button class="btn ghost" id="ac-fechar" style="margin-top:8px">Fechar</button></div>`;
    el.querySelector('#ac-fechar').addEventListener('click', () => { state.novo = false; desenharNovo(); });
    return;
  }
  const c = state.cand.find(x => x.tenantId === state.tenantId);
  const escolhidos = (c?.itens || []).filter(it => state.sel[it.id]);
  const total = escolhidos.reduce((s, it) => s + it.valor_centimos, 0);
  const n = Math.max(1, Math.min(60, parseInt(state.meses, 10) || 1));
  const parcelas = total > 0 ? acordos.calcularPrestacoes(total, n, state.inicio) : [];
  const tenant = c ? await store.getDoc('tenants', c.tenantId) : null;
  const quota = tenant ? quotaDoMes(tenant, state.inicio) || 0 : 0;

  el.innerHTML = `<div class="dh-card ac-novo">
    <div class="row-sb"><b>Novo acordo de pagamento</b><button class="btn ghost" id="ac-fechar">Fechar</button></div>
    <div class="field"><label>Condómino (só aparecem os que têm valores em atraso de anos anteriores)</label>
      <select id="ac-tenant"><option value="">— Escolher —</option>
        ${state.cand.map(x => `<option value="${x.tenantId}" ${x.tenantId === state.tenantId ? 'selected' : ''}>${esc(x.fraction)} · ${esc(x.tenantName)} — ${formatMoney(x.itens.reduce((s, i) => s + i.valor_centimos, 0))}</option>`).join('')}
      </select></div>
    ${c ? `
      <div class="dh-lbl">Dívidas a incluir</div>
      ${c.itens.map(it => `<label class="ac-item"><input type="checkbox" data-it="${it.id}" ${state.sel[it.id] ? 'checked' : ''}>
        <span>${esc(it.descricao)}${it.anterior ? '' : ' <span class="dh-mut">(ano corrente)</span>'}</span><b>${formatMoney(it.valor_centimos)}</b></label>`).join('')}
      <div class="da-atr ac-total"><span>Total do acordo</span><b>${formatMoney(total)}</b></div>
      <div class="field-row">
        <div class="field"><label>Tempo de pagamento (meses)</label><input type="number" id="ac-meses" min="1" max="60" value="${n}"></div>
        <div class="field"><label>Primeira prestação</label><input type="month" id="ac-inicio" value="${state.inicio}"></div>
      </div>
      ${parcelas.length ? `<div class="ac-prev">
        <div class="row-sb"><span>Prestação mensal do acordo</span><b>${formatMoney(parcelas[0].valor_centimos)}${parcelas[n - 1].valor_centimos !== parcelas[0].valor_centimos ? ` <span class="dh-mut">(última ${formatMoney(parcelas[n - 1].valor_centimos)})</span>` : ''}</b></div>
        ${quota ? `<div class="row-sb"><span>Quota mensal + acordo (${mesTxt(state.inicio)})</span><b>${formatMoney(quota)} + ${formatMoney(parcelas[0].valor_centimos)} = ${formatMoney(quota + parcelas[0].valor_centimos)}</b></div>` : ''}
        <div class="dh-mut">${mesTxt(parcelas[0].mref)} → ${mesTxt(parcelas[n - 1].mref)} · cada pagamento abate as dívidas de forma proporcional.</div>
      </div>` : ''}
      <div class="field"><label>Nota (opcional)</label><input type="text" id="ac-nota" placeholder="Ex.: acordado na assembleia de 22/01/2027"></div>
      <button class="btn primary" id="ac-criar" ${total > 0 ? '' : 'disabled'}>Criar acordo</button>` : ''}
  </div>`;

  el.querySelector('#ac-fechar').addEventListener('click', () => { state.novo = false; desenharNovo(); });
  el.querySelector('#ac-tenant').addEventListener('change', (e) => { state.tenantId = e.target.value; preSelecionar(); desenharNovo(); });
  el.querySelectorAll('[data-it]').forEach(cb => cb.addEventListener('change', () => { state.sel[cb.dataset.it] = cb.checked; desenharNovo(); }));
  el.querySelector('#ac-meses')?.addEventListener('change', (e) => { state.meses = e.target.value; desenharNovo(); });
  el.querySelector('#ac-inicio')?.addEventListener('change', (e) => { if (/^\d{4}-\d{2}$/.test(e.target.value)) { state.inicio = e.target.value; desenharNovo(); } });
  el.querySelector('#ac-criar')?.addEventListener('click', async (e) => {
    const b = e.currentTarget;
    if (!await dialogo.confirmar(`Criar acordo de ${formatMoney(total)} em ${n} prestações mensais de ${formatMoney(parcelas[0].valor_centimos)}, a partir de ${mesTxt(state.inicio)}?\n\nAs dívidas escolhidas deixam de aparecer à parte e passam a pagar-se pelo acordo.`)) return;
    b.disabled = true;
    try {
      await acordos.criar({ tenantId: c.tenantId, itens: escolhidos, numeroPrestacoes: n, inicio: state.inicio, nota: el.querySelector('#ac-nota').value }, auth.getSession()?.operatorName);
      state.novo = false;
      desenharNovo();
      await desenharLista();
    } catch (err) { await dialogo.avisar('Erro: ' + (err.message || err)); b.disabled = false; }
  });
}
