/**
 * Página: Assembleia › Reuniões · Admin · v2.28.26
 *
 * Lista de reuniões e, dentro de cada uma, 7 passos:
 *   1 Convocatória · 2 Presenças · 3 Contas · 4 Orçamento (por secção) ·
 *   5 Administração (uma ou mais listas) · 6 Outros pontos · 7 Ata provisória
 * Votos: 1 por fração presente/representada. O resultado calculado é confirmado
 * pela administração. O portal só mostra o que for publicado.
 */

import * as store from '../../store/local-store.js';
import * as router from '../router.js';
import * as auth from '../../auth/local-auth.js';
import * as R from '../../modules/reunioes.js';
import * as reuniao from '../../modules/reuniao.js';
import * as orcamento from '../../modules/orcamento.js';
import * as anexos from '../../modules/ata-anexos.js';
import * as modalAprovar from '../modal-aprovar-orcamento.js';
import { exportarReuniao } from '../../modules/export-reuniao.js';
import { icon } from '../icons.js';
import { formatMoney, formatDate, parseMoney } from '../../utils/format.js';
import { escHtml } from '../../utils/html.js';
import * as dialogo from '../dialogo.js';

const PASSOS = ['Convocatória', 'Presenças', 'Contas', 'Orçamento', 'Administração', 'Outros pontos', 'Ata'];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ESTADOS = { preparacao: ['Em preparação', 'neu'], convocada: ['Convocada', 'warn'], em_curso: ['Em curso', 'warn'], realizada: ['Realizada', 'ok'] };

let state = { id: null, passo: 0, sec: 'despesas', r: null, lista: [], dados: null, orc: null };
let root = null;
let tGuardar = null;

export async function render(container) {
  root = container;
  container.innerHTML = `
    <div class="app">
      <header class="header">
        <div class="brand" id="brand">
          <div class="brand-mark">${icon('logo-mark', 'brand-mark-svg')}</div>
          <div class="brand-text"><div class="name">Gestão do Condomínio AR24</div><div class="sub">Av. Amália Rodrigues · 24</div></div>
        </div>
        <div class="header-actions">
          <button class="btn-hamburger" id="hamburger"><span class="hl"></span><span class="hl"></span><span class="hl"></span></button>
        </div>
      </header>
      <main class="main main-pc pc-reu" id="reu-main"><div class="dh-card">A carregar…</div></main>
    </div>`;
  container.querySelector('#brand').addEventListener('click', () => router.navigate('admin/home'));
  state.lista = await R.fracoes();
  if (state.id) await abrir(state.id); else await desenharLista();
}

// ───────────────────────── LISTA ─────────────────────────

async function desenharLista() {
  state.id = null; state.r = null;
  const reunioes = await R.listar();
  const main = root.querySelector('#reu-main');
  main.className = 'main main-pc pc-reu';
  main.innerHTML = `
    <div class="page-header"><div class="page-title">
      <button class="btn-home-circle" id="back-home">${icon('ic-home', 'btn-home-icon')}</button>
      <div><div class="breadcrumb">Assembleia</div><h1>Reuniões</h1></div>
      <button class="btn primary" id="btn-nova" style="margin-left:auto">+ Nova reunião</button>
    </div></div>
    <div id="reu-nova"></div>
    ${reunioes.length ? reunioes.map(r => {
      const [et, ec] = r.ata?.estado === 'assinada' ? ['Concluída · ata assinada', 'ok'] : (ESTADOS[r.estado] || ESTADOS.preparacao);
      return `<a href="#" class="dh-card reu-item" data-id="${r.id}">
        <div><div class="n16">Assembleia ${r.tipo === 'extraordinaria' ? 'extraordinária' : 'ordinária'} · ${formatDate(r.data)} · ${esc(r.hora)}</div>
        <div class="dh-mut">${r.pontos.map(p => esc(p.titulo)).slice(0, 3).join(' · ')}${r.pontos.length > 3 ? ` · +${r.pontos.length - 3}` : ''}</div></div>
        <span class="dg-chip ${ec === 'ok' ? 'dg-chip-ok' : ec === 'warn' ? 'reu-chip-warn' : ''}">${et}</span></a>`;
    }).join('') : '<div class="dh-card dh-mut">Ainda não há reuniões. Crie a próxima assembleia em "+ Nova reunião".</div>'}
    <div class="dh-card dh-mut" style="margin-top:12px">A exportação Excel com todos os dados do ano continua disponível no passo "Contas" de cada reunião.</div>`;
  main.querySelector('#back-home').addEventListener('click', () => router.navigate('admin/home'));
  main.querySelectorAll('.reu-item').forEach(a => a.addEventListener('click', (e) => { e.preventDefault(); state.passo = 0; abrir(a.dataset.id); }));
  main.querySelector('#btn-nova').addEventListener('click', () => {
    const hoje = new Date();
    const prox = `${hoje.getFullYear() + (hoje.getMonth() >= 6 ? 1 : 0)}-01-22`;
    main.querySelector('#reu-nova').innerHTML = `
      <div class="dh-card" style="margin-bottom:12px">
        <div class="field-row">
          <div class="field"><label>Data</label><input type="date" id="n-data" value="${prox}"></div>
          <div class="field"><label>Hora</label><input type="time" id="n-hora" value="21:00"></div>
          <div class="field"><label>2.ª convocatória</label><input type="time" id="n-hora2" value="21:30"></div>
        </div>
        <div class="field-row">
          <div class="field"><label>Local</label><input type="text" id="n-local" value="Sala do condomínio"></div>
          <div class="field"><label>Tipo</label><select id="n-tipo"><option value="ordinaria">Ordinária (contas, orçamento, administração)</option><option value="extraordinaria">Extraordinária (só pontos livres)</option></select></div>
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn ghost" id="n-cancel">Cancelar</button><button class="btn primary" id="n-criar">Criar reunião</button></div>
      </div>`;
    main.querySelector('#n-cancel').addEventListener('click', () => { main.querySelector('#reu-nova').innerHTML = ''; });
    main.querySelector('#n-criar').addEventListener('click', async () => {
      try {
        const r = await R.criar({ data: val('#n-data'), hora: val('#n-hora'), hora2: val('#n-hora2'), local: val('#n-local'), tipo: val('#n-tipo') }, auth.getSession()?.operatorName);
        state.passo = 0; await abrir(r.id);
      } catch (e) { await dialogo.avisar('Erro: ' + e.message); }
    });
  });
}

const val = (sel) => root.querySelector(sel)?.value ?? '';

// ───────────────────────── DETALHE ─────────────────────────

async function abrir(id) {
  const r = await R.obter(id);
  if (!r) { state.id = null; return desenharLista(); }
  state.id = id; state.r = r;
  state.dados = null; state.orc = null;
  await desenharDetalhe();
}

/** v2.28.27 · Leva o resultado das votações para o orçamento (rascunho). */
async function sincronizarOrc() {
  try {
    const res = await R.sincronizarOrcamento(state.r, orcamento);
    state.dados = null;
    if (!res.ok && res.motivo === 'aprovado') await dialogo.avisar(`O orçamento de ${state.r.anoOrcamento} já está aprovado, por isso não foi alterado. Para refletir esta votação, abra Assembleia › Orçamento e use "Editar como nova versão".`);
  } catch (e) { console.warn('[reunioes] sincronizar orçamento:', e); await dialogo.avisar('Não foi possível atualizar o orçamento: ' + (e.message || e)); }
}

