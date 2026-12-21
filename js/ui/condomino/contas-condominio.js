/**
 * Portal do Condómino · Contas do Condomínio (Transparência)
 *
 * Visão agregada do condomínio para que cada condómino possa consultar:
 *  - Saldo bancário · Receitas/Despesas YTD
 *  - Donut de despesas por rúbrica
 *  - Resumo do orçamento aprovado do ano
 *  - Agregado de atrasos (X em Y, sem nomes)
 */

import * as exercicio from '../../modules/exercicio.js';
import * as router from '../router.js';
import * as resumoPublico from '../../modules/resumo-publico.js';
import * as dg from '../dash-graficos.js';
import * as motion from '../motion.js';
import { icon } from '../icons.js';
import { formatMoney } from '../../utils/format.js';
import * as seguros from '../../modules/seguros.js';
import * as segUI from '../seguro-ui.js';

let state = { ano: new Date().getFullYear().toString() };
let containerRef = null;

export async function render(container) {
  containerRef = container;
  const anoOpts = await exercicio.opcoesAnoHTML(state.ano, { desde: 2025 });  // v2.15 · anos dinâmicos
  container.innerHTML = `
    <div class="app">
      <header class="header">
        <div class="brand" id="brand">
          <div class="brand-mark">${icon('logo-mark', 'brand-mark-svg')}</div>
          <div class="brand-text">
            <div class="name">Portal do Condómino</div>
            <div class="sub">Av. Amália Rodrigues · 24</div>
          </div>
        </div>
        <div class="header-actions">
          <button class="btn-hamburger" id="hamburger"><span class="hl"></span><span class="hl"></span><span class="hl"></span></button>
        </div>
      </header>
      <main class="main main-wide main-dash">
        <div class="page-header">
          <div class="page-title">
            <button class="btn-home-circle" id="back-home">${icon('ic-home', 'btn-home-icon')}</button>
            <div>
              <div class="breadcrumb">Transparência · ${state.ano}</div>
              <h1>Contas do Condomínio</h1>
            </div>
            <div style="margin-left:auto">
              <select id="f-ano" class="ano-select">
                ${anoOpts}
              </select>
            </div>
          </div>
        </div>
        <div id="seg-cond"></div>
        <div id="body"></div>
      </main>
    </div>
  `;
  // v2.28.36 · seguro do condomínio (completo, com coberturas)
  seguros.lerCondominio().then(sc => {
    const el = container.querySelector('#seg-cond');
    if (el && sc) el.innerHTML = `<div class="info-card" style="margin-bottom:14px">${segUI.cartaoCondominio(sc)}</div>`;
  }).catch(() => {});

  await renderBody();

  container.querySelector('#brand').addEventListener('click', () => router.navigate('condomino/home'));
  container.querySelector('#back-home').addEventListener('click', () => router.navigate('condomino/home'));
  container.querySelector('#hamburger').addEventListener('click', () => router.navigate('condomino/home'));
  container.querySelector('#f-ano').addEventListener('change', e => {
    state.ano = e.target.value;
    renderBody();
  });
}

