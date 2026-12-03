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
import { renderExecucaoOrcamento } from '../admin/analise.js';
import * as charts from '../charts.js';
import { icon } from '../icons.js';
import { formatMoney } from '../../utils/format.js';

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
      <main class="main">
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
        <div id="body"></div>
      </main>
    </div>
  `;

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

  bodyEl.innerHTML = `
    <div class="info-card" style="background:var(--blue-50);border-color:var(--blue-tint);margin-bottom:14px">
      <p style="margin:0;font-size:12.5px;color:var(--text)">
        <strong>Transparência:</strong> estado das contas do condomínio em ${state.ano}, com os mesmos valores que a administração vê.
        Por privacidade, não são divulgados nomes · apenas números agregados. <span style="color:var(--text-muted)">Atualizado em ${atualizado}.</span>
      </p>
    </div>

    <div class="home-kpis">
      <div class="kpi-card kpi-primary">
        <div class="kpi-lbl">Saldo Bancário</div>
        <div class="kpi-val">${formatMoney(r.saldoBancario_centimos)}</div>
        <div class="kpi-sub">Conta à Ordem</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-lbl">Receitas ${state.ano}</div>
        <div class="kpi-val">${formatMoney(r.orcamento?.receitas?.realizado ?? r.receitasYTD_centimos)}</div>
        <div class="kpi-sub">quotas + outros</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-lbl">Despesas ${state.ano}</div>
        <div class="kpi-val">${formatMoney(r.despesasYTD_centimos)}</div>
        <div class="kpi-sub">pagas no ano</div>
      </div>
    </div>

    <div class="dashboard-section">
      <h3>Quotas de ${qm.mesNome}</h3>
      <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px">
        <span style="font-size:15px"><strong style="font-size:22px">${qm.pagas}</strong> de ${qm.total} frações já pagaram</span>
        <span style="font-weight:700;color:var(--gray-500)">${pctMes}%</span>
      </div>
      <div class="pt-bar"><div style="width:${pctMes}%"></div></div>
    </div>

    <div class="dashboard-section">
      <h3>Situação Geral dos Condóminos</h3>
      <div class="agreg-grid">
        <div class="agreg-item agreg-green">
          <div class="ai-num">${r.condominos.emDia}</div>
          <div class="ai-lbl">em dia</div>
        </div>
        <div class="agreg-item ${r.condominos.emAtraso > 0 ? 'agreg-red' : 'agreg-muted'}">
          <div class="ai-num">${r.condominos.emAtraso}</div>
          <div class="ai-lbl">em atraso</div>
        </div>
        <div class="agreg-item agreg-muted">
          <div class="ai-num">${r.condominos.total}</div>
          <div class="ai-lbl">frações</div>
        </div>
      </div>
      <p class="orc-help" style="margin-top:10px">
        ${r.totalEmAtraso_centimos > 0 ? `Valor total em falta: <strong>${formatMoney(r.totalEmAtraso_centimos)}</strong>. ` : '✓ Sem quotas em atraso. '}
        Taxa de cobrança: <strong>${r.taxaCobranca}%</strong>.
      </p>
    </div>

    <div class="dashboard-section">
      <h3>Despesas por Rúbrica</h3>
      ${(r.despesasPorRubrica || []).length > 0 ? charts.donutChartRubricas(r.despesasPorRubrica) : '<div class="chart-empty">Sem despesas registadas em ' + state.ano + '.</div>'}
    </div>

    ${r.orcamento && r.orcamento.estado === 'aprovado'
      ? renderExecucaoOrcamento(r.orcamento, r.execucao || [])
      : renderOrcamentoBlock(r.orcamento)}
  `;
}

function renderOrcamentoBlock(sumario) {
  if (!sumario || sumario.estado !== 'aprovado') {
    return `
      <div class="dashboard-section">
        <h3>Orçamento ${state.ano}</h3>
        <p class="orc-help">${sumario && sumario.estado === 'rascunho'
          ? 'Em preparação · aguarda aprovação em assembleia.'
          : 'Ainda não foi aprovado um orçamento para este ano.'}</p>
      </div>
    `;
  }

  const pctRec = sumario.receitas.pct;
  const pctDesp = sumario.despesas.pct;
  return `
    <div class="dashboard-section">
      <h3>Orçamento ${state.ano} · v${sumario.versao}</h3>
      <p class="orc-help">Aprovado em ${new Date(sumario.aprovadoEm).toLocaleDateString('pt-PT')}.</p>
      <div class="orc-exec-summary">
        <div class="orc-exec-card">
          <div class="oec-lbl">Receitas</div>
          <div class="oec-val">${formatMoney(sumario.receitas.realizado)}</div>
          <div class="oec-sub">de ${formatMoney(sumario.receitas.orcado)} orçados${pctRec !== null ? ` · ${pctRec}%` : ''}</div>
        </div>
        <div class="orc-exec-card">
          <div class="oec-lbl">Despesas</div>
          <div class="oec-val">${formatMoney(sumario.despesas.realizado)}</div>
          <div class="oec-sub">de ${formatMoney(sumario.despesas.orcado)} orçados${pctDesp !== null ? ` · ${pctDesp}%` : ''}</div>
        </div>
        <div class="orc-exec-card ${sumario.resultadoReal >= 0 ? 'oec-positive' : 'oec-negative'}">
          <div class="oec-lbl">Resultado YTD</div>
          <div class="oec-val">${formatMoney(sumario.resultadoReal)}</div>
          <div class="oec-sub">Esperado: ${formatMoney(sumario.resultadoEsperado)}</div>
        </div>
      </div>
    </div>
  `;
}
