/**
 * Página: Fecho de Exercício · Admin · v2.15
 *
 * Assistente de passagem de ano em 5 passos:
 *   1. Verificar (só leitura · semáforo)
 *   2. Backup (obrigatório antes de gravar)
 *   3. Transitar  ┐
 *   4. Arquivar   ├─ num só botão "Fechar exercício"
 *   5. Trancar    ┘
 * Com o exercício fechado: resumo do retrato, relatório Excel e "Reabrir" (com motivo).
 */

import * as exercicio from '../../modules/exercicio.js';
import * as store from '../../store/local-store.js';
import * as auth from '../../auth/local-auth.js';
import * as router from '../router.js';
import * as reuniao from '../../modules/reuniao.js';
import * as exportReuniao from '../../modules/export-reuniao.js';
import { icon } from '../icons.js';
import { formatMoney } from '../../utils/format.js';
import * as dialogo from '../dialogo.js';

let containerRef = null;
const state = { ano: null, backupFeito: false, prep: null };

function anoPorDefeito() {
  const atual = exercicio.anoCorrente();
  // em janeiro–dezembro de 2027 o candidato natural é 2026; em 2026 é a pré-visualização de 2026
  return String(Math.max(2026, atual - 1));
}

export async function render(container) {
  containerRef = container;
  if (!state.ano) state.ano = anoPorDefeito();
  const anos = exercicio.anosDisponiveis({ desde: 2026 });
  if (!anos.includes(state.ano)) state.ano = anos[anos.length - 1];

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
      <main class="main main-pc pc-fecho">
        <div class="page-header">
          <div class="page-title">
            <button class="btn-home-circle" id="back-home">${icon('ic-home', 'btn-home-icon')}</button>
            <div>
              <div class="breadcrumb">Visão e Gestão · Passagem de ano</div>
              <h1>Fecho de Exercício</h1>
            </div>
          </div>
        </div>
        <div class="filters">
          <div class="filter-group">
            <label>Exercício</label>
            <select id="fx-ano">${await exercicio.opcoesAnoHTML(state.ano, { desde: 2026 })}</select>
          </div>
        </div>
        <div id="fx-body"><div style="padding:20px;color:#888">A calcular…</div></div>
      </main>
    </div>
  `;

  container.querySelector('#brand').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#back-home').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#fx-ano').addEventListener('change', (e) => {
    state.ano = e.target.value; state.backupFeito = false; renderBody();
  });

  await renderBody();
}

const card = (inner, extra = '') =>
  `<div style="background:#fff;border-radius:12px;box-shadow:0 1px 3px rgba(0,0,0,.06);padding:16px;margin-bottom:14px;${extra}">${inner}</div>`;

const titulo = (n, t) =>
  `<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
     <span style="display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;background:#1e3a8a;color:#fff;font-weight:700;font-size:13px">${n}</span>
     <span style="font-weight:700">${t}</span>
   </div>`;

async function renderBody() {
  const el = containerRef.querySelector('#fx-body');
  el.innerHTML = `<div style="padding:20px;color:#888">A calcular…</div>`;
  try {
    const info = await exercicio.infoExercicio(state.ano);
    if (info.estado === 'fechado') {
      el.innerHTML = htmlFechado(info);
      bindFechado(info);
      return;
    }
    state.prep = await exercicio.prepararFecho(state.ano);
    el.innerHTML = htmlAberto(state.prep, info);
    bindAberto(state.prep);
  } catch (e) {
    el.innerHTML = card(`<div style="color:#b3402f">Erro: ${esc(e?.message || String(e))}</div>`);
  }
}

// ───────────────────────── ANO ABERTO ─────────────────────────

function htmlAberto(p, info) {
  const ico = (k) => k.ok ? '✅' : (k.bloqueia ? '⛔' : '⚠️');
  const checks = p.checks.map(k => `
    <div style="display:flex;gap:10px;padding:7px 0;border-bottom:1px solid #f1f5f9;align-items:flex-start">
      <span style="width:22px;flex:none">${ico(k)}</span>
      <span style="flex:1;font-size:14px">${esc(k.texto)}
        ${k.acao === 'provisorias' ? `<br><button class="btn" id="fx-prov" style="margin-top:8px">Usar quotas ${p.ano} como provisórias de ${p.anoSeguinte}</button>` : ''}
      </span>
    </div>`).join('');

  const s = p.saldo;
  const linha = (l, v, forte) =>
    `<div style="display:flex;justify-content:space-between;padding:4px 0;${forte ? 'font-weight:700;border-top:1px solid #e5e7eb;margin-top:4px;padding-top:8px' : ''}"><span>${l}</span><span>${v}</span></div>`;

  const dividas = p.dividas.length
    ? p.dividas.map(d => `<div style="display:flex;justify-content:space-between;padding:4px 0;font-size:14px">
        <span>${esc(d.fraction)} · ${esc(d.tenantName || '')} <span style="color:#888">(${esc(d.detalhe || '')})</span></span>
        <span style="color:#b3402f">${formatMoney(d.valor_centimos)}</span></div>`).join('')
    : `<div style="color:#2f7d4f;font-size:14px">Sem quotas de ${p.ano} em falta.</div>`;

  const hist = (info.historico || []).length ? `<div style="font-size:12px;color:#888;margin-top:8px">Histórico: ${
    info.historico.map(h => `${h.acao} em ${String(h.em).slice(0, 10)}${h.por ? ' por ' + esc(h.por) : ''}${h.motivo ? ' · ' + esc(h.motivo) : ''}`).join(' · ')}</div>` : '';

  const podeGravar = p.podeFechar && state.backupFeito;

  return `
    ${card(`<div style="font-size:14px;color:#334155">
        Exercício <strong>${p.ano}</strong> · <span style="color:#2f7d4f;font-weight:600">aberto</span>.
        O fecho grava o saldo inicial de ${p.anoSeguinte}, arquiva um retrato de ${p.ano} e tranca o ano (só consulta).
        Os dados não saem do sítio: continuam visíveis escolhendo ${p.ano} nos seletores.${hist}</div>`, 'background:#f8fafc')}

    ${card(titulo(1, 'Verificar') + checks)}

    ${card(`
      <div style="font-weight:700;margin-bottom:8px">O que vai ser gravado</div>
      ${linha(`Saldo inicial ${p.ano}`, formatMoney(s.saldoInicial))}
      ${linha('Receitas', formatMoney(s.receitas))}
      ${linha('Despesas', '−' + formatMoney(s.despesas))}
      ${linha(`Saldo final ${p.ano} → saldo inicial ${p.anoSeguinte}`, formatMoney(s.saldo), true)}
      ${p.saldoConhecido ? linha(`Saldo real BPI (${esc(p.saldoConhecido.data || '')})`, formatMoney(p.saldoConhecido.total_centimos)) : ''}
      ${p.diferenca !== null ? linha('Diferença (BPI − calculado)', formatMoney(p.diferenca)) : ''}
      <div style="font-weight:700;margin:14px 0 6px">Numeração</div>
      ${linha(`Último recibo ${p.ano}`, esc(p.numeracao.ultimoRecibo))}
      ${linha(`Última declaração ${p.ano}`, esc(p.numeracao.ultimaDeclaracao))}
      ${linha(`Próximo recibo`, `<strong>${esc(p.numeracao.proximoRecibo)}</strong>`)}
      <div style="font-weight:700;margin:14px 0 6px">Quotas de ${p.ano} em falta (transitam como dívida)</div>
      ${dividas}
    `)}

    ${card(titulo(2, 'Backup') + `
      <div style="font-size:14px;color:#334155;margin-bottom:10px">Obrigatório antes de fechar. Guarda o ficheiro no Google Drive.</div>
      <button class="btn ${state.backupFeito ? '' : 'primary'}" id="fx-backup">${state.backupFeito ? '✓ Backup feito · fazer outro' : 'Descarregar backup completo'}</button>
    `)}

    ${card(titulo(3, 'Fechar exercício') + `
      <div style="font-size:14px;color:#334155;margin-bottom:10px">
        Transita o saldo, arquiva o retrato de ${p.ano} e tranca o ano.
        Pagamentos de meses de ${p.ano} recebidos depois continuam a poder ser registados (recibo com data de ${p.anoSeguinte}).
      </div>
      <button class="btn primary" id="fx-fechar" ${podeGravar ? '' : 'disabled style="opacity:.5;cursor:not-allowed"'}>Fechar exercício ${p.ano}</button>
      ${!p.podeFechar ? `<div style="font-size:13px;color:#b3402f;margin-top:8px">Resolve os pontos ⛔ do passo 1.</div>`
        : !state.backupFeito ? `<div style="font-size:13px;color:#888;margin-top:8px">Faz primeiro o backup (passo 2).</div>` : ''}
      <div id="fx-msg" style="margin-top:10px"></div>
    `)}
  `;
}

function bindAberto(p) {
  const operador = auth.getSession()?.operatorName || null;

  containerRef.querySelector('#fx-prov')?.addEventListener('click', async () => {
    if (!await dialogo.confirmar(
      `Copiar a quota mensal de ${p.ano} de cada fração para ${p.anoSeguinte}, marcada como PROVISÓRIA?\n\n` +
      `Fica assim até a assembleia aprovar o orçamento ${p.anoSeguinte} na página Orçamento.`)) return;
    try {
      const r = await exercicio.definirQuotasProvisorias(p.anoSeguinte, p.ano, operador);
      await dialogo.avisar(`✓ Quotas provisórias definidas em ${r.copiadas} fração(ões).`);
      renderBody();
    } catch (e) { await dialogo.avisar('Erro: ' + (e?.message || e)); }
  });

  containerRef.querySelector('#fx-backup')?.addEventListener('click', async () => {
    const btn = containerRef.querySelector('#fx-backup');
    btn.disabled = true; btn.textContent = 'A preparar backup…';
    try {
      const n = await descarregarBackup(`backup-AR24-fecho${p.ano}-${new Date().toISOString().slice(0, 10)}.json`);
      state.backupFeito = true;
      await dialogo.avisar(`✓ Backup descarregado · ${n} documentos.`);
    } catch (e) {
      await dialogo.avisar('Erro no backup: ' + (e?.message || e));
    }
    renderBody();
  });

  containerRef.querySelector('#fx-fechar')?.addEventListener('click', async () => {
    if (!p.podeFechar || !state.backupFeito) return;
    const ok = await dialogo.pedir(
      `Vais fechar o exercício ${p.ano}.\n\n` +
      `• Saldo inicial ${p.anoSeguinte}: ${formatMoney(p.saldo.saldo)}\n` +
      `• ${p.ano} fica só de consulta\n\n` +
      `Para confirmar escreve FECHAR ${p.ano}`);
    const msg = containerRef.querySelector('#fx-msg');
    if (ok === null) return;  // cancelou
    if (ok.replace(/\s+/g, ' ').trim().toUpperCase() !== `FECHAR ${p.ano}`) {
      msg.innerHTML = `<div style="color:#b3402f">Texto de confirmação diferente de "FECHAR ${p.ano}". Nada foi gravado · tenta de novo.</div>`;
      return;
    }
    msg.innerHTML = `<div style="color:#888">A fechar…</div>`;
    try {
      await exercicio.executarFecho(p.ano, operador);
      state.backupFeito = false;
      await renderBody();
      await dialogo.avisar(`✓ Exercício ${p.ano} fechado. Próximo recibo: ${p.numeracao.proximoRecibo}.`);
    } catch (e) {
      msg.innerHTML = `<div style="color:#b3402f;white-space:pre-line">${esc(e?.message || String(e))}</div>`;
    }
  });
}

// ───────────────────────── ANO FECHADO ─────────────────────────

function htmlFechado(info) {
  const r = info.retrato;
  const s = r?.saldo || {};
  const linha = (l, v, forte) =>
    `<div style="display:flex;justify-content:space-between;padding:4px 0;${forte ? 'font-weight:700' : ''}"><span>${l}</span><span>${v}</span></div>`;
  const hist = (info.historico || []).map(h =>
    `<div style="font-size:13px;color:#555;padding:2px 0">${esc(h.acao)} · ${String(h.em).slice(0, 16).replace('T', ' ')}${h.por ? ' · ' + esc(h.por) : ''}${h.motivo ? ' · motivo: ' + esc(h.motivo) : ''}</div>`).join('');
  return `
    ${card(`<div style="font-size:15px"><strong>Exercício ${state.ano} fechado</strong> · só consulta.</div>
      <div style="font-size:13px;color:#666;margin-top:4px">Os dados continuam visíveis escolhendo ${state.ano} nos seletores de ano.</div>`, 'background:#f0fdf4')}
    ${r ? card(`
      <div style="font-weight:700;margin-bottom:8px">Retrato do fecho</div>
      ${linha('Saldo inicial', formatMoney(s.inicial_centimos))}
      ${linha('Receitas', formatMoney(s.receitas_centimos))}
      ${linha('Despesas', '−' + formatMoney(s.despesas_centimos))}
      ${linha('Saldo final', formatMoney(s.final_centimos), true)}
      ${s.bpi_centimos != null ? linha(`Saldo BPI (${esc(s.bpiData || '')})`, formatMoney(s.bpi_centimos)) : ''}
      ${s.diferenca_centimos ? linha('Diferença registada', formatMoney(s.diferenca_centimos)) : ''}
      ${linha('Quotas recebidas', formatMoney(r.quotas?.totalRecebido_centimos))}
      ${linha('Recibos', `${esc(r.numeracao?.ultimoRecibo || '—')} (último)`)}
      ${linha('Quotas em falta no fecho', String((r.dividas || []).length) + ' fração(ões)')}
      <div style="font-size:12px;color:#888;margin-top:8px">Fechado em ${String(r.fechadoEm).slice(0, 10)}${r.fechadoPor ? ' por ' + esc(r.fechadoPor) : ''} · app ${esc(r.versaoApp || '')}</div>
    `) : ''}
    ${card(`
      <button class="btn primary" id="fx-relatorio">Relatório de Contas ${state.ano} (Excel)</button>
      <div style="font-size:13px;color:#666;margin-top:6px">Mesmo ficheiro da Preparação da Reunião, para enviar aos condóminos.</div>
    `)}
    ${card(`
      <div style="font-weight:700;margin-bottom:6px">Histórico</div>${hist || '<div style="color:#888;font-size:13px">—</div>'}
      <button class="btn" id="fx-reabrir" style="margin-top:12px">Reabrir exercício ${state.ano}</button>
    `)}
  `;
}

function bindFechado() {
  const operador = auth.getSession()?.operatorName || null;
  containerRef.querySelector('#fx-relatorio')?.addEventListener('click', async () => {
    try {
      const d = await reuniao.prepararDados(state.ano);
      await exportReuniao.exportarReuniao(d, { incluirNomes: false });
    } catch (e) { await dialogo.avisar('Erro ao gerar o relatório: ' + (e?.message || e)); }
  });
  containerRef.querySelector('#fx-reabrir')?.addEventListener('click', async () => {
    const motivo = await dialogo.pedir(`Motivo para reabrir ${state.ano} (fica registado):`);
    if (motivo === null) return;
    try {
      await exercicio.reabrir(state.ano, motivo, operador);
      await dialogo.avisar(`Exercício ${state.ano} reaberto. Depois de corrigir, volta a fechá-lo aqui.`);
      renderBody();
    } catch (e) { await dialogo.avisar('Erro: ' + (e?.message || e)); }
  });
}

// ───────────────────────── HELPERS ─────────────────────────

async function descarregarBackup(filename) {
  const dump = await store.exportAll();
  const total = Object.values(dump).reduce((s, v) => s + (Array.isArray(v) ? v.length : 0), 0);
  if (total === 0) throw new Error('backup vazio — verifica a ligação ao Firestore.');
  const json = JSON.stringify(dump, null, 2);
  try {
    const file = new File([json], filename, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Backup AR24' });
      return total;
    }
  } catch (err) {
    if (err && err.name === 'AbortError') throw new Error('partilha cancelada.');
  }
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
  return total;
}

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
