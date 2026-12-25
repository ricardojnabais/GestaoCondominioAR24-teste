/**
 * Página: Portal do condómino › Assembleia e orçamento · v2.28.26
 *
 * Mostra apenas o que a administração publicou (meta/config.assembleiaPublica):
 * convocatória, orçamento proposto (com a quota da própria fração), resultados e ata.
 */

import * as router from '../router.js';
import * as auth from '../../auth/local-auth.js';
import * as R from '../../modules/reunioes.js';
import { icon } from '../icons.js';
import { formatMoney, formatDate } from '../../utils/format.js';
import { escHtml } from '../../utils/html.js';
import * as dialogo from '../dialogo.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

export async function render(container) {
  const session = auth.getSession();
  container.innerHTML = `
    <div class="app">
      <header class="header">
        <div class="brand" id="brand">
          <div class="brand-mark">${icon('logo-mark', 'brand-mark-svg')}</div>
          <div class="brand-text"><div class="name">Portal do Condómino</div><div class="sub">Av. Amália Rodrigues · 24</div></div>
        </div>
        <div class="header-actions"><button class="btn-hamburger" id="hamburger"><span class="hl"></span><span class="hl"></span><span class="hl"></span></button></div>
      </header>
      <main class="main pt-asm">
        <div class="page-header"><div class="page-title">
          <button class="btn-home-circle" id="back-home">${icon('ic-home', 'btn-home-icon')}</button>
          <div><div class="breadcrumb">Condomínio</div><h1>Assembleia e orçamento</h1></div>
        </div></div>
        <div id="asm-body"><div class="dh-card">A carregar…</div></div>
      </main>
    </div>`;
  container.querySelector('#brand').addEventListener('click', () => router.navigate('condomino/home'));
  container.querySelector('#back-home').addEventListener('click', () => router.navigate('condomino/home'));
  const body = container.querySelector('#asm-body');

  let a = null;
  try { a = await R.lerPublico(); } catch (e) { console.warn(e); }
  const nada = !a || (!a.convocatoria && !a.orcamento && !a.resultados && !a.ata);
  if (nada) {
    body.innerHTML = '<div class="dh-card"><b>Sem assembleia marcada.</b><div class="dh-mut" style="margin-top:4px">Quando a administração publicar a convocatória ou o orçamento proposto, aparecem aqui.</div></div>';
    return;
  }
  const d = new Date(a.data + 'T12:00:00');
  const dataTxt = `${DIAS[d.getDay()]}, ${formatDate(a.data)} · ${esc(a.hora)}`;
  const minha = a.orcamento?.quotas?.find(q => q.tenantId === session?.tenantId);
  const partes = [];

  if (a.convocatoria) {
    partes.push(`<section class="dh-card asm-card">
      <div class="row-sb"><span class="dh-lbl" style="color:#1E54C7">Assembleia de condóminos</span><span class="dg-chip ${a.resultados ? 'dg-chip-ok' : 'reu-chip-warn'}">${a.resultados ? 'Realizada' : 'Convocada'}</span></div>
      <div class="n16" style="margin-top:6px;text-transform:capitalize">${dataTxt}</div>
      <div class="dh-mut">${esc(a.local)}${a.hora2 ? ` · 2.ª convocatória às ${esc(a.hora2)}` : ''}</div>
      <div class="dh-lbl" style="margin-top:10px">Ordem de trabalhos</div>
      <ol class="reu-ot">${a.convocatoria.ordemTrabalhos.map(t => `<li>${esc(t)}</li>`).join('')}</ol>
      ${a.resultados ? '' : '<button class="btn" id="asm-cal">Adicionar ao calendário</button>'}
    </section>`);
  }

  if (a.resultados) {
    partes.push(`<section class="dh-card asm-card">
      <div class="row-sb"><span class="dh-lbl">Resultados</span><span class="dh-mut">${a.resultados.presentes} de ${a.resultados.total} frações presentes ou representadas</span></div>
      ${a.resultados.pontos.map(p => `<div class="asm-res">
        <div class="row-sb"><b>${esc(p.titulo)}</b>${p.estado === 'aprovado' ? '<span class="dg-chip dg-chip-ok">✓ Aprovado</span>' : p.estado === 'rejeitado' ? '<span class="dg-chip dg-chip-bad">✕ Rejeitado</span>' : p.estado === 'parcial' ? '<span class="dg-chip reu-chip-warn">Aprovado em parte</span>' : p.estado === 'informativo' ? '<span class="dg-chip">Informativo</span>' : '<span class="dg-chip">Por votar</span>'}</div>
        <div class="dh-mut">${esc(p.texto)}</div>
        ${(p.seccoes || []).map(s => `<div class="dh-mut asm-sec">· ${esc(s.titulo)}: <span class="${s.estado === 'rejeitado' ? 'asm-txt-bad' : s.estado === 'aprovado' ? 'asm-txt-ok' : ''}">${esc(s.texto)}</span></div>`).join('')}
        ${p.descricao ? `<div class="asm-desc">${esc(p.descricao)}</div>` : ''}
      </div>`).join('')}
    </section>`);
  }

  if (a.orcamento) {
    const o = a.orcamento; const t = o.totais || {};
    const proposto = o.estado !== 'aprovado';
    partes.push(`<section class="dh-card asm-card">
      <div class="row-sb"><span class="dh-lbl">Orçamento ${proposto ? 'proposto' : 'aprovado'} · ${esc(o.ano)}</span><span class="dg-chip ${proposto ? 'reu-chip-warn' : 'dg-chip-ok'}">${proposto ? 'Para discussão' : 'Aprovado'}</span></div>
      ${minha ? `<div class="asm-quota"><span>A sua quota mensal</span><span>${minha.anterior_centimos && minha.anterior_centimos !== minha.proposta_centimos ? `<s class="dh-mut">${formatMoney(minha.anterior_centimos)}</s> ` : ''}<b>${formatMoney(minha.proposta_centimos)}</b></span></div>
        ${minha.anterior_centimos && minha.proposta_centimos !== minha.anterior_centimos ? `<div class="dh-mut">${minha.proposta_centimos > minha.anterior_centimos ? '+' : ''}${formatMoney(minha.proposta_centimos - minha.anterior_centimos)} por mês${proposto ? ' · só muda se for aprovado na assembleia' : ''}.</div>` : ''}` : ''}
      <div class="da-atr"><span>Saldo bancário esperado a 1 de janeiro</span><span>${formatMoney(t.saldoBancarioInicial || 0)}</span></div>
      <div class="da-atr"><span>+ Receitas previstas</span><span>${formatMoney(t.receitasTotal || 0)}</span></div>
      <div class="da-atr"><span>− Despesas previstas</span><span>${formatMoney(t.despesasTotal || 0)}</span></div>
      <div class="da-atr" style="font-weight:800"><span>= Resultado esperado</span><span>${formatMoney(t.resultadoEsperado || 0)}</span></div>
      <details class="asm-det"><summary>Despesas por rúbrica</summary>
        ${o.despesas.map(x => `<div class="da-atr ${x.estado === 'rejeitado' ? 'reu-rej' : ''}"><span>${esc(x.nome)}${x.estado === 'rejeitado' ? ' <span class="orc-tag orc-tag-rej">Rejeitado</span>' : x.estado === 'assembleia' ? ' <span class="orc-tag orc-tag-asm">Aprovado na assembleia</span>' : ''}</span><span>${x.anterior_centimos != null ? `<span class="dh-mut">${formatMoney(x.anterior_centimos)} → </span>` : ''}<b>${formatMoney(x.valor_centimos)}</b></span></div>`).join('')}
      </details>
      ${(o.outrasReceitas || []).length ? `<details class="asm-det"><summary>Outras receitas</summary>
        ${o.outrasReceitas.map(x => `<div class="da-atr ${x.estado === 'rejeitado' ? 'reu-rej' : ''}"><span>${esc(x.nome)}${x.estado === 'rejeitado' ? ' <span class="orc-tag orc-tag-rej">Rejeitado</span>' : x.estado === 'assembleia' ? ' <span class="orc-tag orc-tag-asm">Aprovado na assembleia</span>' : ''}</span><b>${formatMoney(x.valor_centimos)}</b></div>`).join('')}
      </details>` : ''}
      <details class="asm-det"><summary>Quotas por fração</summary>
        <table class="sim-tabela"><thead><tr><th>Fração</th><th class="num">‰</th><th class="num">Atual</th><th class="num">${proposto ? 'Proposta' : 'Nova'}</th></tr></thead><tbody>
        ${o.quotas.map(q => `<tr${q.tenantId === session?.tenantId ? ' class="asm-minha"' : ''}><td><span class="sim-letra">${esc(q.letra)}</span>${esc(q.fraction)}</td><td class="num">${q.permilage}</td><td class="num">${formatMoney(q.anterior_centimos)}</td><td class="num"><b>${formatMoney(q.proposta_centimos)}</b></td></tr>`).join('')}
        </tbody></table>
      </details>
    </section>`);
  }

  if (a.ata) {
    partes.push(`<section class="dh-card asm-card">
      <div class="row-sb"><span class="dh-lbl">Ata</span><span class="dg-chip ${a.ata.estado === 'assinada' ? 'dg-chip-ok' : 'reu-chip-warn'}">${a.ata.estado === 'assinada' ? 'Assinada' : 'Provisória'}</span></div>
      <details class="asm-det" open><summary>Ler a ata</summary><div class="reu-ata-txt" id="asm-ata-txt">${escHtml(a.ata.texto)}</div></details>
      <button class="btn" id="asm-ata-print" style="margin-top:8px">Imprimir / guardar em PDF</button>
    </section>`);
  }

  body.innerHTML = partes.join('');
  body.querySelector('#asm-ata-print')?.addEventListener('click', () => {
    const w = window.open('', '_blank');
    if (!w) { dialogo.avisar('O navegador bloqueou a janela. Permita pop-ups para este site.'); return; }
    const marca = a.ata.estado === 'assinada' ? '' : '<div style="position:fixed;top:40%;left:0;right:0;text-align:center;font-size:90px;color:rgba(200,0,0,.08);transform:rotate(-30deg);pointer-events:none">PROVISÓRIA</div>';
    w.document.write(`<!doctype html><html lang="pt"><head><meta charset="utf-8"><title>Ata da assembleia ${esc(formatDate(a.data))}</title>
      <style>body{font-family:Arial,sans-serif;font-size:12pt;line-height:1.5;max-width:720px;margin:24px auto;padding:0 16px;color:#111}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:6px}</style></head>
      <body>${marca}${escHtml(a.ata.texto)}<script>setTimeout(()=>print(),300)<\/script></body></html>`);
    w.document.close();
  });
  body.querySelector('#asm-cal')?.addEventListener('click', () => {
    const [h, m] = String(a.hora || '21:00').split(':');
    const ini = `${a.data.replace(/-/g, '')}T${h}${m}00`;
    const fim = `${a.data.replace(/-/g, '')}T${String(Number(h) + 2).padStart(2, '0')}${m}00`;
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//AR24//Assembleia//PT', 'BEGIN:VEVENT', `UID:${a.reuniaoId}@ar24`, `DTSTART:${ini}`, `DTEND:${fim}`,
      'SUMMARY:Assembleia de condóminos · AR24', `LOCATION:${String(a.local || '').replace(/[,;]/g, ' ')}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
    const l = document.createElement('a'); l.href = url; l.download = 'assembleia-ar24.ics'; document.body.appendChild(l); l.click(); l.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}