function idsVotantes() { return R.votantes(state.r, state.lista).map(f => f.id); }

function estadoPasso(i) {
  const r = state.r; const ids = idsVotantes();
  const pt = (tipo) => r.pontos.find(p => p.tipo === tipo);
  if (i === 0) return r.publicacao?.convocatoria ? 'ok' : 'no';
  if (i === 1) return ids.length ? 'ok' : 'no';
  if (i === 2) { const p = pt('contas'); return !p ? 'na' : p.resultadoConfirmado ? (p.resultadoConfirmado === 'aprovado' ? 'ok' : 'bad') : 'no'; }
  if (i === 3) { const p = pt('orcamento'); if (!p) return 'na'; const res = R.resultadoPonto(p, ids); return res.decidido ? 'ok' : res.estado === 'parcial' ? 'part' : 'no'; }
  if (i === 4) { const p = pt('administracao'); return !p ? 'na' : p.resultadoConfirmado ? 'ok' : 'no'; }
  if (i === 5) { const ls = r.pontos.filter(p => p.tipo === 'livre'); return ls.length && ls.every(p => !p.comVotacao || p.resultadoConfirmado) ? 'ok' : 'no'; }
  if (i === 6) return r.ata ? (r.ata.estado === 'assinada' ? 'ok' : 'part') : 'no';
  return 'no';
}

