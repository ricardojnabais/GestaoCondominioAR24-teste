/**
 * Portal do Condómino · Home
 *
 * KPIs pessoais (saldo, situação YTD, próxima quota)
 * + tiles para: Recibos · A Minha Conta · Comunicações · Contas do Condomínio
 */

import * as auth from '../../auth/local-auth.js';
import * as store from '../../store/local-store.js';
import * as router from '../router.js';
import * as receipts from '../../modules/receipts.js';
import * as quotasLedger from '../../modules/quotas-ledger.js';
import * as emAberto from '../../modules/em-aberto.js';
import * as comunicacoes from '../../modules/comunicacoes.js';
import * as condominioInfo from '../../modules/condominio-info.js';

import { formatMoney, formatDate, currentMonthRef, monthsOfYear } from '../../utils/format.js';
import { escHtml } from '../../utils/html.js';
import * as motion from '../motion.js';
import * as gaugeOrc from '../gauge-orc.js';
import * as dg from '../dash-graficos.js';
import * as resumoPublico from '../../modules/resumo-publico.js';
import * as dialogo from '../dialogo.js';


export async function render(container) {
  const session = auth.getSession();
  const tenantName = session?.tenantName || '';
  const fraction = session?.fraction || '';
  const tenantId = session?.tenantId;
  if (!tenantId) {
    container.innerHTML = '<div class="placeholder"><p>Sessão inválida.</p></div>';
    return;
  }

  container.innerHTML = motion.esqueletoPortal();   // v2.28.43 · esqueleto enquanto os dados chegam
  const tenant = await store.getDoc('tenants', tenantId);
  const ano = new Date().getFullYear().toString();
  const quotaMensal = tenant?.rentByYear?.[ano] || 0;
  const naoLidas = await comunicacoes.contagemNaoLidasCondomino(tenantId);
  // v03.01 · resumo do prédio (números agregados publicados pela administração)
  let resumoAno = null;
  try { resumoAno = await resumoPublico.ler(ano); } catch (e) { /* ainda sem resumo publicado */ }

  // KPIs pessoais
  const saldo = await receipts.saldoCondomino(tenantId);
  const currMes = currentMonthRef();
  const meses = monthsOfYear(ano).filter(m => m <= currMes);
  const hoje = new Date();
  let totalAtraso = 0, totalAPagamento = 0;
  for (const m of meses) {
    const quotaMensal = quotasLedger.quotaDoMes(tenant, m);   // v2.28
    const pago = await receipts.valorPagoNoMes(tenantId, m);
    const estado = quotasLedger.estadoQuotaMref({
      pago_centimos: pago, quota_centimos: quotaMensal, mref: m, hoje,
    });
    if (estado === 'atraso')      totalAtraso += Math.max(0, quotaMensal - pago);
    if (estado === 'a_pagamento') totalAPagamento += Math.max(0, quotaMensal - pago);
  }
  // v2.15 · quotas em falta de anos anteriores (ex.: dezembro 2026 visto em janeiro 2027)
  try {
    const anteriores = await emAberto.dividasArrastadas(Number(ano));
    totalAtraso += anteriores
      .filter(d => d.tenantId === tenantId)
      .reduce((s, d) => s + (d.valor_centimos || 0), 0);
  } catch (e) { /* silencioso · não bloqueia o início */ }
  // ── v2.24 · Portal redesenhado (letra e botões grandes, menos escolhas) ──
  const cond = await condominioInfo.obter().catch(() => ({}));
  const iban = (cond?.iban || '').trim();

  // Último mês pago (para "Quotas pagas até …") e próximo pagamento
  let ultimoPago = null;
  for (const m of monthsOfYear(ano)) {
    const pago = await receipts.valorPagoNoMes(tenantId, m);
    const q = quotasLedger.quotaDoMes(tenant, m);
    if (q > 0 && pago >= q - 100) ultimoPago = m; else if (m <= currMes) break;
  }
  let proximo = null;
  for (const m of [...monthsOfYear(ano), ...monthsOfYear(String(Number(ano) + 1))]) {
    if (m < currMes) continue;
    const pago = await receipts.valorPagoNoMes(tenantId, m);
    const q = quotasLedger.quotaDoMes(tenant, m) || quotaMensal;
    if (q > 0 && pago < q - 100) { proximo = { mes: m, valor: q - pago }; break; }
  }

  // v03.01 · "A sua situação": meses do ano pagos (anel x/12) e último recibo
  let pagosAno = 0;
  for (const m of monthsOfYear(ano)) {
    const q = quotasLedger.quotaDoMes(tenant, m);
    if (q > 0 && (await receipts.valorPagoNoMes(tenantId, m)) >= q - 100) pagosAno++;
  }
  let ultimoRecibo = null;
  try { ultimoRecibo = (await receipts.listar({ tenantId })).find(r => !r.cancelado && r.estado !== 'cancelado' && (r.valor_centimos || 0) > 0) || null; } catch (e) { /* sem recibos */ }
  const anel = (n) => {
    const c = 2 * Math.PI * 22, f = Math.max(0, Math.min(12, n)) / 12;
    return `<svg viewBox="0 0 54 54" width="58" height="58" aria-hidden="true"><circle cx="27" cy="27" r="22" fill="none" stroke="currentColor" stroke-opacity=".18" stroke-width="6"/><circle cx="27" cy="27" r="22" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-dasharray="${(c * f).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 27 27)"/><text x="27" y="31" text-anchor="middle" font-size="12" font-weight="800" fill="currentColor" stroke="none">${n}/12</text></svg>`;
  };

  // v03.01 · valores em aberto publicados pela administração (mesma conta do admin: quotas,
  // dívidas de anos anteriores, planos e acordos). Sem publicação, fica a conta local das quotas.
  let publicado = null;
  try { publicado = await store.lerMeuEmAberto(ano); } catch (e) { /* ainda não publicado */ }
  const itensAberto = publicado?.itens || [];
  if (publicado) totalAtraso = publicado.total_centimos || 0;

  let estado;
  if (totalAtraso > 0) {
    estado = { cls: 'pt-status-red', icone: '!', titulo: `Tem ${formatMoney(totalAtraso)} em atraso`,
      sub: itensAberto.length > 1 || (itensAberto[0] && itensAberto[0].tipo !== 'quotas')
        ? `<ul class="pt-aberto">${itensAberto.map(i => `<li><span>${escapeHtml(i.descricao)}${i.detalhe ? ` <small>· ${escapeHtml(i.detalhe)}</small>` : ''}</span><b>${formatMoney(i.valor_centimos)}</b></li>`).join('')}</ul>`
        : 'Veja os meses em falta em "A minha conta".' };
  } else if (totalAPagamento > 0) {
    estado = { cls: 'pt-status-amber', icone: '€', titulo: 'Quota do mês por pagar',
      sub: `${formatMoney(totalAPagamento)} · pode pagar até dia 8.` };
  } else {
    estado = { cls: 'pt-status-green', icone: '✓', titulo: 'Está em dia',
      sub: ultimoPago ? `Quotas pagas até ${nomeMes(parseInt(ultimoPago.slice(5, 7), 10)).toLowerCase()} de ${ultimoPago.slice(0, 4)}` : 'Sem quotas em falta' };
  }

  // v03.01 · quota do ano ainda por aprovar em assembleia (igual à do ano anterior até lá)
  let quotaPendente = false;
  if (proximo) {
    const y = proximo.mes.slice(0, 4);
    const cfg = await store.getDoc('meta', 'config').catch(() => null);
    quotaPendente = !!cfg?.quotasProvisorias?.[y] || !tenant?.rentByYear?.[y];
  }
  const primeiroNome = (tenantName || '').split(' ')[0];
  const refPag = proximo ? `${fraction} · ${nomeMes(parseInt(proximo.mes.slice(5, 7), 10))} ${proximo.mes.slice(0, 4)}` : '';

  container.innerHTML = `
    <div class="app pt">
      <main class="main pt-main">
        <div class="pt-top">
          <div class="pt-who">
            <img class="pt-logo" src="assets/logo-mark-azul.png" alt="Condomínio AR24" width="56" height="56">
            <div>
            <div class="pt-hello">Olá,</div>
            <div class="pt-name">${escapeHtml(primeiroNome)}</div>
            <div class="pt-frac">${escapeHtml(fraction)}</div>
            </div>
          </div>
          <a class="v3-msg" data-route="condomino/comunicacoes" href="#" aria-label="Mensagens${naoLidas ? `, ${naoLidas} por ler` : ''}">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H8l-4 4z"/></svg>
            ${naoLidas ? `<b>${naoLidas > 9 ? '9+' : naoLidas}</b>` : ''}
          </a>
        </div>

        <section class="pt-card pt-w-quotas pt-quotas pt-quotas-${estado.cls.replace('pt-status-', '')}">   <!-- v03.01 · widget 1: as minhas quotas -->
          <div class="pt-status ${estado.cls}">
          <span class="pt-status-anel" title="${pagosAno} de 12 quotas de ${ano} pagas">${anel(pagosAno)}</span>
          <div>
            <div class="pt-cap" style="margin-bottom:2px">A sua situação · ${ano}</div>
            <div class="pt-status-t">${escHtml(estado.titulo)}</div>
            <div class="pt-status-s">${estado.sub}</div>
            ${ultimoRecibo ? `<a class="pt-status-rec" data-route="condomino/conta" href="#">Último recibo: n.º ${escHtml(ultimoRecibo.recibo_numero || ultimoRecibo.numero || '')} · ${formatDate(ultimoRecibo.data)} · ${formatMoney(ultimoRecibo.valor_centimos || 0)} ›</a>` : ''}
            ${saldo > 0 ? `<div class="pt-status-s">Tem ${formatMoney(saldo)} de saldo a seu favor.</div>` : ''}
          </div>
          </div>
          ${proximo ? `
          <div class="pt-prox">
          <div class="pt-cap">Próximo pagamento</div>
          <div class="pt-row"><span class="pt-strong">Quota de ${nomeMes(parseInt(proximo.mes.slice(5, 7), 10)).toLowerCase()}</span><span class="pt-big">${formatMoney(proximo.valor)}</span></div>
          ${quotaPendente ? `<div class="pt-pend">Valor igual ao de ${Number(proximo.mes.slice(0, 4)) - 1}, pendente de aprovação na assembleia de condóminos.</div>` : ''}
          <div class="pt-txt">Pagar até <strong>8 de ${nomeMes(parseInt(proximo.mes.slice(5, 7), 10)).toLowerCase()}</strong> por transferência:</div>
          <div class="pt-iban">
            <span><span class="pt-cap2">IBAN</span><span class="pt-iban-v">${escapeHtml(iban)}</span></span>
            <button class="pt-btn" id="copy-iban">Copiar</button>
          </div>
          <div class="pt-txt pt-muted">Na descrição da transferência escreva: <strong>${escapeHtml(refPag)}</strong></div>
          </div>` : ''}
        </section>


        ${resumoAno?.orcamento ? gaugeOrc.cartao(resumoAno.orcamento, resumoAno.execucao, ano, { classe: 'pt-card pt-w-orc', compacto: 'auto', rota: 'condomino/contas' }) : ''}

        ${resumoAno ? `
        <a class="pt-card pt-banco pt-w-banco" data-route="condomino/contas" href="#">
          <div class="pt-cap">Conta bancária do condomínio</div>
          <div class="pt-row"><span class="pt-big">${formatMoney(resumoAno.saldoBancario_centimos || 0)}</span><span class="pt-muted pt-mini">saldo atual</span></div>
          ${(resumoAno.saldoMensal || []).length > 1 ? dg.linhaSaldo(resumoAno.saldoMensal.map(p => ({ mes: p.mes, valor_centimos: p.saldo_centimos })), { largura: 520, altura: 120 }) : ''}
          <div class="pt-banco-rd">
            <span><small>Receitas ${ano}</small><b>${formatMoney(resumoAno.orcamento?.receitas?.realizado ?? resumoAno.receitasYTD_centimos ?? 0)}</b></span>
            <span><small>Despesas ${ano}</small><b>${formatMoney(resumoAno.despesasYTD_centimos || 0)}</b></span>
          </div>
          <span class="pt-link">Contas do prédio ›</span>
        </a>` : `
        <section class="pt-card"><div class="pt-cap">Contas do prédio</div><div class="pt-txt pt-muted">O resumo do prédio aparece quando a administração abrir a app.</div></section>`}

        <div class="pt-foot">Quota mensal ${formatMoney(quotaMensal)} · ${tenant?.permilage || 0}‰</div>
      </main>
    </div>
  `;

  motion.animarPainel(container.querySelector('.pt-main'));
  gaugeOrc.ativar(container);

  container.querySelector('#copy-iban')?.addEventListener('click', (e) => {
    const btn = e.currentTarget;
    const txt = iban.replace(/\s+/g, '');
    const ok = () => { btn.textContent = 'Copiado ✓'; setTimeout(() => { btn.textContent = 'Copiar'; }, 1800); };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(txt).then(ok).catch(() => dialogo.pedir('Copie o IBAN:', iban));
    else dialogo.pedir('Copie o IBAN:', iban);
  });

  container.querySelectorAll('[data-route]').forEach(el => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      router.navigate(el.dataset.route);
    });
  });

  // Banner subscrição push · adiado para v2.0 (com Firebase Cloud Messaging)
  // renderPushBanner(container, tenantId, tenantName).catch(e => console.warn('push banner:', e));
}



function nomeMes(m) {
  return ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'][m - 1];
}

function escapeHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
