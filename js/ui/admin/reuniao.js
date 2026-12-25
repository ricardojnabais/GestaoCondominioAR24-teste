/**
 * Página: Preparação da Reunião de Condomínio · Admin · v2.12
 *
 * Vista única para preparar a Assembleia:
 *   0. Checklist (orçamentos existem? atrasos?)
 *   1. Exercício do ano · previsto vs real (receitas e despesas por rúbrica)
 *   2. Orçamento do ano seguinte (proposta)
 *   3. Pagamentos em atraso por fração (destaque a vermelho)
 *   4. Quotas do ano · matriz fração × mês
 *   5. Pagamentos extraordinários (planos) em aberto
 *   6. Despesas mensais · matriz mês × rúbrica
 *   7. Situação bancária
 * + Exportar TODOS os dados do ano escolhido para Excel (para enviar aos condóminos).
 */

import * as reuniao from '../../modules/reuniao.js';
import * as exportReuniao from '../../modules/export-reuniao.js';
import * as router from '../router.js';
import { icon } from '../icons.js';
import { formatMoney } from '../../utils/format.js';
import * as dialogo from '../dialogo.js';

const M = reuniao.MESES_LBL;
let state = { ano: reuniao.anoPorDefeito(), dados: null, incluirNomes: false };
let containerRef = null;

export async function render(container) {
  containerRef = container;
  const anos = reuniao.anosDisponiveis();
  if (!anos.includes(state.ano)) state.ano = anos[0];

  container.innerHTML = `
    ${STYLE}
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
      <main class="main main-pc pc-reuniao">
        <div class="page-header">
          <div class="page-title">
            <button class="btn-home-circle" id="back-home">${icon('ic-home', 'btn-home-icon')}</button>
            <div>
              <div class="breadcrumb">Assembleia de Condóminos</div>
              <h1>Preparação da Reunião</h1>
            </div>
          </div>
        </div>

        <div class="rn-toolbar">
          <label class="rn-lbl">Exercício
            <select id="rn-ano" class="ano-select">
              ${anos.map(a => `<option value="${a}" ${a === state.ano ? 'selected' : ''}>${a}</option>`).join('')}
            </select>
          </label>
          <label class="rn-chk"><input type="checkbox" id="rn-nomes" ${state.incluirNomes ? 'checked' : ''}> Incluir nomes no Excel</label>
          <button class="btn primary" id="rn-excel">📊 Exportar Excel (todos os dados)</button>
        </div>

        <div id="rn-body"><div class="rn-loading">A preparar os dados…</div></div>
      </main>
    </div>
  `;

  container.querySelector('#brand').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#back-home').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#rn-ano').addEventListener('change', (e) => { state.ano = e.target.value; carregar(); });
  container.querySelector('#rn-nomes').addEventListener('change', (e) => { state.incluirNomes = e.target.checked; });
  container.querySelector('#rn-excel').addEventListener('click', exportar);

  await carregar();
}

async function carregar() {
  const body = containerRef.querySelector('#rn-body');
  body.innerHTML = `<div class="rn-loading">A preparar os dados de ${state.ano}…</div>`;
  try {
    state.dados = await reuniao.prepararDados(state.ano);
    body.innerHTML = renderTudo(state.dados);
    body.querySelectorAll('[data-goto]').forEach(b =>
      b.addEventListener('click', () => router.navigate(b.dataset.goto)));
    body.querySelectorAll('.rn-sec-head').forEach(h =>
      h.addEventListener('click', () => h.parentElement.classList.toggle('rn-closed')));
  } catch (e) {
    console.error('[reuniao]', e);
    body.innerHTML = `<div class="info-card rn-err">Erro a preparar os dados: ${esc(e.message)}</div>`;
  }
}

async function exportar() {
  const btn = containerRef.querySelector('#rn-excel');
  const d = state.dados;
  if (!d) return;
  if (!d.orcamentoSeguinte) {
    const ok = await dialogo.confirmar(`Atenção: ainda não existe orçamento para ${d.anoSeguinte}.\n\nO Excel vai indicar "orçamento em falta" nessa folha.\nQueres exportar mesmo assim?`);
    if (!ok) return;
  }
  const original = btn.textContent;
  btn.disabled = true; btn.textContent = 'A gerar…';
  try {
    await exportReuniao.exportarReuniao(d, { incluirNomes: state.incluirNomes });
    btn.textContent = '✓ Descarregado';
    setTimeout(() => { btn.textContent = original; btn.disabled = false; }, 1800);
  } catch (e) {
    await dialogo.avisar('Erro ao gerar o Excel: ' + e.message);
    btn.textContent = original; btn.disabled = false;
  }
}

