import { escHtml } from '../utils/html.js';
/**
 * Gráficos dos painéis (Início e Análise) · v2.28.13
 *
 * Regras (skill dataviz): eixos a começar em zero, grelha em linha fina, sem
 * casas decimais nos eixos, picos identificados com o valor, cores validadas para
 * daltonismo (azul da app para entradas, verde-petróleo para saídas) e o vermelho
 * reservado para problemas. Cada barra tem um `title` com os valores (tooltip).
 */

export const COR_ENTRADAS = '#0F8A7A';   // v03.01 · entradas (verde-azulado)
export const COR_SAIDAS = '#C2410C';     // v03.01 · saídas (laranja-tijolo; vermelho só para problemas)
export const COR_SALDO = '#1E54C7';      // saldo e execução (azul da app)
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const FONTE = 'Plus Jakarta Sans, system-ui, sans-serif';

export const mesCurto = (mref) => MESES[Number(String(mref).slice(5, 7)) - 1] || '';
/** Em ecrãs estreitos o desenho usa uma largura menor, para o texto não ficar minúsculo. */
function tamanho(largura, altura) {
  const estreito = typeof window !== 'undefined' && window.innerWidth && window.innerWidth < 600;
  return estreito ? { largura: Math.min(largura, 360), altura: Math.round(altura * 0.9) } : { largura, altura };
}

export const eur0 = (c) => Math.round((c || 0) / 100).toLocaleString('pt-PT') + ' €';

function passoEixo(max) {
  const alvo = max / 4;
  const pot = Math.pow(10, Math.floor(Math.log10(Math.max(alvo, 1))));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pot >= alvo) return m * pot;
  return 10 * pot;
}
function rotuloEixo(v) {
  if (v === 0) return '0';
  return v >= 1000 ? `${(v / 1000).toLocaleString('pt-PT', { maximumFractionDigits: 1 })} k€` : `${v} €`;
}
function barra(x, yBase, w, h, cor, titulo) {
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `<path d="M${x.toFixed(1)},${yBase.toFixed(1)} v${(-(h - r)).toFixed(1)} q0,${-r} ${r},${-r} h${(w - 2 * r).toFixed(1)} q${r},0 ${r},${r} v${(h - r).toFixed(1)} z" fill="${cor}" class="dg-bar"><title>${titulo}</title></path>`;
}

/**
 * Barras por mês. series: [{ nome, cor, valores: [cêntimos…] }] (1 ou 2 séries).
 * Os meses com valor muito acima do normal ficam identificados com o valor.
 */
export function barrasMensais(meses, series, opts = {}) {
  const { largura, altura } = tamanho(opts.largura || 760, opts.altura || 240);
  const todos = series.flatMap(s => s.valores.map(v => (v || 0) / 100));
  const max = Math.max(1, ...todos);
  const passo = passoEixo(max);
  const topo = Math.ceil(max / passo) * passo;
  const pl = 46, pr = 10, pt = 34, pb = 26, iw = largura - pl - pr, ih = altura - pt - pb;
  const y = (v) => pt + ih - ih * v / topo;
  const out = [`<svg class="dg-svg" viewBox="0 0 ${largura} ${altura}" role="img" aria-label="${series.map(s => s.nome).join(' e ')} por mês">`];
  for (let k = 0; k <= topo + 0.001; k += passo) {
    out.push(`<line x1="${pl}" x2="${largura - pr}" y1="${y(k).toFixed(1)}" y2="${y(k).toFixed(1)}" stroke="#EEF2F7"/>`);
    out.push(`<text x="${pl - 6}" y="${(y(k) + 4).toFixed(1)}" font-size="10" fill="#5B6B80" text-anchor="end" font-family="${FONTE}">${rotuloEixo(k)}</text>`);
  }
  const n = meses.length, gw = iw / n;
  const bw = Math.max(4, Math.min(18, gw / (series.length + 1.2)));
  // picos: acima de 2× a mediana da série (e de 500 €)
  const picos = series.map(s => {
    const vs = s.valores.map(v => (v || 0) / 100).slice().sort((a, b) => a - b);
    const med = vs[Math.floor(vs.length / 2)] || 0;
    return (v) => v > Math.max(500, med * 2);
  });
  const rotulados = new Set();
  meses.forEach((m, i) => {
    const cx = pl + gw * i + gw / 2;
    const larguraGrupo = series.length * bw + (series.length - 1) * 2;
    series.forEach((s, j) => {
      const v = (s.valores[i] || 0) / 100;
      const x = cx - larguraGrupo / 2 + j * (bw + 2);
      out.push(barra(x, pt + ih, bw, ih * v / topo, s.cor, `${escHtml(s.nome)} · ${mesCurto(m)}: ${eur0(s.valores[i])}`));
      if (picos[j](v)) {
        // dois picos seguidos com pouco espaço: o segundo sobe para não se sobrepor
        const sobe = (gw < 48 && rotulados.has(`${j}:${i - 1}`)) ? 13 : 0;
        rotulados.add(`${j}:${i}`);
        out.push(`<text class="dg-fim" x="${(x + bw / 2).toFixed(1)}" y="${(y(v) - 6 - sobe).toFixed(1)}" font-size="10.5" font-weight="700" fill="#0F172A" text-anchor="middle" font-family="${FONTE}">${eur0(s.valores[i])}</text>`);
      }
    });
    out.push(`<text x="${cx.toFixed(1)}" y="${altura - 8}" font-size="11" fill="#5B6B80" text-anchor="middle" font-family="${FONTE}">${mesCurto(m)}</text>`);
  });
  out.push(`<line x1="${pl}" x2="${largura - pr}" y1="${pt + ih}" y2="${pt + ih}" stroke="#CBD5E1"/></svg>`);
  return out.join('');
}

