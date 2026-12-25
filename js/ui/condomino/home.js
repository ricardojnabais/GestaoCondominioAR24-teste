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
import * as reunioes from '../../modules/reunioes.js';
import * as seguros from '../../modules/seguros.js';
import * as segUI from '../seguro-ui.js';
import * as comunicacoes from '../../modules/comunicacoes.js';
import * as condominioInfo from '../../modules/condominio-info.js';

import { formatMoney, formatDate, currentMonthRef, monthsOfYear } from '../../utils/format.js';
import { escHtml } from '../../utils/html.js';
import * as motion from '../motion.js';
import * as gaugeOrc from '../gauge-orc.js';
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
  // v2.28.26 · assembleia publicada (convocatória / orçamento proposto / resultados)
  let asm = null;
  try { asm = await reunioes.lerPublico(); } catch (e) { /* sem assembleia */ }
  const asmVisivel = asm && (asm.convocatoria || asm.orcamento || asm.resultados || asm.ata);
  // v2.28.36 · seguros (do condomínio e da própria fração)
  let seguroCond = null;
  try { seguroCond = await seguros.lerCondominio(); } catch (e) { /* sem seguro registado */ }
  const meuSeguro = seguros.situacaoFracao(tenant);
  // v2.28.45 · orçamento cumprido (números agregados publicados pela administração)
  let resumoAno = null;
  try { resumoAno = await resumoPublico.ler(ano); } catch (e) { /* sem resumo publicado */ }
  const meuApolices = [...(tenant?.seguros || [])].sort((a, b) => (a.objeto === 'recheio') - (b.objeto === 'recheio'));
  const esc = (v) => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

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

  let estado;
  if (totalAtraso > 0) {
    estado = { cls: 'pt-status-red', icone: '!', titulo: `Tem ${formatMoney(totalAtraso)} em atraso`,
      sub: 'Veja os meses em falta em "A minha conta".' };
  } else if (totalAPagamento > 0) {
    estado = { cls: 'pt-status-amber', icone: '€', titulo: 'Quota do mês por pagar',
      sub: `${formatMoney(totalAPagamento)} · pode pagar até dia 8.` };
  } else {
    estado = { cls: 'pt-status-green', icone: '✓', titulo: 'Está em dia',
      sub: ultimoPago ? `Quotas pagas até ${nomeMes(parseInt(ultimoPago.slice(5, 7), 10)).toLowerCase()} de ${ultimoPago.slice(0, 4)}` : 'Sem quotas em falta' };
  }

  // Última mensagem
  let ultima = null;
  // v2.28.40 · no Início só aparecem mensagens por ler; as outras ficam no histórico
  try { ultima = (await comunicacoes.listarParaCondomino(tenantId)).find(c => comunicacoes.isNaoLidaPor(c, tenantId) && !comunicacoes.ehHistorico(c, tenantId)) || null; } catch (e) { /* sem mensagens */ }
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
          <button class="pt-btn-sm" id="logout-btn">Sair</button>
        </div>

        <section class="pt-card pt-status ${estado.cls}">
          <span class="pt-status-anel" title="${pagosAno} de 12 quotas de ${ano} pagas">${anel(pagosAno)}</span>
          <div>
            <div class="pt-cap" style="margin-bottom:2px">A sua situação · ${ano}</div>
            <div class="pt-status-t">${escHtml(estado.titulo)}</div>
            <div class="pt-status-s">${estado.sub}</div>
            ${saldo > 0 ? `<div class="pt-status-s">Tem ${formatMoney(saldo)} de saldo a seu favor.</div>` : ''}
          </div>
        </section>

        ${proximo ? `
        <section class="pt-card">
          <div class="pt-cap">Próximo pagamento</div>
          <div class="pt-row"><span class="pt-strong">Quota de ${nomeMes(parseInt(proximo.mes.slice(5, 7), 10)).toLowerCase()}</span><span class="pt-big">${formatMoney(proximo.valor)}</span></div>
          <div class="pt-txt">Pagar até <strong>8 de ${nomeMes(parseInt(proximo.mes.slice(5, 7), 10)).toLowerCase()}</strong> por transferência:</div>
          <div class="pt-iban">
            <span><span class="pt-cap2">IBAN</span><span class="pt-iban-v">${escapeHtml(iban)}</span></span>
            <button class="pt-btn" id="copy-iban">Copiar</button>
          </div>
          <div class="pt-txt pt-muted">Na descrição da transferência escreva: <strong>${escapeHtml(refPag)}</strong></div>
        </section>` : ''}

        ${ultimoRecibo ? `<a class="pt-card pt-msg" data-route="condomino/conta" href="#">
          <div class="pt-cap">Último recibo</div>
          <div class="pt-row"><span class="pt-strong">N.º ${escHtml(ultimoRecibo.recibo_numero || ultimoRecibo.numero || '')} · ${formatDate(ultimoRecibo.data)}</span><span class="pt-big">${formatMoney(ultimoRecibo.valor_centimos || 0)}</span></div>
          <span class="pt-link">Ver os meus recibos ›</span>
        </a>` : ''}

        ${resumoAno?.orcamento ? gaugeOrc.cartao(resumoAno.orcamento, resumoAno.execucao, ano, { classe: 'pt-card' }) : ''}

        ${asmVisivel ? `
        <a class="pt-card pt-msg" data-route="condomino/assembleia" href="#" style="border-color:#C7D2FE">
          <div class="pt-cap" style="color:#1E54C7">${asm.resultados ? 'Assembleia realizada' : 'Assembleia de condóminos'}</div>
          <div class="pt-strong">${formatDate(asm.data)} · ${escapeHtml(asm.hora || '')} · ${escapeHtml(asm.local || '')}</div>
          <div class="pt-txt">${asm.resultados ? 'Veja os resultados das votações' + (asm.ata ? ' e a ata' : '') + '.' : (asm.orcamento ? 'Ordem de trabalhos e orçamento proposto para ' + escapeHtml(asm.orcamento.ano) + '.' : 'Ordem de trabalhos.')}</div>
          <span class="pt-link">Ver ›</span>
        </a>` : ''}

        <section class="pt-card ${meuSeguro.estado !== 'ok' ? 'seg-aviso' : ''}">
          <div class="pt-cap">Seguros</div>
          <div class="seg-home">
            <a class="seg-home-l" data-route="condomino/contas" href="#">
              <span class="seg-home-k">Condomínio · partes comuns</span>
              ${seguroCond ? `<span class="seg-home-n">Apólice ${esc(seguroCond.apolice)}</span>
                <span class="seg-home-s">${esc(seguroCond.seguradora)}${seguroCond.validade ? ` · até ${seguros.formatarData(seguroCond.validade)}` : ''}</span>`
                : '<span class="seg-home-s">Ainda não registado pela administração</span>'}
              ${seguroCond ? segUI.chip(({ em_vigor: 'ok', a_expirar: 'a_expirar', expirada: 'expirado' })[seguros.estadoApolice(seguroCond)] || 'ok') : ''}
            </a>
            <a class="seg-home-l" data-route="condomino/dados" href="#">
              <span class="seg-home-k">A sua fração</span>
              ${meuApolices.length ? meuApolices.map(a => `<span class="seg-home-n">Apólice ${esc(a.apolice)}</span>
                <span class="seg-home-s">${esc(a.seguradora)} · ${esc(seguros.OBJETOS[a.objeto] || '')}${a.validade ? ` · até ${seguros.formatarData(a.validade)}` : ''}</span>`).join('')
                : '<span class="seg-home-n">Por indicar</span><span class="seg-home-s">Obrigatório por lei (art. 1429.º do Código Civil)</span>'}
              ${segUI.chip(meuSeguro.estado)}
            </a>
          </div>
          ${seguroCond?.telefoneSinistros ? `<a class="seg-tel" href="tel:${esc(String(seguroCond.telefoneSinistros).replace(/\s/g, ''))}">📞 Participar sinistro (condomínio): <b>${esc(seguroCond.telefoneSinistros)}</b></a>` : ''}
          <div class="pt-txt pt-muted" style="margin-top:8px"><a href="#" data-route="condomino/contas">Coberturas do condomínio ›</a> · <a href="#" data-route="condomino/dados">${meuApolices.length ? 'Gerir as minhas apólices ›' : 'Indicar a minha apólice ›'}</a></div>
        </section>

        <nav class="pt-tiles" aria-label="Menu">
          <a class="pt-tile pt-tile-primary" data-route="condomino/conta" href="#">
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M7 3h10v18l-5-3-5 3z"/></svg>
            <span class="pt-tile-t">A minha conta</span><span class="pt-tile-s">Quotas e recibos</span>
          </a>
          <a class="pt-tile" data-route="condomino/comunicacoes" href="#">
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16v12H4z"/><path d="m4 7 8 6 8-6"/></svg>
            ${naoLidas > 0 ? `<span class="pt-badge">${naoLidas}</span>` : ''}
            <span class="pt-tile-t">Mensagens</span><span class="pt-tile-s">${naoLidas > 0 ? `${naoLidas} por ler` : 'Falar com a administração'}</span>
          </a>
          <a class="pt-tile" data-route="condomino/contas" href="#">
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>
            <span class="pt-tile-t">Contas do prédio</span><span class="pt-tile-s">Saldo e despesas</span>
          </a>
          <a class="pt-tile" data-route="condomino/dados" href="#">
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>
            <span class="pt-tile-t">Os meus dados</span><span class="pt-tile-s">Contacto, seguro e palavra-passe</span>
          </a>
        </nav>

        ${ultima ? `
        <a class="pt-card pt-msg" data-route="condomino/comunicacoes" href="#">
          <div class="pt-cap">Mensagem nova</div>
          <div class="pt-strong">${escapeHtml(ultima.assunto || 'Mensagem')}</div>
          <div class="pt-txt">${escapeHtml(String(ultima.mensagem || '').slice(0, 140))}${String(ultima.mensagem || '').length > 140 ? '…' : ''}</div>
          <span class="pt-link">Ler mensagem ›</span>
        </a>` : `
        <a class="pt-card pt-msg pt-msg-vazia" data-route="condomino/comunicacoes" href="#">
          <div class="pt-cap">Mensagens</div>
          <div class="pt-txt">Sem mensagens novas.</div>
          <span class="pt-link">Ver histórico ›</span>
        </a>`}

        <div class="pt-foot">Quota mensal ${formatMoney(quotaMensal)} · ${tenant?.permilage || 0}‰</div>
      </main>
    </div>
  `;

  const doLogout = () => { auth.logout(); router.navigate('login'); };
  motion.animarPainel(container.querySelector('.pt-main'));
  gaugeOrc.ativar(container);
  container.querySelector('#logout-btn').addEventListener('click', doLogout);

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