// ───────────────────────── RENDER ─────────────────────────

function renderTudo(d) {
  return [
    renderChecklist(d),
    renderKpis(d),
    renderExercicio(d),
    renderOrcamentoSeguinte(d),
    renderAtrasos(d),
    renderQuotas(d),
    renderExtra(d),
    renderDespesasMensais(d),
    renderBanco(d),
  ].join('');
}

function renderChecklist(d) {
  const ex = d.exercicio.orcamento;
  const seg = d.orcamentoSeguinte;
  const at = d.atrasos.totais;
  const item = (ok, txt, goto) => `
    <div class="rn-ck ${ok ? 'ok' : 'ko'}">
      <span class="rn-ck-ic">${ok ? '✓' : '!'}</span><span>${txt}</span>
      ${goto ? `<button class="rn-link" data-goto="${goto}">Abrir</button>` : ''}
    </div>`;
  return `
    <div class="rn-checklist">
      ${item(!!ex && ex.estado === 'aprovado',
        ex ? `Orçamento ${d.ano}: ${ex.estado === 'aprovado' ? 'aprovado' : 'rascunho'} (v${ex.versao})` : `Orçamento ${d.ano}: não existe`, 'admin/orcamento')}
      ${item(!!seg,
        seg ? `Orçamento ${d.anoSeguinte}: ${seg.estado === 'aprovado' ? 'aprovado' : 'proposta em rascunho'} (v${seg.versao})` : `Orçamento ${d.anoSeguinte}: EM FALTA — criar antes da reunião`, 'admin/orcamento')}
      ${item(at.totalAtraso_centimos === 0,
        at.totalAtraso_centimos === 0 ? 'Sem pagamentos em atraso'
          : `${at.nFracoesAtraso} fração(ões) com pagamentos em atraso · ${formatMoney(at.totalAtraso_centimos)}`, 'admin/quotas')}
    </div>`;
}

function renderKpis(d) {
  const r = d.exercicio.receitas, ds = d.exercicio.despesas, res = d.exercicio.resultado;
  return `
    <div class="rn-kpis">
      ${kpi('Receitas ' + d.ano, formatMoney(r.total_centimos), r.orcadoTotal_centimos ? `Orçado ${formatMoney(r.orcadoTotal_centimos)}` : 'Sem orçamento', 'in')}
      ${kpi('Despesas ' + d.ano, formatMoney(ds.total_centimos), ds.orcadoTotal_centimos ? `Orçado ${formatMoney(ds.orcadoTotal_centimos)}` : 'Sem orçamento', 'out')}
      ${kpi('Resultado do exercício', formatMoney(res.exercicio_centimos), 'Receitas − Despesas', res.exercicio_centimos >= 0 ? 'in' : 'out')}
      ${kpi('Em atraso (hoje)', formatMoney(d.atrasos.totais.totalAtraso_centimos),
        `+ ${formatMoney(d.atrasos.totais.extraAVencer_centimos)} extraord. a vencer`, 'red')}
    </div>`;
}

function kpi(lbl, val, sub, tone) {
  return `<div class="rn-kpi rn-kpi-${tone}"><div class="rn-kpi-lbl">${lbl}</div><div class="rn-kpi-val">${val}</div><div class="rn-kpi-sub">${sub}</div></div>`;
}

function secao(id, titulo, subtitulo, conteudo, extraHead = '') {
  return `
    <section class="rn-sec" id="${id}">
      <div class="rn-sec-head">
        <div><h2>${titulo}</h2>${subtitulo ? `<div class="rn-sec-sub">${subtitulo}</div>` : ''}</div>
        <div class="rn-sec-right">${extraHead}<span class="rn-chev">▾</span></div>
      </div>
      <div class="rn-sec-body">${conteudo}</div>
    </section>`;
}

const STATUS_LBL = {
  'ok': ['Dentro', 'ok'], 'alerta': ['≥80%', 'warn'], 'ultrapassado': ['Ultrapassado', 'bad'],
  'fora-orcamento': ['Fora do orçamento', 'bad'], 'sem-movimento': ['Sem movimento', 'muted'], 'manual': ['Manual', 'muted'],
};

