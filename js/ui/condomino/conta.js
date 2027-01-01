/**
 * Portal do Condómino · A Minha Conta
 *
 * Quota mensal · matriz pagamentos do ano (12 meses) · planos ativos do próprio
 * + dados de pagamento (IBAN do condomínio).
 */

import * as auth from '../../auth/local-auth.js';
import * as store from '../../store/local-store.js';
import * as router from '../router.js';
import * as receipts from '../../modules/receipts.js';
import * as quotasLedger from '../../modules/quotas-ledger.js';
import * as condominioInfo from '../../modules/condominio-info.js';

import * as recibosUI from './recibos.js';
import { formatMoney, currentMonthRef, monthsOfYear } from '../../utils/format.js';
import * as dialogo from '../dialogo.js';

const MES_NOMES = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];

let state = { ano: new Date().getFullYear().toString() };

export async function render(container) {
  const session = auth.getSession();
  const tenantId = session?.tenantId;
  if (!tenantId) {
    container.innerHTML = '<div class="placeholder"><p>Sessão inválida.</p></div>';
    return;
  }

  const tenant = await store.getDoc('tenants', tenantId);
  const cond = await condominioInfo.obter();
  const quotaMensal = tenant?.rentByYear?.[state.ano] || 0;
  const months = monthsOfYear(state.ano);
  const curr = currentMonthRef();
  const saldo = await receipts.saldoCondomino(tenantId);

  // Status de cada mês
  let totalAtraso = 0;
  const matriz = [];
  for (const m of months) {
    const quotaMensal = quotasLedger.quotaDoMes(tenant, m);   // v2.28
    const pago = await receipts.valorPagoNoMes(tenantId, m);
    const mesNum = parseInt(m.split('-')[1], 10);
    // v1.0.40 · estado com tolerância do dia 8
    const status = quotasLedger.estadoQuotaMref({
      pago_centimos: pago, quota_centimos: quotaMensal, mref: m,
    });
    matriz.push({ mes: m, mesNum, mesNome: MES_NOMES[mesNum - 1], pago, status });
    if (status === 'atraso')      totalAtraso += Math.max(0, quotaMensal - pago);
  }

  // Planos do próprio (com prestações pendentes)
  const planosOwn = await listarPlanosCondomino(tenantId);

  // v2.24 · separador ativo (Quotas | Recibos); "Os Meus Recibos" redireciona para aqui
  let tab = 'quotas';
  try { const t = sessionStorage.getItem('ar24:contaTab'); if (t) { tab = t; sessionStorage.removeItem('ar24:contaTab'); } } catch (e) { /* ignora */ }
  const pagas = matriz.filter(m => m.status === 'pago').length;
  // v03.03 · todos os anos com quotas registadas até ao ano atual (antes: só o ano escolhido e o anterior,
  // e depois de escolher 2026 já não se voltava a 2027)
  // Começa no ano anterior ao início da gestão na app (2025): antes disso a app não tem os pagamentos
  // e os meses apareceriam, sem razão, "em atraso".
  const anoAtual = new Date().getFullYear();
  let anoMin = 2025;
  try { const ini = (await store.getDoc('meta', 'config'))?.dataInicioGestao; if (ini) anoMin = Number(String(ini).slice(0, 4)) - 1; } catch (e) { /* fica 2025 */ }
  const anos = [];
  for (let a = anoAtual; a >= anoMin; a--) anos.push(String(a));
  if (!anos.includes(state.ano)) anos.push(state.ano);
  const anoOpts = anos.map(a => `<option value="${a}" ${a === state.ano ? 'selected' : ''}>${a}</option>`).join('');

  container.innerHTML = `
    <div class="app pt">
      <main class="main pt-main">
        <div class="pt-head">
          <button class="pt-back" id="back-home" aria-label="Voltar ao início">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>
          </button>
          <div>
            <h1 class="pt-h1">A minha conta</h1>
            <div class="pt-frac">${escapeHtml(tenant?.fraction || '')} · quota ${quotaTxt(tenant, state.ano, quotaMensal)}</div>
          </div>
        </div>

        <div class="pt-tabs" role="tablist">
          <button role="tab" class="pt-tab ${tab === 'quotas' ? 'on' : ''}" data-tab="quotas" aria-selected="${tab === 'quotas'}">Quotas</button>
          <button role="tab" class="pt-tab ${tab === 'recibos' ? 'on' : ''}" data-tab="recibos" aria-selected="${tab === 'recibos'}">Recibos</button>
        </div>

        <div id="tab-quotas" ${tab === 'quotas' ? '' : 'hidden'}>
          <section class="pt-card">
            <div class="pt-row">
              <select id="f-ano" class="pt-select" aria-label="Ano">${anoOpts}</select>
              <span class="pt-ok">${pagas} de 12 pagas</span>
            </div>
            <div class="pt-meses">${matriz.map(buildMesCell).join('')}</div>
            <div class="pt-legend">
              <span><i style="background:#059669"></i>Paga</span>
              <span><i style="background:#D97706"></i>Por pagar</span>
              <span><i style="background:#DC2626"></i>Em atraso</span>
            </div>
            ${totalAtraso > 0 ? `<div class="pt-alert">Tem <strong>${formatMoney(totalAtraso)}</strong> em atraso neste ano.</div>` : ''}
            ${saldo > 0 ? `<div class="pt-txt">Saldo a seu favor: <strong>${formatMoney(saldo)}</strong></div>` : ''}
          </section>

          ${planosOwn.map(p => buildPlanoCard(p)).join('')}

          ${cond?.iban ? `
          <section class="pt-card">
            <div class="pt-cap">Como pagar</div>
            <div class="pt-txt">Transferência bancária para o IBAN do condomínio. Na descrição escreva <strong>${escapeHtml(tenant?.fraction || '')} · ${MES_NOMES[parseInt(curr.split('-')[1], 10) - 1]} ${state.ano}</strong>.</div>
            <div class="pt-iban">
              <span><span class="pt-cap2">IBAN</span><span class="pt-iban-v">${escapeHtml(cond.iban)}</span></span>
              <button class="pt-btn" id="copy-iban">Copiar</button>
            </div>
            ${cond.email ? `<div class="pt-txt pt-muted">Dúvidas? <a href="mailto:${escapeHtml(cond.email)}">${escapeHtml(cond.email)}</a></div>` : ''}
          </section>` : ''}
        </div>

        <div id="tab-recibos" ${tab === 'recibos' ? '' : 'hidden'}>
          <div id="lista-recibos" class="pt-card"><div class="pt-muted">A carregar…</div></div>
        </div>
      </main>
    </div>
  `;

  container.querySelector('#back-home').addEventListener('click', () => router.navigate('condomino/home'));
  container.querySelector('#f-ano')?.addEventListener('change', (e) => { state.ano = e.target.value; render(container); });

  const listaEl = container.querySelector('#lista-recibos');
  let recibosCarregados = false;
  const carregarRecibos = async () => {
    if (recibosCarregados) return;
    recibosCarregados = true;
    try { await recibosUI.renderListaEm(listaEl, tenantId, 'todos'); }
    catch (e) { listaEl.innerHTML = `<div class="pt-alert">Erro a carregar recibos: ${escapeHtml(e.message || String(e))}</div>`; }
  };
  container.querySelectorAll('.pt-tab').forEach(b => b.addEventListener('click', () => {
    const t = b.dataset.tab;
    container.querySelectorAll('.pt-tab').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', String(x === b)); });
    container.querySelector('#tab-quotas').hidden = t !== 'quotas';
    container.querySelector('#tab-recibos').hidden = t !== 'recibos';
    if (t === 'recibos') carregarRecibos();
  }));
  if (tab === 'recibos') carregarRecibos();

  const ibanBtn = container.querySelector('#copy-iban');
  if (ibanBtn) {
    ibanBtn.addEventListener('click', () => {
      const txt = cond.iban.replace(/\s+/g, '');
      const ok = () => { ibanBtn.textContent = 'Copiado ✓'; setTimeout(() => { ibanBtn.textContent = 'Copiar'; }, 1800); };
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(txt).then(ok).catch(() => dialogo.pedir('Copie o IBAN:', cond.iban));
      else dialogo.pedir('Copie o IBAN:', cond.iban);
    });
  }
}