export function legenda(series) {
  return `<span class="dg-leg">${series.map(s => `<span><i style="background:${s.cor}"></i>${escHtml(s.nome)}</span>`).join('')}</span>`;
}

/** Linha do saldo no fim de cada mês (pontos: [{ mes, valor_centimos }]). Eixo a começar em zero. */
export function linhaSaldo(pontos, opts = {}) {
  const { largura, altura } = tamanho(opts.largura || 560, opts.altura || 200);
  if (!pontos.length) return '<div class="dg-vazio">Sem dados de saldo para este ano.</div>';
  const vals = pontos.map(p => Math.max(0, (p.valor_centimos || 0) / 100));
  const max = Math.max(1, ...vals);
  const passo = passoEixo(max);
  const topo = Math.ceil(max / passo) * passo;
  const pl = 46, pr = 64, pt = 14, pb = 26, iw = largura - pl - pr, ih = altura - pt - pb;
  const x = (i) => pl + (pontos.length === 1 ? iw / 2 : iw * i / (pontos.length - 1));
  const y = (v) => pt + ih - ih * v / topo;
  const out = [`<svg class="dg-svg" viewBox="0 0 ${largura} ${altura}" role="img" aria-label="Saldo bancário no fim de cada mês">`];
  for (let k = 0; k <= topo + 0.001; k += passo) {
    out.push(`<line x1="${pl}" x2="${largura - pr}" y1="${y(k).toFixed(1)}" y2="${y(k).toFixed(1)}" stroke="#EEF2F7"/><text x="${pl - 6}" y="${(y(k) + 4).toFixed(1)}" font-size="10" fill="#5B6B80" text-anchor="end" font-family="${FONTE}">${rotuloEixo(k)}</text>`);
  }
  const d = vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  out.push(`<path class="dg-area" d="${d} L${x(vals.length - 1).toFixed(1)},${pt + ih} L${x(0).toFixed(1)},${pt + ih} Z" fill="#E8EEFA"/>`);
  out.push(`<path class="dg-linha" pathLength="1" d="${d}" fill="none" stroke="${COR_SALDO}" stroke-width="2" stroke-linejoin="round"/>`);
  const ul = vals.length - 1;
  // v2.28.44 · ponto de cada mês (aparece ao passar o rato / tocar) com área de toque maior
  vals.forEach((v, i) => out.push(`<g class="dg-pt"><circle class="dg-dot" cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="4.5" fill="#fff" stroke="${COR_SALDO}" stroke-width="2.5"/><circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="13" fill="transparent"/><title>${mesCurto(pontos[i].mes)}: ${eur0(pontos[i].valor_centimos)}</title></g>`));
  out.push(`<circle class="dg-fim" cx="${x(ul).toFixed(1)}" cy="${y(vals[ul]).toFixed(1)}" r="4.5" fill="${COR_SALDO}" stroke="#fff" stroke-width="2"/>`);
  out.push(`<text class="dg-fim" x="${(x(ul) + 8).toFixed(1)}" y="${(y(vals[ul]) + 4).toFixed(1)}" font-size="11" font-weight="800" fill="#0F172A" font-family="${FONTE}">${eur0(pontos[ul].valor_centimos)}</text>`);
  pontos.forEach((p, i) => out.push(`<text x="${x(i).toFixed(1)}" y="${altura - 8}" font-size="11" fill="#5B6B80" text-anchor="middle" font-family="${FONTE}">${mesCurto(p.mes)}</text>`));
  out.push(`<line x1="${pl}" x2="${largura - pr}" y1="${pt + ih}" y2="${pt + ih}" stroke="#CBD5E1"/></svg>`);
  return out.join('');
}