function renderExercicio(d) {
  const ex = d.exercicio;
  const orc = ex.orcamento;
  const dif = (o, r) => (o === null || o === undefined) ? '—' : fm(r - o);

  const receitas = `
    <h3 class="rn-h3">Receitas</h3>
    <div class="rn-tw"><table class="rn-t">
      <thead><tr><th>Rubrica</th><th class="n">Previsto</th><th class="n">Real</th><th class="n">Diferença</th></tr></thead>
      <tbody>
        ${ex.receitas.linhas.map(l => `<tr><td>${esc(l.nome)}</td><td class="n">${l.orcado_centimos === null ? '—' : fm(l.orcado_centimos)}</td><td class="n">${fm(l.real_centimos)}</td><td class="n">${dif(l.orcado_centimos, l.real_centimos)}</td></tr>`).join('')}
      </tbody>
      <tfoot><tr><td>Total receitas</td><td class="n">${fm(ex.receitas.orcadoTotal_centimos)}</td><td class="n">${fm(ex.receitas.total_centimos)}</td><td class="n">${fm(ex.receitas.total_centimos - ex.receitas.orcadoTotal_centimos)}</td></tr></tfoot>
    </table></div>
    ${ex.receitas.extraordinarias.length || ex.receitas.outros.length ? `
      <div class="rn-detail">
        ${ex.receitas.extraordinarias.map(e => `<div><span>Extraord. · ${esc(e.nome)}</span><b>${fm(e.valor_centimos)}</b></div>`).join('')}
        ${ex.receitas.outros.map(o => `<div><span>${esc(o.data || '')} · ${esc(o.descricao)}</span><b>${fm(o.valor_centimos)}</b></div>`).join('')}
      </div>` : ''}
    ${ex.receitas.extraTemHistorico ? `<div class="rn-note">⚠ Inclui planos importados do Excel: os pagamentos anteriores a maio/2026 foram importados por mês de referência e podem não coincidir com as datas reais. Confirmar com o ficheiro de contas/extrato.</div>` : ''}
    ${orc && orc.outrasReceitas.length ? `
      <div class="rn-note">Outras receitas previstas no orçamento: ${orc.outrasReceitas.map(o => `${esc(o.descricao)} (${fm(o.valor_centimos)})`).join(' · ')}</div>` : ''}`;

  const despesas = `
    <h3 class="rn-h3">Despesas por rúbrica</h3>
    <div class="rn-tw"><table class="rn-t">
      <thead><tr><th>Rúbrica</th><th class="n">Previsto</th><th class="n">Real</th><th class="n">Desvio</th><th class="n">%</th><th>Estado</th></tr></thead>
      <tbody>
        ${ex.despesas.linhas.map(l => {
          const [lbl, cls] = STATUS_LBL[l.status] || [l.status, 'muted'];
          return `<tr><td>${esc(l.nome)}</td><td class="n">${fm(l.orcado_centimos)}</td><td class="n">${fm(l.real_centimos)}</td><td class="n ${l.desvio_centimos < 0 ? 'neg' : ''}">${fm(l.desvio_centimos)}</td><td class="n">${l.pct === null ? '—' : l.pct + '%'}</td><td><span class="rn-pill ${cls}">${lbl}</span></td></tr>`;
        }).join('') || '<tr><td colspan="6" class="rn-empty">Sem despesas registadas.</td></tr>'}
      </tbody>
      <tfoot><tr><td>Total despesas</td><td class="n">${fm(ex.despesas.orcadoTotal_centimos)}</td><td class="n">${fm(ex.despesas.total_centimos)}</td><td class="n">${fm(ex.despesas.orcadoTotal_centimos - ex.despesas.total_centimos)}</td><td class="n">${ex.despesas.orcadoTotal_centimos ? Math.round(ex.despesas.total_centimos / ex.despesas.orcadoTotal_centimos * 100) + '%' : '—'}</td><td></td></tr></tfoot>
    </table></div>`;

  const res = ex.resultado;
  const sumario = `
    <h3 class="rn-h3">Sumário</h3>
    <div class="rn-sum">
      <div><span>Saldo bancário inicial (à ordem + poupança)</span><b>${fm(res.saldoInicial_centimos)}</b></div>
      <div><span>+ Receitas do exercício</span><b class="pos">${fm(ex.receitas.total_centimos)}</b></div>
      <div><span>− Despesas do exercício</span><b class="neg">${fm(ex.despesas.total_centimos)}</b></div>
      <div class="tot"><span>= Saldo final real</span><b>${fm(res.real_centimos)}</b></div>
      <div><span>Saldo final previsto no orçamento</span><b>${res.previsto_centimos === null ? '—' : fm(res.previsto_centimos)}</b></div>
      <div class="red"><span>Valores em dívida (hoje)</span><b>${fm(d.atrasos.totais.totalAtraso_centimos)}</b></div>
    </div>`;

  const sub = orc ? `Orçamento ${orc.estado} · v${orc.versao}` : `Sem orçamento de ${d.ano} — só valores reais`;
  return secao('rn-exercicio', `1 · Exercício ${d.ano} · Previsto vs Real`, sub, receitas + despesas + sumario);
}