async function renderBody() {
  const bodyEl = containerRef.querySelector('#body');
  bodyEl.innerHTML = `<div class="placeholder"><p>A carregar...</p></div>`;

  // v2.26 · números calculados pela administração (acesso total) e publicados sem nomes.
  // Antes eram calculados aqui só com os dados que o condómino pode ler → saldo e receitas errados.
  let r = null;
  try { r = await resumoPublico.ler(state.ano); }
  catch (e) {
    bodyEl.innerHTML = `<div class="placeholder"><p>Não foi possível ler o resumo de ${state.ano}.<br><small style="color:var(--text-muted)">Detalhe técnico para a administração: ${String(e.message || e).replace(/</g, '&lt;')}</small></p></div>`;
    return;
  }
  if (!r) {
    bodyEl.innerHTML = `<div class="placeholder"><p>O resumo de ${state.ano} ainda não está disponível.<br>É atualizado sempre que a administração abre a app.</p></div>`;
    return;
  }
  const qm = r.quotasMes || { pagas: 0, total: 0, mesNome: '' };
  const pctMes = qm.total ? Math.round(qm.pagas / qm.total * 100) : 0;
  const atualizado = r.atualizadoEm ? new Date(r.atualizadoEm).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

  // v2.28.14 · mesmo painel da Análise do admin, só com números agregados (sem nomes).
  const recVenc = r.recebidoVencido_centimos;
  const espVenc = r.esperadoVencido_centimos;
  const temBase = recVenc != null && espVenc != null;
  const pctCob = temBase ? (espVenc > 0 ? Math.min(100, Math.round(recVenc / espVenc * 100)) : 100) : r.taxaCobranca;
  const receitas = r.orcamento?.receitas?.realizado ?? r.receitasYTD_centimos;
  const saldos = (r.saldoMensal || []).map(p => ({ mes: p.mes, valor_centimos: p.saldo_centimos }));
  const emAtraso = r.condominos?.emAtraso || 0;

  bodyEl.innerHTML = `
    <div class="info-card" style="background:var(--blue-50);border-color:var(--blue-tint);margin-bottom:14px">
      <p style="margin:0;font-size:12.5px;color:var(--text)">
        <strong>Transparência:</strong> estado das contas do condomínio em ${state.ano}, com os mesmos valores que a administração vê.
        Por privacidade, não são divulgados nomes · apenas números agregados. <span style="color:var(--text-muted)">Atualizado em ${atualizado}.</span>
      </p>
    </div>

    <div class="pc-top">
      <div class="dh-card">
        <span class="dh-lbl">Saldo bancário</span>
        <div class="dh-big">${formatMoney(r.saldoBancario_centimos)}</div>
        <div class="dh-sub">Conta à ordem · receitas ${dg.eur0(receitas)} · despesas ${dg.eur0(r.despesasYTD_centimos)} em ${state.ano}</div>
      </div>
      <div class="dh-card">
        <span class="dh-lbl">Cobrança ${state.ano}</span>
        <div class="dh-big">${pctCob}%</div>
        <div class="dh-sub">${temBase ? `${dg.eur0(recVenc)} recebidos de ${dg.eur0(espVenc)} já vencidos` : 'das quotas já vencidas'}</div>
        ${dg.medidor(temBase ? recVenc : pctCob, temBase ? (espVenc || 1) : 100, 0, { inverso: true })}
      </div>
    </div>

    <div class="dh-card dh-strip" style="margin-bottom:14px">
      <div><span class="dh-lbl">Frações</span>
        <div class="dh-num">${r.condominos?.emDia ?? 0} em dia</div>
        <div class="dh-mut">de ${r.condominos?.total ?? 0} frações</div></div>
      <div><span class="dh-lbl">Em atraso</span>
        <div class="dh-num ${emAtraso ? 'red' : ''}">${emAtraso ? `${emAtraso} fraç${emAtraso > 1 ? 'ões' : 'ão'}` : 'Ninguém'}</div>
        <div class="dh-mut">${r.totalEmAtraso_centimos > 0 ? formatMoney(r.totalEmAtraso_centimos) + ' em falta' : 'tudo em dia'}</div></div>
      <div><span class="dh-lbl">Quotas de ${qm.mesNome}</span>
        <div class="dh-num">${qm.pagas} / ${qm.total}</div>
        <div class="dh-mut">já pagas · ${pctMes}%</div></div>
    </div>

    <div class="da">
      <div class="da-col">
        ${dg.blocoExecucao(r.orcamento, state.ano, { recebido: receitas, despesas: r.despesasYTD_centimos })}
        ${dg.blocoRubricas(r.orcamento, r.execucao, r.despesasPorRubrica, state.ano)}
        ${dg.blocoCreditos(r.creditos, state.ano)}
      </div>
      <div class="da-col">
        ${dg.blocoMensal(r.mensal) || ''}
        ${dg.blocoSaldo(saldos, r.saldoBancario_centimos) || ''}
        ${!r.mensal ? '<div class="dh-card dh-mut">Os gráficos mensais aparecem quando a administração voltar a abrir a app.</div>' : ''}
      </div>
    </div>
  `;
  motion.animarGraficos(bodyEl);   // v2.28.44
}