/** Percentagem do ano já decorrida (para a marca "esperado até hoje"). */
export function pctAnoDecorrido(ano) {
  const hoje = new Date();
  const a = Number(ano);
  if (a < hoje.getFullYear()) return 100;
  if (a > hoje.getFullYear()) return 0;
  const diasMes = new Date(a, hoje.getMonth() + 1, 0).getDate();
  return Math.round(((hoje.getMonth() + hoje.getDate() / diasMes) / 12) * 100);
}

/**
 * Barra de execução com marca "esperado até hoje".
 * @param {{ inverso?: boolean }} opts  inverso = receitas (mais é melhor; nunca a vermelho)
 */
export function medidor(real, orcado, marca, { inverso = false } = {}) {
  if (!orcado) {
    return `<div class="dg-meter dg-meter-fora" role="img" aria-label="Sem valor orçado"></div>`;
  }
  const pct = Math.round(real / orcado * 100);
  const cor = (!inverso && pct > 100) ? 'var(--red, #B91C1C)' : COR_SALDO;
  return `<div class="dg-meter" role="img" aria-label="${pct}% do orçado; esperado até hoje ${marca}%">
    <div class="dg-meter-fill" style="width:${Math.min(pct, 100)}%;background:${cor}"></div>
    ${marca > 0 && marca < 100 ? `<span class="dg-meter-mark" style="left:${marca}%" title="Esperado até hoje: ${marca}%"></span>` : ''}
  </div>`;
}