function renderOrcamentoSeguinte(d) {
  const o = d.orcamentoSeguinte;
  if (!o) {
    return secao('rn-orc-seg', `2 · Orçamento ${d.anoSeguinte}`, 'Obrigatório para a reunião',
      `<div class="rn-alert">Ainda não existe orçamento para ${d.anoSeguinte}. Cria-o na secção Orçamento (fica pré-preenchido com as quotas e despesas de ${d.ano}).
        <button class="btn primary" data-goto="admin/orcamento" style="margin-left:8px">Abrir Orçamento</button></div>`);
  }
  const t = o.totais;
  const resumo = `
    <div class="rn-sum">
      <div><span>Saldo conta à ordem esperado a 1 de janeiro</span><b>${fm(t.saldoInicial)}</b></div>
      <div><span>+ Saldo conta poupança esperado a 1 de janeiro</span><b>${fm(t.saldoPoupanca ?? t.fundoReserva)}</b></div>
      <div><span>= Saldo bancário esperado a 1 de janeiro</span><b>${fm(t.saldoBancarioInicial ?? (t.saldoInicial + (t.fundoReserva || 0)))}</b></div>
      <div><span>+ Quotas previstas (anual)</span><b class="pos">${fm(t.valorAnualQuotas)}</b></div>
      <div><span>+ Outras receitas</span><b class="pos">${fm(t.outrasReceitas)}</b></div>
      <div><span>− Despesas previstas</span><b class="neg">${fm(t.despesasTotal)}</b></div>
      <div class="tot ${t.resultadoEsperado < 0 ? 'red' : ''}"><span>= Saldo final estimado</span><b>${fm(t.resultadoEsperado)}</b></div>
    </div>
    ${t.resultadoEsperado < 0 ? `<div class="rn-alert">O orçamento de ${o.ano} prevê saldo final negativo — rever quotas ou despesas antes de propor.</div>` : ''}`;

  const quotas = `
    <h3 class="rn-h3">Quotas por fração · incremento ${o.incrementoPct}%</h3>
    <div class="rn-tw"><table class="rn-t">
      <thead><tr><th>Fração</th><th>Condómino</th><th class="n">Permil.</th><th class="n">Mensal ${d.ano}</th><th class="n">Mensal ${o.ano}</th><th class="n">Anual ${o.ano}</th></tr></thead>
      <tbody>${o.quotas.map(q => `<tr><td>${esc(q.fraction)}</td><td>${esc(q.name)}</td><td class="n">${q.permilage}</td><td class="n">${fm(q.mensalAnt_centimos)}</td><td class="n">${fm(q.mensal_centimos)}</td><td class="n">${fm(q.anual_centimos)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="3">Total</td><td class="n">${fm(o.quotas.reduce((s, q) => s + q.mensalAnt_centimos, 0))}</td><td class="n">${fm(t.totalMensalQuotas)}</td><td class="n">${fm(t.valorAnualQuotas)}</td></tr></tfoot>
    </table></div>`;

  const desp = `
    <h3 class="rn-h3">Despesas previstas</h3>
    <div class="rn-tw"><table class="rn-t">
      <thead><tr><th>Rúbrica</th><th class="n">Previsto ${o.ano}</th></tr></thead>
      <tbody>${o.despesas.map(x => `<tr><td>${esc(x.nome)}${x.manual ? ' <span class="rn-pill muted">manual</span>' : ''}</td><td class="n">${fm(x.valor_centimos)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td>Total</td><td class="n">${fm(t.despesasTotal)}</td></tr></tfoot>
    </table></div>
    ${o.outrasReceitas.length ? `<div class="rn-note">Outras receitas previstas: ${o.outrasReceitas.map(r => `${esc(r.descricao)} (${fm(r.valor_centimos)})`).join(' · ')}</div>` : ''}
    ${o.observacoes ? `<div class="rn-note">Observações: ${esc(o.observacoes)}</div>` : ''}`;

  return secao('rn-orc-seg', `2 · Orçamento ${o.ano}`,
    `${o.estado === 'aprovado' ? 'Aprovado' : 'Proposta (rascunho)'} · v${o.versao}`,
    resumo + quotas + desp, `<button class="rn-link" data-goto="admin/orcamento">Editar</button>`);
}

function renderAtrasos(d) {
  const a = d.atrasos;
  if (!a.linhas.length) {
    return secao('rn-atrasos', '3 · Pagamentos em atraso', 'Por fração', '<div class="rn-ok">Nenhum pagamento em atraso ou em aberto. 👍</div>');
  }
  const linhas = a.linhas.map(l => {
    const det = [];
    l.arrastadas.forEach(x => det.push(`<div class="rn-det red">${esc(x.origem)}${x.detalhe ? ` · <i>${esc(x.detalhe)}</i>` : ''}: <b>${fm(x.valor_centimos)}</b></div>`));
    if (l.quotas_centimos > 0) det.push(`<div class="rn-det red">Quotas ${d.ano} em atraso (${l.mesesQuotas.join(', ')}): <b>${fm(l.quotas_centimos)}</b></div>`);
    l.extra.forEach(x => {
      if (x.atraso_centimos > 0) det.push(`<div class="rn-det red">${esc(x.plano)} · prestações vencidas${x.mesesAtraso.length ? ` (${x.mesesAtraso.map(mesCurto).join(', ')})` : ''}: <b>${fm(x.atraso_centimos)}</b></div>`);
      if (x.aVencer_centimos > 0) det.push(`<div class="rn-det">${esc(x.plano)} · prestações a vencer: <b>${fm(x.aVencer_centimos)}</b></div>`);
    });
    return `
      <tr class="${l.totalAtraso_centimos > 0 ? 'rn-row-red' : ''}">
        <td><b>${esc(l.fraction)}</b><div class="rn-muted">${esc(l.name)}</div></td>
        <td class="n">${l.arrastadas_centimos ? fm(l.arrastadas_centimos) : '—'}</td>
        <td class="n">${l.quotas_centimos ? fm(l.quotas_centimos) : '—'}</td>
        <td class="n">${l.extraAtraso_centimos ? fm(l.extraAtraso_centimos) : '—'}</td>
        <td class="n strong ${l.totalAtraso_centimos ? 'neg' : ''}">${fm(l.totalAtraso_centimos)}</td>
        <td class="n rn-muted">${l.extraAVencer_centimos ? fm(l.extraAVencer_centimos) : '—'}</td>
      </tr>
      <tr class="rn-row-det"><td colspan="6">${det.join('')}</td></tr>`;
  }).join('');
  const t = a.totais;
  return secao('rn-atrasos', '3 · Pagamentos em atraso', 'Situação à data de hoje · por fração',
    `<div class="rn-tw"><table class="rn-t rn-t-atr">
      <thead><tr><th>Fração</th><th class="n">Anos anteriores</th><th class="n">Quotas ${d.ano}</th><th class="n">Extraord. vencidas</th><th class="n">Total em atraso</th><th class="n">Extraord. a vencer</th></tr></thead>
      <tbody>${linhas}</tbody>
      <tfoot><tr><td>Total</td><td class="n">${fm(t.arrastadas_centimos)}</td><td class="n">${fm(t.quotas_centimos)}</td><td class="n">${fm(t.extraAtraso_centimos)}</td><td class="n">${fm(t.totalAtraso_centimos)}</td><td class="n">${fm(t.extraAVencer_centimos)}</td></tr></tfoot>
    </table></div>
    <div class="rn-note">Só aparecem valores registados na app. Se algum acordo ou dívida ainda só existir no ficheiro Excel, regista-o antes da reunião (Planos de Pagamento / Em Aberto).</div>`);
}

function renderQuotas(d) {
  const q = d.quotas;
  const rows = q.linhas.map(l => `
    <tr>
      <td class="sticky"><b>${esc(l.fraction)}</b></td>
      <td class="n">${fm0(l.quotaMensal_centimos)}</td>
      ${l.meses.map(m => `<td class="n rn-q-${m.estado}" title="${m.estado}">${m.pago_centimos ? fm0(m.pago_centimos) : (m.estado === 'atraso' ? '✕' : '')}</td>`).join('')}
      <td class="n strong">${fm0(l.pago_centimos)}</td>
      <td class="n ${l.emAtraso_centimos ? 'neg strong' : ''}">${l.emAtraso_centimos ? fm0(l.emAtraso_centimos) : '—'}</td>
      <td class="n">${fm0(l.emDividaAteDez_centimos)}</td>
    </tr>`).join('');
  const t = q.totais;
  return secao('rn-quotas', `4 · Quotas ${d.ano}`, 'Valores recebidos por mês de referência',
    `<div class="rn-legend"><span class="rn-q-pago">Pago</span><span class="rn-q-atraso">Em atraso</span><span class="rn-q-a_pagamento">A pagamento (até dia 8)</span><span class="rn-q-futuro">A vencer</span></div>
    <div class="rn-tw"><table class="rn-t rn-t-q">
      <thead><tr><th class="sticky">Fração</th><th class="n">Quota</th>${M.map(m => `<th class="n">${m}</th>`).join('')}<th class="n">Recebido</th><th class="n">Em atraso</th><th class="n">Falta até Dez</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><td class="sticky">Total</td><td class="n">${fm0(t.quotaMensal_centimos)}</td>${t.porMes.map(v => `<td class="n">${fm0(v)}</td>`).join('')}<td class="n">${fm0(t.pago_centimos)}</td><td class="n">${fm0(t.emAtraso_centimos)}</td><td class="n">${fm0(t.emDividaAteDez_centimos)}</td></tr></tfoot>
    </table></div>`);
}

function renderExtra(d) {
  const lista = d.extraordinarias.filter(p => p.totais.emFalta_centimos > 0 || p.estado === 'ativo');
  if (!lista.length) {
    return secao('rn-extra', '5 · Pagamentos extraordinários', 'Planos de pagamento', '<div class="rn-ok">Sem pagamentos extraordinários em aberto.</div>');
  }
  const blocos = lista.map(p => `
    <h3 class="rn-h3">${esc(p.nome)} <span class="rn-pill ${p.estado === 'ativo' ? 'ok' : 'muted'}">${p.estado}</span>
      <span class="rn-muted" style="font-weight:500">· ${esc(p.dataInicio || '')} → ${esc(p.dataFim || '')} · total ${fm(p.valorTotal_centimos)}</span></h3>
    <div class="rn-tw"><table class="rn-t">
      <thead><tr><th>Fração</th><th class="n">Quota total</th><th class="n">Pago</th><th class="n">Em atraso</th><th class="n">A vencer</th></tr></thead>
      <tbody>${p.linhas.map(l => `<tr class="${l.atraso_centimos ? 'rn-row-red' : ''}"><td>${esc(l.fraction)}</td><td class="n">${fm(l.total_centimos)}</td><td class="n">${fm(l.pago_centimos)}</td><td class="n ${l.atraso_centimos ? 'neg strong' : ''}">${l.atraso_centimos ? fm(l.atraso_centimos) : '—'}</td><td class="n">${l.aVencer_centimos ? fm(l.aVencer_centimos) : '—'}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td>Total</td><td class="n">${fm(p.totais.total_centimos)}</td><td class="n">${fm(p.totais.pago_centimos)}</td><td class="n">${fm(p.totais.atraso_centimos)}</td><td class="n">${fm(p.totais.aVencer_centimos)}</td></tr></tfoot>
    </table></div>`).join('');
  return secao('rn-extra', '5 · Pagamentos extraordinários', 'Planos ativos e planos com valores por liquidar', blocos);
}

function renderDespesasMensais(d) {
  const dm = d.exercicio.despesasMensais;
  if (!dm.linhas.length) return secao('rn-desp', `6 · Despesas mensais ${d.ano}`, '', '<div class="rn-empty">Sem despesas registadas.</div>');
  return secao('rn-desp', `6 · Despesas mensais ${d.ano}`, `Média mensal (meses com despesa): ${fm(dm.mediaMensal)}`,
    `<div class="rn-tw"><table class="rn-t rn-t-q">
      <thead><tr><th class="sticky">Rúbrica</th>${M.map(m => `<th class="n">${m}</th>`).join('')}<th class="n">Total</th></tr></thead>
      <tbody>${dm.linhas.map(l => `<tr><td class="sticky">${esc(l.nome)}</td>${l.meses.map(v => `<td class="n">${v ? fm0(v) : ''}</td>`).join('')}<td class="n strong">${fm0(l.total)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td class="sticky">Total</td>${dm.totaisMes.map(v => `<td class="n">${fm0(v)}</td>`).join('')}<td class="n">${fm0(dm.total)}</td></tr></tfoot>
    </table></div>`);
}

function renderBanco(d) {
  const b = d.banco;
  if (!b) return '';
  const sc = b.saldoConhecido;
  return secao('rn-banco', '7 · Situação bancária', '',
    `<div class="rn-sum">
      <div><span>Saldo calculado pela app (${d.ano})</span><b>${fm(b.saldoCalculado_centimos)}</b></div>
      ${sc ? `
        ${sc.contaOrdem_centimos != null ? `<div><span>Conta à ordem (${esc(sc.data || '')})</span><b>${fm(sc.contaOrdem_centimos)}</b></div>` : `<div><span>Saldo real conhecido (${esc(sc.data || '')})</span><b>${fm(sc.total_centimos)}</b></div>`}
        ${sc.contaPoupanca_centimos != null ? `<div><span>Conta poupança</span><b>${fm(sc.contaPoupanca_centimos)}</b></div>` : ''}
        ${sc.contaOrdem_centimos != null && sc.contaPoupanca_centimos != null ? `<div class="tot"><span>Total nas contas</span><b>${fm(sc.contaOrdem_centimos + sc.contaPoupanca_centimos)}</b></div>` : ''}
        ${b.diferenca_centimos != null ? `<div class="${b.diferenca_centimos ? 'red' : ''}"><span>Diferença real − calculado</span><b>${fm(b.diferenca_centimos)}</b></div>` : ''}
      ` : '<div><span>Saldo real</span><b>não registado</b></div>'}
    </div>
    <div class="rn-note">Atualiza o saldo real em "Situação Bancária" com o extrato mais recente antes da reunião.</div>`,
    `<button class="rn-link" data-goto="admin/banco">Abrir</button>`);
}

// ───────────────────────── UTILS ─────────────────────────

function fm(c) { return formatMoney(c || 0); }
function fm0(c) { return formatMoney(c || 0, false); }
function mesCurto(mref) { const m = parseInt(String(mref).slice(5, 7), 10); return `${M[m - 1] || '?'} ${String(mref).slice(2, 4)}`; }
function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

const STYLE = `<style>
.rn-toolbar{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin:0 0 14px}
.rn-lbl{display:flex;gap:8px;align-items:center;font-weight:600;font-size:13px}
.rn-chk{display:flex;gap:6px;align-items:center;font-size:13px;color:var(--text-muted)}
.rn-toolbar .btn{margin-left:auto}
.rn-loading,.rn-empty{padding:24px;text-align:center;color:var(--text-muted)}
.rn-err{color:#B91C1C}
.rn-checklist{display:grid;gap:8px;margin-bottom:14px}
.rn-ck{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:var(--radius-sm);background:var(--surface);box-shadow:var(--shadow-sm);font-size:13px}
.rn-ck-ic{width:22px;height:22px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-weight:800;color:#fff;flex:none}
.rn-ck.ok .rn-ck-ic{background:var(--green)} .rn-ck.ko{background:var(--red-light)} .rn-ck.ko .rn-ck-ic{background:var(--red)}
.rn-link{margin-left:auto;background:none;border:1px solid var(--border-strong);border-radius:6px;padding:3px 10px;font:inherit;font-size:12px;cursor:pointer;color:var(--primary)}
.rn-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-bottom:16px}
.rn-kpi{background:var(--surface);border-radius:var(--radius);padding:12px 14px;box-shadow:var(--shadow);border-left:4px solid var(--primary)}
.rn-kpi-in{border-left-color:var(--green)} .rn-kpi-out{border-left-color:var(--amber)} .rn-kpi-red{border-left-color:var(--red)}
.rn-kpi-red .rn-kpi-val{color:#B91C1C}
.rn-kpi-lbl{font-size:11px;text-transform:uppercase;letter-spacing:.4px;color:var(--text-muted);font-weight:700}
.rn-kpi-val{font-size:20px;font-weight:800;margin:4px 0 2px}
.rn-kpi-sub{font-size:11px;color:var(--text-muted)}
.rn-sec{background:var(--surface);border-radius:var(--radius);box-shadow:var(--shadow);margin-bottom:14px;overflow:hidden}
.rn-sec-head{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:14px 16px;cursor:pointer;border-bottom:1px solid var(--border)}
.rn-sec-head h2{margin:0;font-size:16px}
.rn-sec-sub{font-size:12px;color:var(--text-muted);margin-top:2px}
.rn-sec-right{display:flex;align-items:center;gap:8px}
.rn-chev{transition:transform .2s;color:var(--text-muted)}
.rn-closed .rn-sec-body{display:none} .rn-closed .rn-chev{transform:rotate(-90deg)}
.rn-sec-body{padding:12px 16px 16px}
.rn-h3{font-size:13px;margin:14px 0 8px;color:var(--primary)} .rn-h3:first-child{margin-top:0}
.rn-tw{overflow-x:auto;-webkit-overflow-scrolling:touch;border:1px solid var(--border);border-radius:var(--radius-sm)}
.rn-t{width:100%;border-collapse:collapse;font-size:12.5px;white-space:nowrap}
.rn-t th{background:var(--blue);color:#fff;text-align:left;padding:7px 8px;font-weight:700;font-size:11.5px}
.rn-t td{padding:6px 8px;border-top:1px solid var(--border)}
.rn-t tbody tr:nth-child(even) td{background:var(--gray-50)}
.rn-t tfoot td{background:var(--blue-tint);font-weight:800;border-top:2px solid var(--blue)}
.rn-t .n{text-align:right;font-variant-numeric:tabular-nums}
.rn-t .strong{font-weight:700} .neg{color:#B91C1C} .pos{color:#047857}
.rn-t .sticky{position:sticky;left:0;z-index:1;background:inherit}
.rn-t tbody td.sticky{background:var(--surface)} .rn-t thead th.sticky{background:var(--blue)} .rn-t tfoot td.sticky{background:var(--blue-tint)}
.rn-t-q td,.rn-t-q th{padding:6px 6px}
.rn-q-pago{background:rgba(16,185,129,.14)!important;color:#047857}
.rn-q-atraso{background:var(--red-light)!important;color:#B91C1C;font-weight:700}
.rn-q-a_pagamento{background:rgba(59,130,246,.12)!important;color:#1d4ed8}
.rn-q-futuro{color:var(--text-dim)}
.rn-legend{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;font-size:11px}
.rn-legend span{padding:2px 8px;border-radius:10px;border:1px solid var(--border)}
.rn-row-red td{background:#FEF2F2!important}
.rn-row-red td:first-child{box-shadow:inset 4px 0 0 var(--red)}
.rn-row-det td{background:var(--surface)!important;border-top:none;padding-top:0;white-space:normal}
.rn-det{font-size:12px;padding:2px 0 2px 10px;color:var(--text-muted)} .rn-det.red{color:#B91C1C}
.rn-muted{color:var(--text-muted);font-size:11.5px}
.rn-pill{display:inline-block;font-size:10.5px;font-weight:700;padding:2px 8px;border-radius:10px}
.rn-pill.ok{background:var(--green-light);color:#047857} .rn-pill.warn{background:var(--amber-light);color:#92400E}
.rn-pill.bad{background:var(--red-light);color:#B91C1C} .rn-pill.muted{background:var(--gray-100);color:var(--text-muted)}
.rn-sum{display:grid;gap:2px;max-width:520px}
.rn-sum>div{display:flex;justify-content:space-between;gap:12px;padding:6px 8px;border-radius:6px;font-size:13px}
.rn-sum>div:nth-child(odd){background:var(--gray-50)}
.rn-sum .tot{border-top:2px solid var(--blue);font-weight:800;background:var(--blue-tint)!important}
.rn-sum .red{background:var(--red-light)!important;color:#B91C1C;font-weight:700}
.rn-detail{margin-top:8px;font-size:12px;display:grid;gap:2px;max-width:620px}
.rn-detail>div{display:flex;justify-content:space-between;gap:10px;color:var(--text-muted)}
.rn-note{font-size:12px;color:var(--text-muted);margin-top:8px}
.rn-alert{background:var(--red-light);color:#B91C1C;padding:10px 12px;border-radius:var(--radius-sm);font-size:13px;font-weight:600;margin-top:8px}
.rn-ok{background:var(--green-light);color:#047857;padding:10px 12px;border-radius:var(--radius-sm);font-size:13px;font-weight:600}
</style>`;
