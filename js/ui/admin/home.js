/**
 * Página: Menu Principal · Admin
 */

import * as auth from '../../auth/local-auth.js';
import * as store from '../../store/local-store.js';
import * as router from '../router.js';
import * as saldoBanco from '../../modules/saldo-banco.js';
import * as analise from '../../modules/analise.js';
import * as comunicacoes from '../../modules/comunicacoes.js';
import * as modalRP from '../modal-registar-pagamento.js';
import * as modalND from '../modal-nova-despesa.js';
import { icon } from '../icons.js';
import { formatMoney, formatDate } from '../../utils/format.js';
import * as manut from '../../modules/manutencoes.js';
import * as emAberto from '../../modules/em-aberto.js';
import * as migracoes from '../../modules/migracoes.js';
import * as resumoPublico from '../../modules/resumo-publico.js';

export async function render(container) {
  const session = auth.getSession();
  const operatorName = session?.operatorName || 'Operador';
  const naoLidas = await comunicacoes.contagemNaoLidasAdmin();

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
          <button class="btn-hamburger" id="hamburger" title="Menu">
            <span class="hl"></span><span class="hl"></span><span class="hl"></span>
          </button>
        </div>
      </header>

      <main class="main">
        <!-- v2.17 · Cockpit financeiro -->
        <section class="ck-hero">
          <div class="ck-hello">Olá, ${operatorName}</div>
          <div class="ck-date">${dataHoje()} · Exercício ${new Date().getFullYear()}</div>
        </section>
        <div class="ck" id="home-kpis"><div class="ck-card ck-loading">A carregar…</div></div>

        <div id="ck-portal" class="ck-portal">A atualizar o portal dos condóminos…</div>
        <h2 class="ck-section-title">Todas as áreas</h2>
        <!-- v2.17 · Quota/Pagamento/Recibo saíram daqui: estão nos botões rápidos do Cockpit -->
        <div class="menu-tiles">
          <a class="menu-tile" data-route="admin/quotas">
            <div class="mt-icon-wrap">${icon('ic-search-list', 'mt-icon')}</div>
            <div class="mt-name">Quotas</div>
          </a>
          <a class="menu-tile" data-route="admin/planos">
            <div class="mt-icon-wrap">${icon('ic-receipt', 'mt-icon')}</div>
            <div class="mt-name">Planos</div>
          </a>
          <a class="menu-tile" data-route="admin/em-aberto">
            <div class="mt-icon-wrap">${icon('ic-payment-out', 'mt-icon')}</div>
            <div class="mt-name">Em Aberto</div>
          </a>
          <a class="menu-tile" data-route="admin/banco">
            <div class="mt-icon-wrap">${icon('ic-bank', 'mt-icon')}</div>
            <div class="mt-name">Situação Bancária</div>
          </a>
          <a class="menu-tile" data-route="admin/analise">
            <div class="mt-icon-wrap">${icon('ic-dashboard', 'mt-icon')}</div>
            <div class="mt-name">Análise</div>
          </a>
          <a class="menu-tile" data-route="admin/orcamento">
            <div class="mt-icon-wrap">${icon('ic-quota-in', 'mt-icon')}</div>
            <div class="mt-name">Orçamento</div>
          </a>
          <a class="menu-tile" data-route="admin/manutencao">
            <div class="mt-icon-wrap">${icon('ic-calendar', 'mt-icon')}</div>
            <div class="mt-name">Agenda</div>
          </a>
          <a class="menu-tile span-2" data-route="admin/comunicacoes">
            <div class="mt-icon-wrap">
              ${icon('ic-chat', 'mt-icon')}
              ${naoLidas > 0 ? `<span class="mt-badge">${naoLidas}</span>` : ''}
            </div>
            <div class="mt-name">Comunicações${naoLidas > 0 ? ` · ${naoLidas}` : ''}</div>
          </a>
          <a class="menu-tile span-2" data-route="admin/definicoes">
            <div class="mt-icon-wrap">${icon('ic-settings', 'mt-icon')}</div>
            <div class="mt-name">Definições</div>
          </a>
        </div>
      </main>
    </div>
  `;

  // v2.21 · correções de dados pontuais (correm uma única vez)
  try {
    const feitas = await migracoes.correrPendentes(operatorName);
    for (const f of feitas) avisarMigracao(f);
  } catch (e) { console.warn('[home] migrações:', e); }

  await refreshSaldo(container, naoLidas);
  // v2.26/27 · atualizar o resumo agregado que o portal dos condóminos mostra, com estado visível
  const portalEl = container.querySelector('#ck-portal');
  resumoPublico.publicarAtual()
    .then(() => {
      const st = resumoPublico.estadoUltimaPublicacao;
      if (portalEl) portalEl.innerHTML = `✓ Portal dos condóminos atualizado às ${new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}` +
        (st?.erros?.length ? ` <span style="color:#B45309">(aviso: ${st.erros.join(' · ')})</span>` : '');
    })
    .catch(e => {
      console.warn('[home] resumo público:', e);
      if (portalEl) portalEl.innerHTML = `<span style="color:#B91C1C">⚠ O portal dos condóminos não foi atualizado: ${escapeHtml(e.message || String(e))}</span>`;
    });

  container.querySelectorAll('.menu-tile').forEach(tile => {
    tile.addEventListener('click', () => {
      const route = tile.dataset.route;
      const action = tile.dataset.action;

      if (action === 'registar-pagamento') {
        modalRP.open({
          onSuccess: () => refreshSaldo(container, naoLidas)
        });
        return;
      }
      if (action === 'nova-despesa') {
        modalND.open({
          onSuccess: () => refreshSaldo(container, naoLidas)
        });
        return;
      }
      if (route) router.navigate(route);
    });
  });

  container.querySelector('#hamburger').addEventListener('click', () => {
    if (confirm('Terminar sessão?')) {
      auth.logout();
      router.navigate('login');
    }
  });

  container.querySelector('#brand').addEventListener('click', () => {
    router.navigate('admin/home');
  });
}

/** v2.22 · aviso de uma correção de dados (aplicada ou por concluir). */
export function avisarMigracao(f) {
  const eur = ((f.total_centimos || 0) / 100).toLocaleString('pt-PT', { minimumFractionDigits: 2 });
  if (f.concluida) {
    alert(`Correção aplicada: ${f.n} despesa(s) · ${eur} € passaram de "${f.origem}" para "${f.destino}".\nA Análise e o Orçamento já as contam na rúbrica orçamentada.`);
  } else {
    alert(`Não consegui concluir a correção das rúbricas: ${f.motivo || 'motivo desconhecido'}\n` +
      `Diagnóstico: ${JSON.stringify(f.diagnostico || {})}\nEnvia esta mensagem ao Claude.`);
  }
}

const MESES_ABREV = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
const MESES_LONGO = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const DIAS = ['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];

function dataHoje() {
  const d = new Date();
  return `${DIAS[d.getDay()]}, ${d.getDate()} de ${MESES_LONGO[d.getMonth()]}`;
}

/** Euros sem cêntimos para valores grandes nos rótulos curtos (ex.: 4 512 €). */
function eurCurto(c) {
  return Math.round((c || 0) / 100).toLocaleString('pt-PT') + ' €';
}

/** Sparkline SVG da evolução do saldo (pontos em cêntimos). */
function sparkline(pontos) {
  if (pontos.length < 2) return '';
  const W = 320, H = 56, P = 6;
  const vals = pontos.map(p => p.saldo_centimos);
  const min = Math.min(...vals), max = Math.max(...vals);
  const span = (max - min) || 1;
  const xy = vals.map((v, i) => [
    (i / (vals.length - 1)) * W,
    P + (1 - (v - min) / span) * (H - 2 * P),
  ]);
  const linha = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const [lx, ly] = xy[xy.length - 1];
  const primeiro = pontos[0].mes, meio = pontos[Math.floor(pontos.length / 2)].mes, ultimo = pontos[pontos.length - 1].mes;
  const lbl = m => MESES_ABREV[Number(m.slice(5, 7)) - 1];
  return `
    <svg class="ck-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Evolução do saldo bancário">
      <path d="${linha} L${W} ${H} L0 ${H} Z" fill="#DCE5F5"/>
      <path d="${linha}" fill="none" stroke="#1E54C7" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
      <circle cx="${lx}" cy="${ly}" r="4" fill="#1E54C7"/>
    </svg>
    <div class="ck-axis"><span>${lbl(primeiro)}</span><span>${lbl(meio)}</span><span>${lbl(ultimo)}</span></div>`;
}

/** Anel de percentagem. */
function anel(pct) {
  const r = 38, c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, pct || 0));
  return `
    <svg width="96" height="96" viewBox="0 0 96 96" role="img" aria-label="Cobrança do ano: ${v} por cento">
      <circle cx="48" cy="48" r="${r}" fill="none" stroke="#E1E6EF" stroke-width="10"/>
      <circle cx="48" cy="48" r="${r}" fill="none" stroke="#1E54C7" stroke-width="10" stroke-linecap="round"
        stroke-dasharray="${(c * v / 100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 48 48)"/>
      <text x="48" y="55" text-anchor="middle" font-size="22" font-weight="800" fill="#1A1F2E" font-family="inherit">${v}%</text>
    </svg>`;
}

/** Últimos 6 meses de entradas/saídas (pode atravessar o ano). */
async function ultimos6Meses() {
  const hoje = new Date();
  const ano = hoje.getFullYear();
  const mesesAlvo = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(ano, hoje.getMonth() - i, 1);
    mesesAlvo.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  const anos = [...new Set(mesesAlvo.map(m => m.slice(0, 4)))];
  const series = {};
  for (const a of anos) {
    for (const s of await analise.movimentosMensais(a)) series[s.mes] = s;
  }
  return mesesAlvo.map(m => series[m] || { mes: m, receitas_centimos: 0, despesas_centimos: 0 });
}

async function refreshSaldo(container, naoLidas = 0) {
  const el = container.querySelector('#home-kpis');
  if (!el) return;
  const year = new Date().getFullYear().toString();

  let kpis, evol, meses, atrasos, prest, agenda, tenants;
  try {
    [kpis, evol, meses, atrasos, prest, agenda, tenants] = await Promise.all([
      analise.kpisYTD(year),
      saldoBanco.evolucaoMensal(12),
      ultimos6Meses(),
      emAberto.quotasAtrasoTotal(),        // inclui anos anteriores (v2.15)
      emAberto.prestacoesAtraso().catch(() => []),
      manut.proximas(2).catch(() => []),
      store.listDocs('tenants'),
    ]);
  } catch (e) {
    el.innerHTML = `<div class="ck-card">Erro a carregar o painel: ${escapeHtml(e?.message || String(e))}</div>`;
    return;
  }

  // ── Saldo + variação face ao fim do mês anterior
  const saldo = kpis.saldoBancarioAtual_centimos;
  let varHTML = '';
  if (evol.length >= 2) {
    const ant = evol[evol.length - 2].saldo_centimos;
    if (ant) {
      const pct = ((saldo - ant) / Math.abs(ant)) * 100;
      const cls = pct >= 0 ? 'ck-pill-up' : 'ck-pill-down';
      varHTML = `<span class="ck-pill ${cls}">${pct >= 0 ? '+' : ''}${pct.toFixed(1).replace('.', ',')}% no mês</span>`;
    }
  }

  // ── Frações: barra verde/vermelha por ordem de fração
  const ativos = tenants.filter(t => !t.inativoEm).sort((a, b) => (a.id || '').localeCompare(b.id || ''));
  const emFalta = new Set(atrasos.map(a => a.tenantId));
  const totalFalta = atrasos.reduce((s, a) => s + (a.totalEmFalta || 0), 0);
  const barras = ativos.map(t =>
    `<span class="ck-seg ${emFalta.has(t.id) ? 'ck-seg-red' : 'ck-seg-green'}" title="${escapeHtml(t.fraction)}"></span>`).join('');

  // ── Entradas vs saídas
  const maxMov = Math.max(1, ...meses.flatMap(m => [m.receitas_centimos, m.despesas_centimos]));
  const h = v => Math.max(2, Math.round((v / maxMov) * 100));
  const colunas = meses.map(m => `
    <div class="ck-col" title="${MESES_ABREV[Number(m.mes.slice(5, 7)) - 1]}: entradas ${formatMoney(m.receitas_centimos)} · saídas ${formatMoney(m.despesas_centimos)}">
      <span class="ck-bar ck-bar-in" style="height:${h(m.receitas_centimos)}%"></span>
      <span class="ck-bar ck-bar-out" style="height:${h(m.despesas_centimos)}%"></span>
    </div>`).join('');
  const rotulos = meses.map(m => `<span>${MESES_ABREV[Number(m.mes.slice(5, 7)) - 1]}</span>`).join('');
  const mesAtual = meses[meses.length - 1];

  // ── Precisa de atenção
  const itens = [];
  if (atrasos.length) {
    itens.push({ cor: 'red', route: 'admin/avisos', icone: 'alerta',
      titulo: `${atrasos.length} condómino${atrasos.length > 1 ? 's' : ''} em atraso · ${formatMoney(totalFalta)}`,
      sub: `${atrasos.slice(0, 3).map(a => a.fraction).join(' · ')}${atrasos.length > 3 ? '…' : ''} · enviar aviso` });
  }
  if (prest.length) {
    const tp = prest.reduce((s, p) => s + (p.totalPendente || 0), 0);
    itens.push({ cor: 'amber', route: 'admin/planos', icone: 'plano',
      titulo: `Prestações em atraso · ${formatMoney(tp)}`,
      sub: `${prest.length} fração(ões) em planos de pagamento` });
  }
  for (const m of agenda) {
    const quando = m.estado === 'vencida' ? `vencida há ${Math.abs(m.diasAte)} dias`
      : (m.diasAte === 0 ? 'hoje' : `daqui a ${m.diasAte} dias`);
    itens.push({ cor: m.estado === 'vencida' ? 'red' : 'amber', route: 'admin/manutencao', icone: 'agenda',
      titulo: escapeHtml(m.nome), sub: `Agenda · ${m.proxima ? formatDate(m.proxima) : '—'} · ${quando}` });
  }
  if (naoLidas > 0) {
    itens.push({ cor: 'blue', route: 'admin/comunicacoes', icone: 'mail',
      titulo: `${naoLidas} comunicaç${naoLidas > 1 ? 'ões' : 'ão'} por ler`, sub: 'Comunicações' });
  }
  const ICONES = {
    alerta: '<path d="M12 8v5M12 17h.01"/><circle cx="12" cy="12" r="9"/>',
    plano: '<path d="M7 3h10v18l-5-3-5 3z"/>',
    agenda: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/>',
    mail: '<path d="M4 6h16v12H4z"/><path d="m4 7 8 6 8-6"/>',
  };
  const atencao = itens.length ? itens.map(i => `
    <a class="ck-alert ck-alert-${i.cor}" data-route="${i.route}" href="#">
      <span class="ck-alert-ic" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">${ICONES[i.icone]}</svg></span>
      <span class="ck-alert-txt"><strong>${i.titulo}</strong><span>${i.sub}</span></span>
      <span class="ck-alert-go" aria-hidden="true">›</span>
    </a>`).join('')
    : `<div class="ck-ok">✓ Tudo em dia. Nada pendente.</div>`;

  el.innerHTML = `
    <a class="ck-card ck-saldo" data-route="admin/banco" href="#">
      <div class="ck-row"><span class="ck-label">Saldo bancário</span>${varHTML}</div>
      <div class="ck-big">${formatMoney(saldo)}</div>
      ${sparkline(evol)}
    </a>

    <div class="ck-grid2">
      <a class="ck-card ck-center" data-route="admin/quotas" href="#">
        ${anel(kpis.taxaCobrancaYTD)}
        <strong>Cobrança ${year}</strong>
        <span class="ck-muted">${eurCurto(kpis.recebidoYTD_centimos)} de ${eurCurto(kpis.esperadoYTD_centimos)}</span>
      </a>
      <a class="ck-card" data-route="admin/em-aberto" href="#">
        <span class="ck-label">Em atraso</span>
        <div class="ck-mid ${atrasos.length ? 'ck-red' : 'ck-green'}">${atrasos.length}<span class="ck-of"> / ${ativos.length}</span></div>
        <div class="ck-segs" aria-label="${ativos.length - atrasos.length} frações em dia, ${atrasos.length} em atraso">${barras}</div>
        <span class="ck-muted">${atrasos.length ? formatMoney(totalFalta) + ' em falta' : 'Ninguém em atraso'}</span>
      </a>
    </div>

    <a class="ck-card" data-route="admin/analise" href="#">
      <div class="ck-row"><strong>Entradas vs saídas</strong><span class="ck-muted">últimos 6 meses</span></div>
      <div class="ck-chart" role="img" aria-label="Entradas e saídas dos últimos 6 meses">${colunas}</div>
      <div class="ck-chart-lbl">${rotulos}</div>
      <div class="ck-legend">
        <span><i class="ck-dot ck-dot-in"></i>Entradas</span>
        <span><i class="ck-dot ck-dot-out"></i>Saídas</span>
        <span class="ck-legend-r">${MESES_ABREV[Number(mesAtual.mes.slice(5, 7)) - 1]}: ${eurCurto(mesAtual.receitas_centimos)} / ${eurCurto(mesAtual.despesas_centimos)}</span>
      </div>
    </a>

    <section class="ck-card">
      <strong class="ck-h">Precisa de atenção</strong>
      <div class="ck-alerts">${atencao}</div>
    </section>

    <div class="ck-actions">
      <button class="ck-act ck-act-primary" data-action="registar-pagamento">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Quota</button>
      <button class="ck-act" data-action="nova-despesa">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>Pagamento</button>
      <button class="ck-act" data-route="admin/recibos">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M7 3h10v18l-5-3-5 3z"/></svg>Recibo</button>
    </div>
  `;

  el.querySelectorAll('[data-route]').forEach(node => {
    node.addEventListener('click', (e) => {
      e.preventDefault();
      router.navigate(node.dataset.route);
    });
  });
  el.querySelector('[data-action="registar-pagamento"]')?.addEventListener('click', () =>
    modalRP.open({ onSuccess: () => { refreshSaldo(container, naoLidas); resumoPublico.publicarAtual().catch(() => {}); } }));
  el.querySelector('[data-action="nova-despesa"]')?.addEventListener('click', () =>
    modalND.open({ onSuccess: () => { refreshSaldo(container, naoLidas); resumoPublico.publicarAtual().catch(() => {}); } }));
}

function escapeHtml(s) { return String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