export function chipEstado(real, orcado) {
  if (!orcado) return real > 0 ? '<span class="dg-chip dg-chip-bad">⚠ Fora do orçamento</span>' : '<span class="dg-chip">Sem movimento</span>';
  const pct = real / orcado * 100;
  if (pct > 100) return '<span class="dg-chip dg-chip-bad">▲ Acima do orçado</span>';
  return '<span class="dg-chip dg-chip-ok">✓ Dentro</span>';
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * Cartão "Execução do orçamento" (admin e portal). sumario = orcamento.execucaoSumario(ano).
 * fallback = { recebido, despesas } em cêntimos, usado quando não há orçamento aprovado.
 */
export function blocoExecucao(sumario, ano, fallback = {}) {
  const marca = pctAnoDecorrido(ano);
  if (!sumario || sumario.estado !== 'aprovado') {
    const txt = sumario && sumario.estado === 'rascunho'
      ? `Orçamento de ${ano} em preparação: aguarda aprovação em assembleia.`
      : `Sem orçamento aprovado para ${ano}: a comparação com o orçado aparece depois da aprovação.`;
    return `<section class="dh-card">
      <span class="dh-lbl">Resumo ${ano}</span>
      <div class="da-rub"><div class="dh-row"><strong>Receitas</strong><strong>${eur0(fallback.recebido)}</strong></div></div>
      <div class="da-rub"><div class="dh-row"><strong>Despesas</strong><strong>${eur0(fallback.despesas)}</strong></div></div>
      <div class="dh-mut">${txt}</div>
    </section>`;
  }
  const linha = (titulo, d, inverso) => {
    const pct = d.orcado > 0 ? Math.round(d.realizado / d.orcado * 100) : 0;
    const nota = inverso && pct > marca + 10
      ? '<div class="dh-mut">Acima do ritmo: inclui receitas extraordinárias ou pagamentos adiantados.</div>' : '';
    return `<div class="da-rub">
      <div class="dh-row"><strong>${titulo}</strong><span><strong>${eur0(d.realizado)}</strong> <span class="dh-mut">de ${eur0(d.orcado)} · ${pct}%</span></span></div>
      ${medidor(d.realizado, d.orcado, marca, { inverso })}${nota}
    </div>`;
  };
  const res = sumario.resultadoReal || 0;
  return `<section class="dh-card">
    <div class="dh-row"><span class="dh-lbl">Execução do orçamento ${ano}</span><span class="dg-marca-leg">esperado até hoje · ${marca}%</span></div>
    ${linha('Receitas', sumario.receitas, true)}
    ${linha('Despesas', sumario.despesas, false)}
    <div class="da-res"><span class="dh-sub">Resultado até agora<br><span class="dh-mut">previsto no orçamento: ${eur0(sumario.resultadoEsperado)}</span></span>
      <strong style="color:${res < 0 ? 'var(--red,#B91C1C)' : '#0F172A'}">${res < 0 ? '−' : ''}${eur0(Math.abs(res))}</strong></div>
  </section>`;
}

/** Cartão "Despesas por rubrica": com orçamento → barras com marca e estado; sem → lista de totais. */
export function blocoRubricas(sumario, execucao, despRubricas, ano) {
  const marca = pctAnoDecorrido(ano);
  const rubs = (sumario && sumario.estado === 'aprovado' ? (execucao || []) : [])
    .filter(r => r.orcado_centimos > 0 || r.realizado_centimos > 0);
  if (rubs.length) {
    return `<section class="dh-card">
      <div class="dh-row"><span class="dh-lbl">Despesas por rubrica</span><span class="dg-marca-leg">esperado até hoje</span></div>
      ${rubs.map(r => `<div class="da-rub">
        <div class="dh-row"><strong>${esc(r.nome)}</strong>${chipEstado(r.realizado_centimos, r.orcado_centimos)}</div>
        ${medidor(r.realizado_centimos, r.orcado_centimos, marca)}
        <div class="dh-mut">${eur0(r.realizado_centimos)} de ${r.orcado_centimos ? eur0(r.orcado_centimos) : 'nada orçado'}${r.orcado_centimos ? ` · ${Math.round(r.realizado_centimos / r.orcado_centimos * 100)}%` : ''}</div>
      </div>`).join('')}
    </section>`;
  }
  const lista = (despRubricas || []).filter(r => (r.total_centimos ?? 0) > 0);
  if (!lista.length) return `<section class="dh-card"><span class="dh-lbl">Despesas por rubrica</span><div class="dg-vazio">Sem despesas registadas em ${ano}.</div></section>`;
  return `<section class="dh-card">
    <span class="dh-lbl">Despesas por rubrica</span>
    ${lista.map(r => `<div class="da-atr"><span>${esc(r.nome || '—')}</span><strong>${eur0(r.total_centimos)}</strong></div>`).join('')}
  </section>`;
}

/** Cartão com entradas e saídas por mês (mensal: [{ mes, receitas_centimos, despesas_centimos }]). */
export function blocoMensal(mensal) {
  if (!mensal || !mensal.length) return '';
  const meses = mensal.map(m => m.mes);
  return `<section class="dh-card">
    <div class="dh-row"><span class="dh-lbl">Entradas por mês</span></div>
    ${barrasMensais(meses, [{ nome: 'Entradas', cor: COR_ENTRADAS, valores: mensal.map(m => m.receitas_centimos) }], { altura: 190, largura: 560 })}
    <div class="dh-row" style="margin-top:10px"><span class="dh-lbl">Saídas por mês</span><span class="dh-mut">os picos têm o valor indicado</span></div>
    ${barrasMensais(meses, [{ nome: 'Saídas', cor: COR_SAIDAS, valores: mensal.map(m => m.despesas_centimos) }], { altura: 190, largura: 560 })}
  </section>`;
}

/** Cartão do saldo no fim de cada mês (pontos: [{ mes, valor_centimos }]). */
export function blocoSaldo(pontos, saldoAtual) {
  if (!pontos || !pontos.length) return '';
  return `<section class="dh-card">
    <div class="dh-row"><span class="dh-lbl">Saldo bancário no fim de cada mês</span><strong>${eur0(saldoAtual)}</strong></div>
    ${linhaSaldo(pontos)}
  </section>`;
}

/**
 * v2.28.19 · Cartão "Notas de crédito" (admin e portal).
 * cr = despesas.creditosResumo(ano) (ou a versão gravada no resumo público).
 * O crédito não é dinheiro: não entra nas despesas nem no saldo; desconta nos próximos pagamentos.
 */
const eur2 = (c) => ((c || 0) / 100).toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';

export function blocoCreditos(cr, ano) {
  const linhas = (cr?.porRubrica || []).filter(l => l.disponivel > 0 || l.emitidoAno || l.usadoAno);
  if (!linhas.length) return '';
  const t = cr.totais || {};
  return `<section class="dh-card">
    <div class="dh-row"><span class="dh-lbl">Notas de crédito</span><span class="dh-mut">sem movimento bancário</span></div>
    <div class="da-res" style="margin:8px 0 4px">
      <span class="dh-sub">Crédito disponível<br><span class="dh-mut">desconta nos próximos pagamentos da rúbrica</span></span>
      <strong style="color:#0E7C6E">${eur2(t.disponivel)}</strong>
    </div>
    ${linhas.map(l => `<div class="da-rub">
      <div class="dh-row"><strong>${esc(l.nome)}</strong><span><strong style="color:#0E7C6E">${eur2(l.disponivel)}</strong> <span class="dh-mut">disponível</span></span></div>
      <div class="dh-mut">${ano}: emitido ${eur2(l.emitidoAno)} · usado em pagamentos ${eur2(l.usadoAno)}</div>
    </div>`).join('')}
    <div class="dh-mut" style="margin-top:6px">Os pagamentos feitos com crédito não contam nas despesas nem no saldo, porque não houve saída de dinheiro.</div>
  </section>`;
}