async function desenharDetalhe() {
  const r = state.r;
  const main = root.querySelector('#reu-main');
  main.className = 'main main-pc pc-reu pc-reu-det';
  const pub = r.publicacao || {};
  const linhaPub = (k, nome) => `<label class="reu-pub"><input type="checkbox" data-pub="${k}" ${pub[k] ? 'checked' : ''}><span>${nome}</span><span class="dg-chip ${pub[k] ? 'dg-chip-ok' : ''}">${pub[k] ? 'Publicado' : 'Por publicar'}</span></label>`;
  const travada = r.ata?.estado === 'assinada';
  main.innerHTML = `
    <div class="reu-grid">
      <aside class="dh-card reu-side">
        <button class="btn ghost" id="reu-voltar" style="align-self:flex-start">‹ Reuniões</button>
        <div><div class="dh-lbl">Assembleia ${r.tipo === 'extraordinaria' ? 'extraordinária' : 'ordinária'}</div>
          <div class="n16">${formatDate(r.data)} · ${esc(r.hora)}</div><div class="dh-mut">${esc(r.local)}</div></div>
        <select id="reu-estado" class="reu-estado" ${travada ? 'disabled' : ''}>${Object.entries(ESTADOS).map(([k, [t]]) => `<option value="${k}" ${r.estado === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
        <nav class="reu-steps">${PASSOS.map((p, i) => {
          const e = estadoPasso(i);
          if (e === 'na') return '';
          return `<button class="reu-step ${i === state.passo ? 'on' : ''}" data-passo="${i}"><span class="reu-dot ${e}">${e === 'ok' ? '✓' : e === 'bad' ? '✕' : i + 1}</span>${p}</button>`;
        }).join('')}</nav>
        <div class="reu-pubbox"><span class="dh-lbl">Portal dos condóminos</span>
          ${linhaPub('convocatoria', 'Convocatória')}${linhaPub('orcamento', 'Orçamento proposto')}${linhaPub('resultados', 'Resultados')}${linhaPub('ata', 'Ata')}
          <div class="dh-mut" style="margin-top:4px">Marque o que os condóminos podem ver em Assembleia e orçamento. Depois de marcado, as alterações atualizam-se sozinhas.</div>
          <span class="dh-mut" id="reu-pubmsg"></span></div>
      </aside>
      <section class="reu-main" id="reu-passo"><div class="dh-card">A carregar…</div></section>
    </div>`;
  main.querySelector('#reu-voltar').addEventListener('click', () => desenharLista());
  main.querySelector('#reu-estado').addEventListener('change', async (e) => { r.estado = e.target.value; await guardarJa(); });
  main.querySelectorAll('.reu-step').forEach(b => b.addEventListener('click', () => { state.passo = Number(b.dataset.passo); desenharDetalhe(); }));
  main.querySelectorAll('[data-pub]').forEach(cb => cb.addEventListener('change', async () => {
    r.publicacao = { ...(r.publicacao || {}), [cb.dataset.pub]: cb.checked };
    if (cb.dataset.pub === 'ata' && cb.checked && !r.ata) { await dialogo.avisar('Gere primeiro a ata no passo 7.'); cb.checked = false; r.publicacao.ata = false; return; }
    await guardarJa(); await publicarPortal(); desenharDetalhe();
  }));
  const el = main.querySelector('#reu-passo');
  try { await [passoConvocatoria, passoPresencas, passoContas, passoOrcamento, passoAdministracao, passoOutros, passoAta][state.passo](el); }
  catch (e) { console.error(e); el.innerHTML = `<div class="dh-card">Erro: ${esc(e.message)}</div>`; }
}

async function guardarJa() { await R.guardar(state.r); }   // mantém o mesmo objeto (os ecrãs guardam referências)
function guardarDepois() { clearTimeout(tGuardar); tGuardar = setTimeout(() => guardarJa().catch(e => console.warn(e)), 600); }

async function publicarPortal() {
  const msg = root.querySelector('#reu-pubmsg');
  try {
    let orcPub = null;
    if (state.r.publicacao?.orcamento) {
      const d = await dadosReuniao();
      orcPub = R.orcamentoParaPortal(d?.orcamentoSeguinte, state.lista);
    }
    await R.publicar(state.r, { lista: state.lista, orcamento: orcPub });
    if (msg) msg.textContent = 'Portal atualizado.';
  } catch (e) { if (msg) msg.textContent = 'Erro ao publicar: ' + (e.code || e.message); }
}

async function dadosReuniao() {
  if (!state.dados) state.dados = await reuniao.prepararDados(state.r.anoContas);
  return state.dados;
}

function cabecalho(lbl, titulo, extra = '') {
  return `<div class="row-sb"><div><span class="dh-lbl">${lbl}</span><h2 class="reu-h">${esc(titulo)}</h2></div><div class="reu-acts">${extra}</div></div>`;
}

// ───────────────────────── PAINEL DE VOTAÇÃO ─────────────────────────

/**
 * @param {object} alvo objeto com votos/resultadoConfirmado/descricaoVoto/comentarios
 * @param {string} titulo
 */
function painelVoto(alvo, titulo, travada) {
  const ids = idsVotantes();
  const c = R.resultadoSimples(alvo.votos, ids);
  const cls = { aprovado: 'ok', rejeitado: 'bad', empate: 'warn', incompleto: 'neu' }[c.estado];
  const linhas = state.lista.filter(f => ids.includes(f.id)).map(f => {
    const v = alvo.votos?.[f.id];
    return `<tr><td><span class="sim-letra">${esc(f.letra)}</span>${esc(f.fraction)}</td><td class="reu-vbtns">
      ${[['favor', 'A favor', 'ok'], ['contra', 'Contra', 'bad'], ['abstencao', 'Abstenção', 'warn']].map(([k, t, cc]) => `<button class="reu-v ${v === k ? cc : ''}" data-f="${f.id}" data-v="${k}" ${travada ? 'disabled' : ''}>${t}</button>`).join('')}
    </td></tr>`;
  }).join('');
  return `<div class="dh-card reu-voto" data-alvo>
    <div class="row-sb"><span class="dh-lbl">${esc(titulo)}</span><span class="dh-mut">1 voto por fração</span></div>
    ${ids.length ? `<div class="reu-todos"><button class="btn ghost" data-todos="favor" ${travada ? 'disabled' : ''}>Todos a favor</button><button class="btn ghost" data-todos="" ${travada ? 'disabled' : ''}>Limpar</button></div>
    <table class="reu-vt">${linhas}</table>` : '<div class="dh-mut">Marque primeiro as presenças (passo 2).</div>'}
    <div class="reu-res ${cls}"><b>${esc(c.texto)}</b><span>calculado</span></div>
    <div class="reu-conf"><span class="dh-lbl">Decisão da assembleia</span>
      <button class="btn ${alvo.resultadoConfirmado === 'aprovado' ? 'reu-ok' : ''}" data-conf="aprovado" ${travada ? 'disabled' : ''}>✓ Aprovado</button>
      <button class="btn ${alvo.resultadoConfirmado === 'rejeitado' ? 'reu-bad' : ''}" data-conf="rejeitado" ${travada ? 'disabled' : ''}>✕ Rejeitado</button>
      ${alvo.resultadoConfirmado ? `<button class="btn ghost" data-conf="" ${travada ? 'disabled' : ''}>Anular</button>` : ''}</div>
    <div class="field"><label>Descrição do voto (entra na ata)</label><textarea data-txt="descricaoVoto" rows="2" ${travada ? 'disabled' : ''}>${esc(alvo.descricaoVoto)}</textarea></div>
    <div class="field"><label>Comentários</label><textarea data-txt="comentarios" rows="2" ${travada ? 'disabled' : ''}>${esc(alvo.comentarios)}</textarea></div>
  </div>`;
}

function ligarVoto(el, alvo, aoConfirmar) {
  const box = el.querySelector('[data-alvo]');
  if (!box) return;
  box.querySelectorAll('.reu-v').forEach(b => b.addEventListener('click', async () => {
    alvo.votos = { ...(alvo.votos || {}), [b.dataset.f]: alvo.votos?.[b.dataset.f] === b.dataset.v ? null : b.dataset.v };
    await guardarJa(); desenharDetalhe();
  }));
  box.querySelectorAll('[data-todos]').forEach(b => b.addEventListener('click', async () => {
    const v = b.dataset.todos || null;
    alvo.votos = Object.fromEntries(idsVotantes().map(id => [id, v]));
    await guardarJa(); desenharDetalhe();
  }));
  box.querySelectorAll('[data-conf]').forEach(b => b.addEventListener('click', async () => {
    alvo.resultadoConfirmado = b.dataset.conf || null;
    await guardarJa();
    if (aoConfirmar) await aoConfirmar(alvo.resultadoConfirmado);
    if (state.r.publicacao?.resultados || state.r.publicacao?.orcamento) await publicarPortal();
    desenharDetalhe();
  }));
  box.querySelectorAll('[data-txt]').forEach(t => t.addEventListener('input', () => { alvo[t.dataset.txt] = t.value; guardarDepois(); }));
}

// ───────────────────────── 1. CONVOCATÓRIA ─────────────────────────

async function passoConvocatoria(el) {
  const r = state.r; const trav = r.ata?.estado === 'assinada';
  el.innerHTML = `${cabecalho('Passo 1', 'Convocatória')}
    <div class="dh-card">
      <div class="field-row">
        <div class="field"><label>Data</label><input type="date" data-k="data" value="${esc(r.data)}" ${trav ? 'disabled' : ''}></div>
        <div class="field"><label>Hora</label><input type="time" data-k="hora" value="${esc(r.hora)}" ${trav ? 'disabled' : ''}></div>
        <div class="field"><label>2.ª convocatória</label><input type="time" data-k="hora2" value="${esc(r.hora2 || '')}" ${trav ? 'disabled' : ''}></div>
      </div>
      <div class="field"><label>Local</label><input type="text" data-k="local" value="${esc(r.local)}" ${trav ? 'disabled' : ''}></div>
    </div>
    <div class="dh-card"><div class="row-sb"><span class="dh-lbl">Ordem de trabalhos</span><span class="dh-mut">os pontos novos acrescentam-se no passo 6</span></div>
      <ol class="reu-ot">${r.pontos.map(p => `<li>${esc(p.titulo)}${p.comVotacao ? '' : ' <span class="dh-mut">(informativo)</span>'}</li>`).join('')}</ol>
      <div class="dh-mut">Contas de ${esc(r.anoContas)} · orçamento de ${esc(r.anoOrcamento)}. Marque "Convocatória" no quadro do portal para os condóminos a verem.</div>
    </div>
    <div class="dh-card" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <button class="btn" id="conv-print">Imprimir convocatória</button>
      <button class="btn danger" id="conv-apagar" ${trav ? 'disabled' : ''} style="margin-left:auto">Apagar reunião</button>
    </div>`;
  el.querySelectorAll('[data-k]').forEach(i => i.addEventListener('change', async () => { r[i.dataset.k] = i.value; await guardarJa(); if (r.publicacao?.convocatoria) await publicarPortal(); }));
  el.querySelector('#conv-print').addEventListener('click', () => imprimir(`Convocatória`, `
    <p>Nos termos do Art. 1432 do Código Civil, convocam-se os condóminos para a Assembleia Geral ${r.tipo === 'extraordinaria' ? 'extraordinária' : 'ordinária'}
    do condomínio, a realizar no dia ${formatDate(r.data)}, pelas ${esc(r.hora)} horas, em ${esc(r.local)}${r.hora2 ? `. Não havendo quórum, a assembleia reunirá em 2.ª convocatória às ${esc(r.hora2)} horas, no mesmo local` : ''}, com a seguinte ordem de trabalhos:</p>
    <ol>${r.pontos.map(p => `<li>${esc(p.titulo)}</li>`).join('')}</ol><p style="margin-top:40px">A Administração</p>`));
  el.querySelector('#conv-apagar').addEventListener('click', async () => {
    if (!await dialogo.confirmar('Apagar esta reunião e tudo o que foi registado nela? Não pode ser desfeito.')) return;
    try { await R.apagar(r.id); desenharLista(); } catch (e) { await dialogo.avisar(e.message); }
  });
}

// ───────────────────────── 2. PRESENÇAS ─────────────────────────

async function passoPresencas(el) {
  const r = state.r; const trav = r.ata?.estado === 'assinada';
  const q = R.quorum(r, state.lista);
  el.innerHTML = `${cabecalho('Passo 2', 'Presenças', `<button class="btn ghost" id="pr-todos" ${trav ? 'disabled' : ''}>Todos presentes</button>`)}
    <div class="reu-kpis">
      <div class="dh-card"><span class="dh-lbl">Frações presentes ou representadas</span><div class="dh-big">${q.presentes} / ${q.total}</div></div>
      <div class="dh-card"><span class="dh-lbl">Votos disponíveis</span><div class="dh-big">${q.presentes}</div><div class="dh-mut">1 voto por fração</div></div>
      <div class="dh-card ${q.maioria ? 'reu-okbox' : 'reu-warnbox'}"><span class="dh-lbl">Quórum</span><div class="n16">${q.maioria ? '✓ Maioria das frações presente' : 'Sem maioria das frações'}</div><div class="dh-mut">Regra da 1.ª / 2.ª convocatória a confirmar pela administração</div></div>
    </div>
    <div class="dh-card"><table class="sim-tabela reu-pres"><thead><tr><th>Fração</th><th>Estado</th><th>Representada por</th></tr></thead><tbody>
      ${state.lista.map(f => { const p = r.presencas?.[f.id] || {}; return `<tr><td><span class="sim-letra">${esc(f.letra)}</span>${esc(f.fraction)}</td>
        <td class="reu-vbtns">${[['presente', 'Presente', 'ok'], ['representada', 'Representada', 'acs'], ['ausente', 'Ausente', 'bad']].map(([k, t, c]) => `<button class="reu-v ${p.estado === k ? c : ''}" data-f="${f.id}" data-e="${k}" ${trav ? 'disabled' : ''}>${t}</button>`).join('')}</td>
        <td>${p.estado === 'representada' ? `<input type="text" class="reu-por" data-f="${f.id}" value="${esc(p.por || '')}" placeholder="ex: procuração ao 2.º Esq" ${trav ? 'disabled' : ''}>` : ''}</td></tr>`; }).join('')}
    </tbody></table></div>`;
  el.querySelectorAll('[data-e]').forEach(b => b.addEventListener('click', async () => {
    r.presencas = { ...(r.presencas || {}), [b.dataset.f]: { ...(r.presencas?.[b.dataset.f] || {}), estado: b.dataset.e } };
    await guardarJa(); desenharDetalhe();
  }));
  el.querySelectorAll('.reu-por').forEach(i => i.addEventListener('input', () => { r.presencas[i.dataset.f].por = i.value; guardarDepois(); }));
  el.querySelector('#pr-todos')?.addEventListener('click', async () => {
    r.presencas = Object.fromEntries(state.lista.map(f => [f.id, { estado: 'presente' }]));
    await guardarJa(); desenharDetalhe();
  });
}

// ───────────────────────── 3. CONTAS ─────────────────────────

async function passoContas(el) {
  const r = state.r; const pt = r.pontos.find(p => p.tipo === 'contas'); const trav = r.ata?.estado === 'assinada';
  el.innerHTML = `${cabecalho('Passo 3', pt.titulo)}<div class="dh-card">A preparar os resultados de ${esc(r.anoContas)}…</div>`;
  const d = await dadosReuniao();
  const ex = d.exercicio;
  const linha = (n, v, b, cor) => `<div class="da-atr"${b ? ' style="font-weight:800"' : ''}><span>${esc(n)}</span><span style="${cor ? `color:${cor}` : ''}">${formatMoney(v)}</span></div>`;
  const atrasoTot = d.atrasos?.totais?.totalAtraso_centimos || 0;
  const nAtraso = d.atrasos?.totais?.nFracoesAtraso || 0;
  el.innerHTML = `${cabecalho('Passo 3', pt.titulo, '<button class="btn" id="ct-excel">Excel com todos os dados</button>')}
    <div class="reu-2col">
      <div class="dh-card">
        <span class="dh-lbl">Resultados de ${esc(r.anoContas)}</span>
        <h3 class="reu-h3">Receitas</h3>${ex.receitas.linhas.filter(l => l.real_centimos).map(l => linha(l.nome, l.real_centimos)).join('')}${linha('Total de receitas', ex.receitas.total_centimos, true)}
        <h3 class="reu-h3">Despesas por rúbrica</h3>${ex.despesas.linhas.filter(l => l.real_centimos).map(l => linha(l.nome, l.real_centimos)).join('')}${linha('Total de despesas', ex.despesas.total_centimos, true)}
        <h3 class="reu-h3">Resultado e situação</h3>
        ${linha('Resultado do exercício (receitas − despesas)', ex.resultado.exercicio_centimos, true, ex.resultado.exercicio_centimos < 0 ? 'var(--red)' : null)}
        ${d.banco ? linha('Saldo bancário calculado', d.banco.saldoCalculado_centimos) : ''}
        ${ex.creditos?.totais?.disponivel ? linha('Notas de crédito disponíveis', ex.creditos.totais.disponivel) : ''}
        ${atrasoTot ? linha(`Em atraso (${nAtraso} fraç${nAtraso === 1 ? 'ão' : 'ões'})`, atrasoTot, false, 'var(--red)') : ''}
        ${(d.avisos || []).map(a => `<div class="dh-mut" style="margin-top:6px">⚠ ${esc(a)}</div>`).join('')}
      </div>
      ${painelVoto(pt, 'Votação das contas', trav)}
    </div>`;
  ligarVoto(el, pt, async (res) => {
    if (res === 'aprovado') {
      await store.atualizarCampo('meta', 'config', ['contasAprovadas', r.anoContas], { data: r.data, reuniaoId: r.id }).catch(() => {});
    }
  });
  el.querySelector('#ct-excel').addEventListener('click', async () => {
    try { await exportarReuniao(d); } catch (e) { await dialogo.avisar('Erro: ' + e.message); }
  });
}

// ───────────────────────── 4. ORÇAMENTO ─────────────────────────

async function passoOrcamento(el) {
  const r = state.r; const pt = r.pontos.find(p => p.tipo === 'orcamento'); const trav = r.ata?.estado === 'assinada';
  el.innerHTML = `${cabecalho('Passo 4', pt.titulo)}<div class="dh-card">A carregar o orçamento de ${esc(r.anoOrcamento)}…</div>`;
  const d = await dadosReuniao();
  const os = d.orcamentoSeguinte;
  const orcDoc = await orcamento.obterAtivo(r.anoOrcamento);
  if (!os || !orcDoc) {
    el.innerHTML = `${cabecalho('Passo 4', pt.titulo)}<div class="dh-card">Ainda não existe orçamento de ${esc(r.anoOrcamento)}. <a href="#" id="ir-orc">Criar em Assembleia › Orçamento ›</a></div>`;
    el.querySelector('#ir-orc').addEventListener('click', (e) => { e.preventDefault(); router.navigate('admin/orcamento'); });
    return;
  }
  const ids = idsVotantes();
  const res = R.resultadoPonto(pt, ids);
  const sec = pt.seccoes.find(s => s.id === state.sec) || pt.seccoes[0];
  const t = os.totais || {};
  const resumo = {
    despesas: `${formatMoney(t.despesasTotal || 0)} · ${os.despesas.length} linhas`,
    quotas: `${os.incrementoPct ? (os.incrementoPct > 0 ? '+' : '') + os.incrementoPct + '% · ' : ''}${formatMoney(t.valorAnualQuotas || 0)} por ano`,
    outras: `${formatMoney((t.outrasReceitas || 0))} de outras receitas`,
  };
  const chip = (s) => s.resultadoConfirmado === 'aprovado' ? '<span class="dg-chip dg-chip-ok">✓ Aprovada</span>' : s.resultadoConfirmado === 'rejeitado' ? '<span class="dg-chip dg-chip-bad">✕ Rejeitada</span>' : '<span class="dg-chip">Por votar</span>';
  const corpo = {
    despesas: `<table class="sim-tabela"><thead><tr><th>Rúbrica</th><th class="num">Anterior</th><th class="num">Previsto</th></tr></thead><tbody>${os.despesas.map(x => `<tr><td>${esc(x.nome)}</td><td class="num">${x.realizadoAnoAnt_centimos != null ? formatMoney(x.realizadoAnoAnt_centimos) : '—'}</td><td class="num"><b>${formatMoney(x.valor_centimos)}</b></td></tr>`).join('')}</tbody></table>`,
    quotas: `<table class="sim-tabela"><thead><tr><th>Fração</th><th class="num">‰</th><th class="num">Atual</th><th class="num">Proposta</th></tr></thead><tbody>${os.quotas.map(q => { const f = state.lista.find(x => x.id === q.tenantId); return `<tr><td><span class="sim-letra">${esc(f?.letra || '')}</span>${esc(q.fraction)}</td><td class="num">${q.permilage}</td><td class="num">${formatMoney(q.mensalAnt_centimos)}</td><td class="num"><b>${formatMoney(q.mensal_centimos)}</b></td></tr>`; }).join('')}</tbody></table>
      <div class="dh-mut" style="margin-top:6px">O efeito (retroativo a janeiro ou a partir de um mês) escolhe-se ao aplicar a aprovação.</div>`,
    outras: (() => {
      const rec = (os.outrasReceitas || []).filter(o => !o.origem);
      const man = os.despesas.filter(x => x.manual && !x.origem);
      if (!rec.length && !man.length) return '<div class="dh-mut">Sem outras receitas nem despesas manuais.</div>';
      return `${rec.map(o => `<div class="da-atr ${o.estado === 'rejeitado' ? 'reu-rej' : ''}"><span>+ ${esc(o.descricao || 'Receita')}</span><span>${formatMoney(o.valor_centimos || 0)}</span></div>`).join('')}
        ${man.map(x => `<div class="da-atr ${x.estado === 'rejeitado' ? 'reu-rej' : ''}"><span>− ${esc(x.nome)}</span><span>${formatMoney(x.valor_centimos)}</span></div>`).join('')}`;
    })(),
  };
  const daReuniao = [...(os.outrasReceitas || []).filter(o => o.origem).map(o => ({ nome: o.descricao, v: o.valor_centimos, n: o.origem.ponto, sinal: '+' })),
    ...os.despesas.filter(x => x.origem).map(x => ({ nome: x.nome, v: x.valor_centimos, n: x.origem.ponto, sinal: '−' }))];
  const estSec = Object.fromEntries(pt.seccoes.map(s => [s.id, s.resultadoConfirmado]));
  const podeAplicar = res.decidido && estSec.despesas === 'aprovado' && estSec.quotas === 'aprovado' && orcDoc.estado !== 'aprovado';
  el.innerHTML = `${cabecalho('Passo 4', pt.titulo + ' · votação por secção', `<span class="dg-chip ${orcDoc.estado === 'aprovado' ? 'dg-chip-ok' : ''}">${orcDoc.estado === 'aprovado' ? 'Orçamento aprovado' : `Rascunho v${orcDoc.versao || 1}`}</span><button class="btn" id="orc-editar">Editar orçamento</button>`)}
    <div class="reu-2col">
      <div class="col" style="gap:10px">
        ${pt.seccoes.map((s, i) => `<div class="dh-card reu-sec ${s.id === sec.id ? 'on' : ''}" data-sec="${s.id}">
          <div class="row-sb"><div><span class="reu-num">${i + 1}</span><b>${esc(s.titulo)}</b><div class="dh-mut">${resumo[s.id] || ''}</div></div>${chip(s)}</div>
          ${s.id === sec.id ? `<div style="margin-top:10px">${corpo[s.id] || ''}</div>` : ''}</div>`).join('')}
        ${daReuniao.length ? `<div class="dh-card"><span class="dh-lbl">Acrescentado por pontos aprovados nesta reunião</span>
          ${daReuniao.map(x => `<div class="da-atr"><span>${x.sinal} ${esc(x.nome)} <span class="dh-mut">(ponto ${x.n})</span></span><span>${formatMoney(x.v)}</span></div>`).join('')}</div>` : ''}
        <div class="dh-card"><div class="da-atr"><span>Saldo bancário esperado a 1 de janeiro</span><span>${formatMoney(t.saldoBancarioInicial ?? t.saldoInicial ?? 0)}</span></div>
          <div class="da-atr" style="font-weight:800"><span>Resultado esperado</span><span>${formatMoney(t.resultadoEsperado || 0)}</span></div><div class="dh-mut">Informativo (sem votação).</div></div>
        <div class="dh-card reu-warnbox"><span class="dh-lbl">Estado: ${esc(res.texto)}</span>
          <div class="dh-mut">Cada votação passa logo para o separador Orçamento. Uma secção rejeitada fica marcada como "Rejeitado em assembleia" e deixa de contar nos totais; quotas rejeitadas → mantêm-se as atuais. Para aplicar a aprovação (quotas novas), as secções Despesas e Quotas têm de estar aprovadas; se forem rejeitadas, corrija o orçamento e volte a votar.</div>
          ${podeAplicar ? '<button class="btn primary" id="orc-aplicar" style="margin-top:8px">Aplicar aprovação ao orçamento…</button>' : ''}</div>
      </div>
      ${painelVoto(sec, `Votação · ${escHtml(sec.titulo)}`, trav)}
    </div>`;
  el.querySelectorAll('.reu-sec').forEach(c => c.addEventListener('click', () => { if (state.sec !== c.dataset.sec) { state.sec = c.dataset.sec; desenharDetalhe(); } }));
  el.querySelector('#orc-editar').addEventListener('click', () => router.navigate('admin/orcamento'));
  ligarVoto(el, sec, sincronizarOrc);
  el.querySelector('#orc-aplicar')?.addEventListener('click', () => {
    modalAprovar.open(orcDoc, async (opts) => {
      await orcamento.aprovar(orcDoc.id, auth.getSession()?.operatorName, opts);
      state.dados = null;
      await dialogo.avisar(`Orçamento de ${r.anoOrcamento} aprovado e quotas atualizadas.`);
      desenharDetalhe();
    });
  });
}

// ───────────────────────── 5. ADMINISTRAÇÃO ─────────────────────────

async function passoAdministracao(el) {
  const r = state.r; const pt = r.pontos.find(p => p.tipo === 'administracao'); const trav = r.ata?.estado === 'assinada';
  pt.listas = pt.listas || []; pt.votosListas = pt.votosListas || {};
  const ids = idsVotantes();
  const varias = pt.listas.length > 1;
  const listasHtml = pt.listas.map((l, i) => `<div class="dh-card reu-lista">
    <div class="row-sb"><input type="text" class="reu-lnome" data-i="${i}" value="${esc(l.nome)}" ${trav ? 'disabled' : ''}>
      <button class="btn ghost" data-rm="${i}" ${trav ? 'disabled' : ''}>Remover</button></div>
    <div class="reu-membros">${state.lista.map(f => `<label class="reu-m"><input type="checkbox" data-i="${i}" data-f="${f.id}" ${(l.membros || []).includes(f.id) ? 'checked' : ''} ${trav ? 'disabled' : ''}><span class="sim-letra">${esc(f.letra)}</span>${esc(f.fraction)}</label>`).join('')}</div>
    <div class="field"><label>ou empresa de administração</label><input type="text" class="reu-emp" data-i="${i}" value="${esc(l.empresa || '')}" placeholder="(deixe vazio se forem condóminos)" ${trav ? 'disabled' : ''}></div>
  </div>`).join('');
  let painel = '';
  if (pt.listas.length === 1) painel = painelVoto(pt, 'Votação · lista única', trav);
  else if (varias) {
    const c = R.resultadoListas(pt, ids);
    painel = `<div class="dh-card reu-voto"><div class="row-sb"><span class="dh-lbl">Votação · ${pt.listas.length} listas</span><span class="dh-mut">1 voto por fração</span></div>
      <table class="reu-vt">${state.lista.filter(f => ids.includes(f.id)).map(f => { const v = pt.votosListas[f.id]; return `<tr><td><span class="sim-letra">${esc(f.letra)}</span>${esc(f.fraction)}</td><td class="reu-vbtns">${pt.listas.map(l => `<button class="reu-v ${v === l.id ? 'acs' : ''}" data-lf="${f.id}" data-lv="${l.id}" ${trav ? 'disabled' : ''}>${esc(l.nome)}</button>`).join('')}<button class="reu-v ${v === 'abstencao' ? 'warn' : ''}" data-lf="${f.id}" data-lv="abstencao" ${trav ? 'disabled' : ''}>Abstenção</button></td></tr>`; }).join('')}</table>
      <div class="reu-res ${c.estado === 'aprovado' ? 'ok' : c.estado === 'empate' ? 'warn' : 'neu'}"><b>${esc(c.texto)}</b><span>calculado</span></div>
      <div class="reu-conf"><span class="dh-lbl">Decisão da assembleia</span>${pt.listas.map(l => `<button class="btn ${pt.resultadoConfirmado === l.id ? 'reu-ok' : ''}" data-lconf="${l.id}" ${trav ? 'disabled' : ''}>Eleita: ${esc(l.nome)}</button>`).join('')}${pt.resultadoConfirmado ? `<button class="btn ghost" data-lconf="" ${trav ? 'disabled' : ''}>Anular</button>` : ''}</div>
      <div class="field"><label>Descrição do voto (entra na ata)</label><textarea data-ltxt="descricaoVoto" rows="2" ${trav ? 'disabled' : ''}>${esc(pt.descricaoVoto)}</textarea></div>
      <div class="field"><label>Comentários</label><textarea data-ltxt="comentarios" rows="2" ${trav ? 'disabled' : ''}>${esc(pt.comentarios)}</textarea></div></div>`;
  } else painel = '<div class="dh-card dh-mut">Acrescente pelo menos uma lista para votar.</div>';
  el.innerHTML = `${cabecalho('Passo 5', pt.titulo, `<span class="dh-mut">Mandato até à próxima assembleia ordinária</span>`)}
    <div class="reu-2col">
      <div class="col" style="gap:10px">
        ${listasHtml}
        <button class="btn" id="adm-add" ${trav ? 'disabled' : ''}>+ ${pt.listas.length ? 'Outra lista' : 'Lista'}</button>
        <div class="dh-card dh-mut"><b>Lista única</b> → Aprovado / Rejeitado. <b>Duas ou mais listas</b> → cada fração escolhe uma lista ou abstém-se; ganha a mais votada (empate: decide a assembleia).
        Depois de eleita, a administração fica registada nos dados do condomínio, na ata e no portal. O acesso à app de administração não muda automaticamente.</div>
      </div>
      ${painel}
    </div>`;
  el.querySelector('#adm-add').addEventListener('click', async () => {
    pt.listas.push({ id: 'L' + Date.now().toString(36), nome: `Lista ${String.fromCharCode(65 + pt.listas.length)}`, membros: [], empresa: '' });
    pt.resultadoConfirmado = null; await guardarJa(); desenharDetalhe();
  });
  el.querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', async () => {
    if (!await dialogo.confirmar('Remover esta lista e os votos registados nela?')) return;
    const l = pt.listas.splice(Number(b.dataset.rm), 1)[0];
    for (const k of Object.keys(pt.votosListas)) if (pt.votosListas[k] === l.id) delete pt.votosListas[k];
    pt.resultadoConfirmado = null; await guardarJa(); desenharDetalhe();
  }));
  el.querySelectorAll('.reu-lnome').forEach(i => i.addEventListener('input', () => { pt.listas[i.dataset.i].nome = i.value; guardarDepois(); }));
  el.querySelectorAll('.reu-emp').forEach(i => i.addEventListener('input', () => { pt.listas[i.dataset.i].empresa = i.value; guardarDepois(); }));
  el.querySelectorAll('.reu-m input').forEach(cb => cb.addEventListener('change', async () => {
    const l = pt.listas[cb.dataset.i]; const s = new Set(l.membros || []);
    if (cb.checked) s.add(cb.dataset.f); else s.delete(cb.dataset.f);
    l.membros = [...s]; await guardarJa();
  }));
  const registarAdm = async (lista) => {
    if (!lista) return;
    const membros = state.lista.filter(f => (lista.membros || []).includes(f.id)).map(f => ({ tenantId: f.id, fraction: f.fraction }));
    await store.atualizarCampo('meta', 'config', ['administracaoEleita'], { lista: lista.nome, membros, empresa: lista.empresa || null, eleitaEm: r.data, reuniaoId: r.id }).catch(() => {});
  };
  if (pt.listas.length === 1) ligarVoto(el, pt, async (res) => { if (res === 'aprovado') await registarAdm(pt.listas[0]); });
  el.querySelectorAll('[data-lv]').forEach(b => b.addEventListener('click', async () => {
    pt.votosListas[b.dataset.lf] = pt.votosListas[b.dataset.lf] === b.dataset.lv ? null : b.dataset.lv;
    await guardarJa(); desenharDetalhe();
  }));
  el.querySelectorAll('[data-lconf]').forEach(b => b.addEventListener('click', async () => {
    pt.resultadoConfirmado = b.dataset.lconf || null; await guardarJa();
    if (pt.resultadoConfirmado) await registarAdm(pt.listas.find(l => l.id === pt.resultadoConfirmado));
    desenharDetalhe();
  }));
  el.querySelectorAll('[data-ltxt]').forEach(t => t.addEventListener('input', () => { pt[t.dataset.ltxt] = t.value; guardarDepois(); }));
}

// ───────────────────────── 6. OUTROS PONTOS ─────────────────────────

async function passoOutros(el) {
  const r = state.r; const trav = r.ata?.estado === 'assinada';
  const livres = r.pontos.filter(p => p.tipo === 'livre');
  const ativo = livres.find(p => p.id === state.pontoAtivo) || livres[livres.length - 1];
  el.innerHTML = `${cabecalho('Passo 6', 'Outros pontos', `<button class="btn primary" id="pt-add" ${trav ? 'disabled' : ''}>+ Adicionar ponto</button>`)}
    <div class="reu-2col">
      <div class="col" style="gap:10px">
        ${livres.length ? livres.map(p => { const n = r.pontos.indexOf(p) + 1; const on = ativo && p.id === ativo.id;
          const chip = !p.comVotacao ? '<span class="dg-chip">Sem votação</span>' : p.resultadoConfirmado === 'aprovado' ? '<span class="dg-chip dg-chip-ok">Aprovado</span>' : p.resultadoConfirmado === 'rejeitado' ? '<span class="dg-chip dg-chip-bad">Rejeitado</span>' : '<span class="dg-chip">Por votar</span>';
          return `<div class="dh-card reu-sec ${on ? 'on' : ''}" data-pt="${p.id}">
            <div class="row-sb"><div><span class="reu-num">${n}</span><b>${esc(p.titulo)}</b></div>${chip}</div>
            ${on ? `<div class="field" style="margin-top:10px"><label>Título</label><input type="text" data-pk="titulo" value="${esc(p.titulo)}" ${trav ? 'disabled' : ''}></div>
              <div class="field"><label>Descrição</label><textarea data-pk="descricao" rows="2" ${trav ? 'disabled' : ''}>${esc(p.descricao)}</textarea></div>
              <div class="reu-conf"><span class="dh-lbl">Este ponto tem votação?</span>
                <button class="btn ${p.comVotacao ? 'reu-ok' : ''}" data-cv="1" ${trav ? 'disabled' : ''}>Com votação</button>
                <button class="btn ${!p.comVotacao ? 'reu-ok' : ''}" data-cv="0" ${trav ? 'disabled' : ''}>Sem votação (informativo)</button>
                <button class="btn ghost" data-rmpt="${p.id}" ${trav ? 'disabled' : ''} style="margin-left:auto">Remover ponto</button></div>
              ${p.comVotacao ? `<div class="reu-imp"><span class="dh-lbl">Impacto no orçamento de ${esc(r.anoOrcamento)}</span>
                <div class="field-row">
                  <div class="field"><label>Tipo</label><select data-imp="tipo" ${trav ? 'disabled' : ''}>
                    <option value="" ${!p.impacto?.tipo ? 'selected' : ''}>Sem impacto</option>
                    <option value="despesa" ${p.impacto?.tipo === 'despesa' ? 'selected' : ''}>Despesa</option>
                    <option value="receita" ${p.impacto?.tipo === 'receita' ? 'selected' : ''}>Receita</option></select></div>
                  <div class="field"><label>Valor (€)</label><input type="text" inputmode="decimal" data-imp="valor" value="${p.impacto?.valor_centimos ? (p.impacto.valor_centimos / 100).toFixed(2).replace('.', ',') : ''}" placeholder="0,00" ${trav || !p.impacto?.tipo ? 'disabled' : ''}></div>
                </div>
                <div class="field"><label>Descrição no orçamento</label><input type="text" data-imp="descricao" value="${esc(p.impacto?.descricao || '')}" placeholder="${esc(p.titulo)}" ${trav || !p.impacto?.tipo ? 'disabled' : ''}></div>
                <div class="dh-mut">Se o ponto for aprovado, entra automaticamente no orçamento (Despesas manuais ou Outras receitas). Se for rejeitado ou anulado, sai.</div></div>` : ''}
              ${!p.comVotacao ? `<div class="field"><label>Resumo do que foi dito (entra na ata)</label><textarea data-pk="descricaoVoto" rows="2" ${trav ? 'disabled' : ''}>${esc(p.descricaoVoto)}</textarea></div>
                <div class="field"><label>Comentários</label><textarea data-pk="comentarios" rows="2" ${trav ? 'disabled' : ''}>${esc(p.comentarios)}</textarea></div>` : ''}` : ''}
          </div>`; }).join('') : '<div class="dh-card dh-mut">Sem pontos adicionais. Use "+ Adicionar ponto" para acrescentar um ponto durante a reunião.</div>'}
      </div>
      ${ativo && ativo.comVotacao ? painelVoto(ativo, `Votação do ponto ${r.pontos.indexOf(ativo) + 1}`, trav) : '<div class="dh-card dh-mut">Escolha um ponto com votação para registar os votos de cada fração presente.</div>'}
    </div>`;
  el.querySelector('#pt-add').addEventListener('click', async () => {
    const t = await dialogo.pedir('Título do novo ponto:', '');
    if (!t || !t.trim()) return;
    const p = R.pontoNovo('livre', t.trim(), true);
    r.pontos.push(p); state.pontoAtivo = p.id; await guardarJa(); desenharDetalhe();
  });
  el.querySelectorAll('[data-pt]').forEach(c => c.addEventListener('click', (e) => {
    if (e.target.closest('input,textarea,button')) return;
    if (state.pontoAtivo !== c.dataset.pt) { state.pontoAtivo = c.dataset.pt; desenharDetalhe(); }
  }));
  if (!ativo) return;
  el.querySelectorAll('[data-pk]').forEach(i => i.addEventListener('input', () => { ativo[i.dataset.pk] = i.value; guardarDepois(); }));
  el.querySelectorAll('[data-cv]').forEach(b => b.addEventListener('click', async () => {
    ativo.comVotacao = b.dataset.cv === '1'; if (!ativo.comVotacao) ativo.resultadoConfirmado = null;
    await guardarJa(); if (ativo.impacto?.tipo) await sincronizarOrc(); desenharDetalhe();
  }));
  el.querySelector('[data-rmpt]')?.addEventListener('click', async () => {
    if (!await dialogo.confirmar(`Remover o ponto "${ativo.titulo}"?`)) return;
    r.pontos = r.pontos.filter(p => p.id !== ativo.id); state.pontoAtivo = null; await guardarJa();
    if (ativo.impacto?.tipo) await sincronizarOrc();
    desenharDetalhe();
  });
  el.querySelectorAll('[data-imp]').forEach(i => i.addEventListener('change', async () => {
    const imp = { tipo: null, valor_centimos: 0, descricao: '', ...(ativo.impacto || {}) };
    if (i.dataset.imp === 'tipo') imp.tipo = i.value || null;
    if (i.dataset.imp === 'valor') imp.valor_centimos = Math.max(0, parseMoney(i.value) || 0);
    if (i.dataset.imp === 'descricao') imp.descricao = i.value.trim();
    ativo.impacto = imp;
    await guardarJa();
    if (ativo.resultadoConfirmado === 'aprovado') await sincronizarOrc();
    if (i.dataset.imp === 'tipo') desenharDetalhe();
  }));
  if (ativo.comVotacao) ligarVoto(el, ativo, sincronizarOrc);
}

// ───────────────────────── 7. ATA ─────────────────────────

async function passoAta(el) {
  const r = state.r;
  const cond = await store.getDoc('meta', 'condominio').catch(() => null);
  const assinada = r.ata?.estado === 'assinada';
  el.innerHTML = `${cabecalho('Passo 7 · no fim da reunião', assinada ? 'Ata assinada' : 'Ata provisória',
    r.ata ? `<span class="dg-chip ${assinada ? 'dg-chip-ok' : 'reu-chip-warn'}">${assinada ? `Assinada em ${formatDate(r.ata.assinadaEm)}` : `Provisória · gerada ${new Date(r.ata.geradaEm).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' })}`}</span>` : '')}
    <div class="reu-2col reu-ata-grid">
      <div class="dh-card reu-ata-doc ${assinada ? '' : 'prov'}">
        ${r.ata ? `<div class="reu-ata-txt" id="ata-txt" ${assinada ? '' : 'contenteditable="true"'}>${escHtml(r.ata.texto)}</div>` : '<div class="dh-mut">A ata provisória é gerada a partir das presenças, dos pontos, dos votos, das descrições e dos comentários registados. Pode ser editada aqui antes de imprimir.</div>'}
      </div>
      <div class="col" style="gap:10px">
        <div class="dh-card col" style="gap:8px"><span class="dh-lbl">Ações</span>
          ${assinada ? '' : `<button class="btn primary" id="ata-gerar">${r.ata ? 'Gerar de novo a partir dos dados' : 'Gerar ata provisória'}</button>`}
          ${r.ata ? `<label class="reu-chk"><input type="checkbox" id="ata-anx" ${state.anexos !== false ? 'checked' : ''}> Juntar os anexos I a V (tabelas aprovadas e movimentos bancários de ${esc(r.anoContas)})</label>
            <button class="btn" id="ata-word">Descarregar Word (editável)</button><button class="btn" id="ata-pdf">Imprimir / PDF para assinar</button>` : ''}
          ${r.ata && !assinada ? '<button class="btn" id="ata-assinar">Marcar como assinada (definitiva)</button>' : ''}
          <span class="dh-mut">${assinada ? 'A ata está bloqueada; os dados da reunião já não podem ser alterados.' : 'Enquanto for provisória, edite o texto diretamente (fica gravado) ou gere de novo. Ao gerar de novo, as edições manuais perdem-se.'}</span>
        </div>
        <div class="dh-card col" style="gap:6px"><span class="dh-lbl">Portal</span><span class="dh-mut">Use o quadro "Portal dos condóminos" à esquerda: pode publicar só os resultados já e a ata quando estiver assinada.</span></div>
      </div>
    </div>`;
  el.querySelector('#ata-gerar')?.addEventListener('click', async () => {
    if (r.ata && !await dialogo.confirmar('Gerar de novo? As edições manuais à ata perdem-se.')) return;
    r.ata = { texto: R.gerarAta(r, state.lista, cond || {}), estado: 'provisoria', geradaEm: Date.now() };
    if (r.estado !== 'realizada') r.estado = 'realizada';
    await guardarJa(); if (r.publicacao?.ata || r.publicacao?.resultados) await publicarPortal(); desenharDetalhe();
  });
  el.querySelector('#ata-txt[contenteditable]')?.addEventListener('input', (e) => { r.ata.texto = e.target.innerHTML; guardarDepois(); });
  el.querySelector('#ata-anx')?.addEventListener('change', (e) => { state.anexos = e.target.checked; });
  const comAnexos = async () => state.anexos !== false ? r.ata.texto + await anexos.gerarAnexos(r) : r.ata.texto;
  el.querySelector('#ata-word')?.addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true; const t0 = b.textContent; b.textContent = 'A preparar…';
    try { descarregarWord(r, await comAnexos()); } catch (err) { await dialogo.avisar('Não foi possível preparar os anexos: ' + (err.message || err)); } finally { b.disabled = false; b.textContent = t0; }
  });
  el.querySelector('#ata-pdf')?.addEventListener('click', () => imprimir(`Ata da Assembleia de ${formatDate(r.data)}`, comAnexos(), !assinada));
  el.querySelector('#ata-assinar')?.addEventListener('click', async () => {
    if (!await dialogo.confirmar('Marcar a ata como assinada? A reunião fica bloqueada e já não será possível alterar votos ou texto.')) return;
    r.ata.estado = 'assinada'; r.ata.assinadaEm = new Date().toISOString().slice(0, 10);
    await guardarJa(); if (r.publicacao?.ata) await publicarPortal(); desenharDetalhe();
  });
}

const ESTILO_DOC = `body{font-family:Arial,Helvetica,sans-serif;font-size:11.5pt;line-height:1.5;color:#111;max-width:720px;margin:24px auto}
h1{font-size:15pt;text-align:center}h3{font-size:11.5pt;margin:16px 0 4px}p{margin:6px 0;text-align:justify}
.ata-assin{display:grid;grid-template-columns:1fr 1fr;gap:16px 32px;margin-top:24px}.ata-assin div{display:flex;flex-direction:column;gap:4px}.ata-assin span{height:38px;border:1px solid #999}
.ata-anexos{font-size:9.5pt;color:#555;margin-top:18px}.prov{position:fixed;top:40%;left:0;right:0;text-align:center;font-size:90px;font-weight:800;color:rgba(200,0,0,.08);transform:rotate(-24deg)}`;

/** `html` pode ser texto ou uma Promise (ex.: ata + anexos): a janela abre logo no clique
 *  (o Safari do iPhone bloqueia janelas abertas depois de esperar) e o conteúdo entra a seguir. */
async function imprimir(titulo, html, provisoria = false) {
  const w = window.open('', '_blank');
  if (!w) { await dialogo.avisar('O browser bloqueou a janela de impressão. Permita pop-ups para esta app.'); return; }
  w.document.write(`<!doctype html><html lang="pt-PT"><head><meta charset="utf-8"><title>${esc(titulo)}</title></head><body style="font-family:Arial;padding:24px">A preparar o documento…</body></html>`);
  let corpo;
  try { corpo = await html; } catch (e) { w.document.body.textContent = 'Erro ao preparar o documento: ' + (e.message || e); return; }
  w.document.open();
  w.document.write(`<!doctype html><html lang="pt-PT"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>${ESTILO_DOC}${anexos.ESTILO_ANEXOS}</style></head><body>${provisoria ? '<div class="prov">PROVISÓRIA</div>' : ''}<h1>${esc(titulo)}</h1>${corpo}</body></html>`);
  w.document.close(); w.focus(); setTimeout(() => w.print(), 400);
}

function descarregarWord(r, corpo = r.ata.texto) {
  const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>Ata</title><style>${ESTILO_DOC}${anexos.ESTILO_ANEXOS}</style></head><body><h1>Ata da Assembleia Geral de ${formatDate(r.data)}</h1>${corpo.replace(/<div class="anexo">/g, '<br clear="all" style="page-break-before:always"><div class="anexo">')}</body></html>`;
  const blob = new Blob(['﻿', html], { type: 'application/msword' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = `Ata_AR24_${r.data}${r.ata.estado === 'assinada' ? '' : '_provisoria'}.doc`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
