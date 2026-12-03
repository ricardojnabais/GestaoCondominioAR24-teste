/**
 * Página: Análise · Admin
 * Dashboard com KPIs, gráficos, top atrasos, estado dos planos.
 * Botão de export Excel anual.
 */

import * as exercicio from '../../modules/exercicio.js';
import * as analise from '../../modules/analise.js';
import * as orcamento from '../../modules/orcamento.js';
import * as exportExcel from '../../modules/export-excel.js';
import * as router from '../router.js';
import * as dg from '../dash-graficos.js';
import { icon } from '../icons.js';
import { formatMoney } from '../../utils/format.js';

let state = { ano: new Date().getFullYear().toString() };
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
      <main class="main main-wide main-dash">
        <div class="page-header">
          <div class="page-title">
            <button class="btn-home-circle" id="back-home">${icon('ic-home', 'btn-home-icon')}</button>
            <div>
              <div class="breadcrumb">Visão Consolidada · ${state.ano}</div>
              <h1>Análise</h1>
            </div>
            <div style="margin-left:auto;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
              <select id="f-ano" class="ano-select">
                ${anoOpts}
              </select>
              <button class="btn primary" id="btn-excel">Exportar Excel</button>
            </div>
          </div>
        </div>

        <div id="dashboard"></div>
      </main>
    </div>
  `;

  await renderDashboard();

  container.querySelector('#brand').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#back-home').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#hamburger').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#f-ano').addEventListener('change', (e) => {
    state.ano = e.target.value;
    renderDashboard();
  });
  container.querySelector('#btn-excel').addEventListener('click', async () => {
    const btn = container.querySelector('#btn-excel');
    btn.disabled = true;
    btn.textContent = 'A gerar...';
    try {
      await exportExcel.exportarAno(state.ano);
      btn.textContent = '✓ Descarregado';
      setTimeout(() => {
        btn.textContent = 'Exportar Excel';
        btn.disabled = false;
      }, 2000);
    } catch (e) {
      alert('Erro a gerar Excel: ' + e.message);
      btn.textContent = 'Exportar Excel';
      btn.disabled = false;
    }
  });
}

async function renderDashboard() {
  // v2.22 · correções de dados pontuais também ao abrir a Análise (antes só no Início)
  try {
    const { correrPendentes } = await import('../../modules/migracoes.js');
    const { avisarMigracao } = await import('./home.js');
    const op = (await import('../../auth/local-auth.js')).getSession()?.operatorName;
    for (const f of await correrPendentes(op)) avisarMigracao(f);
  } catch (e) { console.warn('[analise] migrações:', e); }
  // v2.26 · manter o resumo do portal dos condóminos igual ao que o admin vê
  import('../../modules/resumo-publico.js').then(m => m.publicar(state.ano)).catch(e => console.warn('[analise] resumo público:', e));

  const dashEl = containerRef.querySelector('#dashboard');
  dashEl.innerHTML = `<div class="placeholder"><p>A calcular indicadores...</p></div>`;

  const [kpis, mensais, despRubricas, evolSaldo, atrasos, planos, orcSumario, orcExecucao] = await Promise.all([
    analise.kpisYTD(state.ano),
    analise.movimentosMensais(state.ano),
    analise.despesasPorRubrica(state.ano),
    analise.evolucaoSaldo(state.ano),
    analise.topAtrasos(state.ano, 5),
    analise.estadoPlanos(),
    orcamento.execucaoSumario(state.ano),
    orcamento.execucaoPorRubrica(state.ano)
  ]);

  // v2.28.13 · painel novo (aprovado no canvas). Sem donut nem KPIs repetidos:
  // execução com marca "esperado até hoje", rubricas com estado, saídas por mês, saldo.
  const marca = dg.pctAnoDecorrido(state.ano);
  const orcOk = orcSumario && orcSumario.estado === 'aprovado';

  const linhaExec = (titulo, d, inverso) => {
    const pct = d.orcado > 0 ? Math.round(d.realizado / d.orcado * 100) : 0;
    const nota = inverso && pct > marca + 10
      ? `<div class="dh-mut">Acima do ritmo: inclui receitas extraordinárias ou pagamentos adiantados.</div>` : '';
    return `<div class="da-rub">
      <div class="dh-row"><strong>${titulo}</strong><span><strong>${dg.eur0(d.realizado)}</strong> <span class="dh-mut">de ${dg.eur0(d.orcado)} · ${pct}%</span></span></div>
      ${dg.medidor(d.realizado, d.orcado, marca, { inverso })}${nota}
    </div>`;
  };
  const execHtml = orcOk ? `
    <section class="dh-card">
      <div class="dh-row"><span class="dh-lbl">Execução do orçamento ${state.ano}</span><span class="dg-marca-leg">esperado até hoje · ${marca}%</span></div>
      ${linhaExec('Receitas', orcSumario.receitas, true)}
      ${linhaExec('Despesas', orcSumario.despesas, false)}
      <div class="da-res"><span class="dh-sub">Resultado até agora<br><span class="dh-mut">previsto no orçamento: ${dg.eur0(orcSumario.resultadoEsperado)}</span></span>
        <strong style="color:${orcSumario.resultadoReal < 0 ? 'var(--red,#BE123C)' : '#0F172A'}">${orcSumario.resultadoReal < 0 ? '−' : ''}${dg.eur0(Math.abs(orcSumario.resultadoReal))}</strong></div>
    </section>` : `
    <section class="dh-card">
      <span class="dh-lbl">Resumo ${state.ano}</span>
      <div class="da-rub"><div class="dh-row"><strong>Recebido</strong><strong>${dg.eur0(kpis.recebidoYTD_centimos + (kpis.outrosRecYTD_centimos || 0))}</strong></div></div>
      <div class="da-rub"><div class="dh-row"><strong>Despesas</strong><strong>${dg.eur0(kpis.despesasYTD_centimos)}</strong></div></div>
      <div class="dh-mut">Sem orçamento aprovado para ${state.ano}: a comparação com o orçado aparece depois da aprovação.</div>
    </section>`;

  const rubs = (orcOk ? orcExecucao : []).filter(r => r.orcado_centimos > 0 || r.realizado_centimos > 0);
  const rubricasHtml = rubs.length ? `
    <section class="dh-card">
      <div class="dh-row"><span class="dh-lbl">Despesas por rubrica</span><span class="dg-marca-leg">esperado até hoje</span></div>
      ${rubs.map(r => `<div class="da-rub">
        <div class="dh-row"><strong>${escapeHtml(r.nome)}</strong>${dg.chipEstado(r.realizado_centimos, r.orcado_centimos)}</div>
        ${dg.medidor(r.realizado_centimos, r.orcado_centimos, marca)}
        <div class="dh-mut">${dg.eur0(r.realizado_centimos)} de ${r.orcado_centimos ? dg.eur0(r.orcado_centimos) : 'nada orçado'}${r.orcado_centimos ? ` · ${Math.round(r.realizado_centimos / r.orcado_centimos * 100)}%` : ''}</div>
      </div>`).join('')}
    </section>` : (despRubricas.length ? `
    <section class="dh-card">
      <span class="dh-lbl">Despesas por rubrica</span>
      ${despRubricas.map(r => `<div class="da-atr"><span>${escapeHtml(r.rubrica || r.nome || '—')}</span><strong>${dg.eur0(r.total_centimos ?? r.valor_centimos)}</strong></div>`).join('')}
    </section>` : '');

  const serieSaidas = [{ nome: 'Saídas', cor: dg.COR_SAIDAS, valores: mensais.map(m => m.despesas_centimos) }];
  const serieEntradas = [{ nome: 'Entradas', cor: dg.COR_ENTRADAS, valores: mensais.map(m => m.receitas_centimos) }];
  const mesesHtml = `
    <section class="dh-card">
      <div class="dh-row"><span class="dh-lbl">Entradas por mês</span></div>
      ${dg.barrasMensais(mensais.map(m => m.mes), serieEntradas, { altura: 190, largura: 560 })}
      <div class="dh-row" style="margin-top:10px"><span class="dh-lbl">Saídas por mês</span><span class="dh-mut">os picos têm o valor indicado</span></div>
      ${dg.barrasMensais(mensais.map(m => m.mes), serieSaidas, { altura: 190, largura: 560 })}
    </section>`;

  const saldoHtml = `
    <section class="dh-card">
      <div class="dh-row"><span class="dh-lbl">Saldo bancário no fim de cada mês</span><strong>${dg.eur0(kpis.saldoBancarioAtual_centimos)}</strong></div>
      ${dg.linhaSaldo(evolSaldo.map(p => ({ mes: p.mes, valor_centimos: p.saldoFimMes_centimos })))}
    </section>`;

  const atrasosHtml = `
    <section class="dh-card">
      <div class="dh-row"><span class="dh-lbl">Em atraso</span><span class="dh-mut">${kpis.condominosEmAtraso} de ${kpis.totalCondominos} frações</span></div>
      ${atrasos.length === 0
        ? `<div class="ck-ok" style="margin-top:8px">✓ Sem condóminos em atraso.</div>`
        : atrasos.map(buildAtrasoRow).join('')}
    </section>`;

  const planosHtml = planos.length === 0 ? '' : `
    <section class="dh-card">
      <span class="dh-lbl">Planos de pagamento ativos</span>
      ${planos.map(({ plano, progresso }) => `<div class="da-rub">
        <div class="dh-row"><strong>${escapeHtml(plano.nome)}</strong><span class="dh-mut">${progresso.pagas} / ${progresso.total} prestações</span></div>
        ${dg.medidor(progresso.valorPago_centimos, progresso.valorTotalEsperado_centimos || 1, 0, { inverso: true })}
        <div class="dh-mut">${dg.eur0(progresso.valorPago_centimos)} de ${dg.eur0(progresso.valorTotalEsperado_centimos)}${progresso.emAtraso > 0 ? ` · <strong style="color:var(--red,#BE123C)">⚠ ${progresso.emAtraso} em atraso</strong>` : ''}</div>
      </div>`).join('')}
    </section>`;

  dashEl.innerHTML = `
    <div class="da">
      <div class="da-col">${execHtml}${rubricasHtml}</div>
      <div class="da-col">${mesesHtml}${saldoHtml}${atrasosHtml}${planosHtml}</div>
    </div>
  `;
}

export function renderExecucaoOrcamento(sumario, execucao) {
  if (!sumario || sumario.estado !== 'aprovado') return '';

  const pctRec = sumario.receitas.pct;
  const pctDesp = sumario.despesas.pct;

  return `
    <div class="dashboard-section orc-exec-section">
      <h3>Execução do Orçamento · v${sumario.versao}</h3>
      <div class="orc-exec-summary">
        <div class="orc-exec-card">
          <div class="oec-lbl">Receitas</div>
          <div class="oec-val">${formatMoney(sumario.receitas.realizado)}</div>
          <div class="oec-sub">de ${formatMoney(sumario.receitas.orcado)} orçados${pctRec !== null ? ` · ${pctRec}%` : ''}</div>
          ${renderExecBar(sumario.receitas.realizado, sumario.receitas.orcado, 'inv')}
        </div>
        <div class="orc-exec-card">
          <div class="oec-lbl">Despesas</div>
          <div class="oec-val">${formatMoney(sumario.despesas.realizado)}</div>
          <div class="oec-sub">de ${formatMoney(sumario.despesas.orcado)} orçados${pctDesp !== null ? ` · ${pctDesp}%` : ''}</div>
          ${renderExecBar(sumario.despesas.realizado, sumario.despesas.orcado)}
        </div>
        <div class="orc-exec-card ${sumario.resultadoReal >= 0 ? 'oec-positive' : 'oec-negative'}">
          <div class="oec-lbl">Resultado YTD</div>
          <div class="oec-val">${formatMoney(sumario.resultadoReal)}</div>
          <div class="oec-sub">Esperado: ${formatMoney(sumario.resultadoEsperado)}</div>
        </div>
      </div>

      ${execucao.length > 0 ? `
        <h4 style="margin:18px 0 8px 0;font-size:12px;color:var(--text-muted);text-transform:uppercase;letter-spacing:.5px">Execução por rúbrica</h4>
        <div class="orc-exec-rubricas">
          ${execucao.map(renderRubricaExecBar).join('')}
        </div>
      ` : ''}
    </div>
  `;
}

function renderExecBar(realizado, orcado, modo) {
  if (orcado === 0) return '';
  const pct = Math.min(realizado / orcado * 100, 150);
  // modo='inv' (receitas): mais é melhor → verde/azul
  // default (despesas): mais é pior → verde→âmbar→vermelho
  let cls = 'eb-ok';
  if (modo === 'inv') {
    cls = pct >= 100 ? 'eb-ok' : pct >= 80 ? 'eb-amber' : 'eb-amber-light';
  } else {
    cls = pct > 100 ? 'eb-red' : pct >= 80 ? 'eb-amber' : 'eb-ok';
  }
  return `<div class="exec-bar"><div class="exec-bar-fill ${cls}" style="width:${Math.min(pct, 100)}%"></div>${pct > 100 ? `<div class="exec-bar-over" style="width:${Math.min((pct - 100) * 0.5, 50)}%"></div>` : ''}</div>`;
}

function renderRubricaExecBar(item) {
  const pct = item.percentagem;
  const statusCls = `rub-${item.status}`;
  const pctText = pct === null
    ? (item.realizado_centimos > 0 ? '· FORA do orçamento' : '· sem orçamento')
    : `${pct}%`;
  return `
    <div class="rub-exec-row ${statusCls}">
      <div class="rer-info">
        <span class="rer-name">${escapeHtml(item.nome)}</span>
        <span class="rer-pct">${pctText}</span>
      </div>
      <div class="rer-bar">
        <div class="rer-bar-fill" style="width:${Math.min(pct || 0, 100)}%"></div>
        ${pct > 100 ? `<div class="rer-bar-over" style="width:${Math.min((pct - 100) * 0.5, 50)}%"></div>` : ''}
      </div>
      <div class="rer-stats">
        <span>${formatMoney(item.realizado_centimos)} de ${formatMoney(item.orcado_centimos)}</span>
        <span class="${item.diferenca_centimos < 0 ? 'rer-over' : 'rer-under'}">
          ${item.diferenca_centimos < 0 ? '+' : ''}${formatMoney(-item.diferenca_centimos)}
        </span>
      </div>
    </div>
  `;
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function buildAtrasoRow(a) {
  const partes = [];
  if (a.quotas_centimos > 0) partes.push(`quotas ${dg.eur0(a.quotas_centimos)}`);
  if (a.prestacoes_centimos > 0) partes.push(`prestações ${dg.eur0(a.prestacoes_centimos)}`);
  if (a.arrastadas_centimos > 0) partes.push(`anos anteriores ${dg.eur0(a.arrastadas_centimos)}`);
  return `<div class="da-atr"><span><strong>${escapeHtml(a.fraction)}</strong> · ${escapeHtml(a.tenantName)}<br><span class="dh-mut">${partes.join(' · ')}</span></span><strong style="color:var(--red,#BE123C)">${dg.eur0(a.emFalta_centimos)}</strong></div>`;
}