function buildMesCell(m) {
  const map = {
    pago:        { cls: 'pt-mes-pago',  txt: 'Paga' },
    a_pagamento: { cls: 'pt-mes-pend',  txt: 'Até dia 8' },
    atraso:      { cls: 'pt-mes-atraso', txt: 'Em atraso' },
    futuro:      { cls: 'pt-mes-fut',   txt: '' },
  };
  const cfg = map[m.status] || map.futuro;
  return `<div class="pt-mes ${cfg.cls}"><span class="pt-mes-n">${m.mesNome.slice(0, 3)}</span><span class="pt-mes-s">${cfg.txt}</span></div>`;
}

function buildPlanoCard(p) {
  const pct = p.progresso.percentagem;
  return `
    <section class="pt-card">
      <div class="pt-cap">${p.plano.tipo === 'acordo' ? 'Acordo de pagamento' : `Plano de pagamento · ${escapeHtml(p.plano.nome)}`}</div>
      ${p.plano.tipo === 'acordo' ? `<div class="pt-row"><span>Prestação mensal (soma-se à quota)</span><strong>${formatMoney(Math.floor((p.plano.valorTotal_centimos || 0) / (p.plano.numeroPrestacoes || 1)))}</strong></div>` : ''}
      <div class="pt-row"><span>Pago</span><strong>${p.progresso.pagas} de ${p.progresso.total} prestações</strong></div>
      <div class="pt-bar"><div style="width:${pct}%"></div></div>
      ${p.progresso.emAtraso > 0 ? `<div class="pt-alert">${p.progresso.emAtraso} prestação(ões) em atraso</div>` : ''}
    </section>
  `;
}

async function listarPlanosCondomino(tenantId) {
  // Procurar prestações deste tenant e agrupar por plano
  const prestacoes = await store.queryDocs('prestacoes', { tenantId });
  if (prestacoes.length === 0) return [];

  const planosIds = [...new Set(prestacoes.map(p => p.planoId))];
  const out = [];
  for (const pid of planosIds) {
    const plano = await store.getDoc('planos', pid);
    if (!plano || plano.estado !== 'ativo') continue;

    const minhas = prestacoes.filter(pr => pr.planoId === pid);
    const pagas = minhas.filter(pr => pr.estado === 'paga').length;
    const emAtraso = minhas.filter(pr => pr.estado === 'atraso').length;
    out.push({
      plano,
      progresso: {
        total: minhas.length,
        pagas,
        emAtraso,
        percentagem: minhas.length > 0 ? Math.round(pagas / minhas.length * 100) : 0
      }
    });
  }
  return out;
}

function escapeHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** "48,00 €/mês" ou "48,00 € → 52,00 €/mês desde abril" (v2.28). */
function quotaTxt(tenant, ano, atual) {
  const alt = quotasLedger.alteracaoQuota(tenant, ano);
  if (alt && alt.desdeMes > 1 && alt.anterior !== atual) {
    return `${formatMoney(alt.anterior)} → ${formatMoney(atual)}/mês desde ${MES_NOMES[alt.desdeMes - 1].toLowerCase()}`;
  }
  return `${formatMoney(atual)}/mês`;
}
