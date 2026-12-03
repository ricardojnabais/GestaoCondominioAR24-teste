/**
 * Gráficos dos painéis (Início e Análise) · v2.28.13
 *
 * Regras (skill dataviz): eixos a começar em zero, grelha em linha fina, sem
 * casas decimais nos eixos, picos identificados com o valor, cores validadas para
 * daltonismo (azul da app para entradas, verde-petróleo para saídas) e o vermelho
 * reservado para problemas. Cada barra tem um `title` com os valores (tooltip).
 */

export const COR_ENTRADAS = '#1E54C7';
export const COR_SAIDAS = '#0F9D8A';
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
  return `<path d="M${x.toFixed(1)},${yBase.toFixed(1)} v${(-(h - r)).toFixed(1)} q0,${-r} ${r},${-r} h${(w - 2 * r).toFixed(1)} q${r},0 ${r},${r} v${(h - r).toFixed(1)} z" fill="${cor}"><title>${titulo}</title></path>`;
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
      out.push(barra(x, pt + ih, bw, ih * v / topo, s.cor, `${s.nome} · ${mesCurto(m)}: ${eur0(s.valores[i])}`));
      if (picos[j](v)) {
        // dois picos seguidos com pouco espaço: o segundo sobe para não se sobrepor
        const sobe = (gw < 48 && rotulados.has(`${j}:${i - 1}`)) ? 13 : 0;
        rotulados.add(`${j}:${i}`);
        out.push(`<text x="${(x + bw / 2).toFixed(1)}" y="${(y(v) - 6 - sobe).toFixed(1)}" font-size="10.5" font-weight="700" fill="#0F172A" text-anchor="middle" font-family="${FONTE}">${eur0(s.valores[i])}</text>`);
      }
    });
    out.push(`<text x="${cx.toFixed(1)}" y="${altura - 8}" font-size="11" fill="#5B6B80" text-anchor="middle" font-family="${FONTE}">${mesCurto(m)}</text>`);
  });
  out.push(`<line x1="${pl}" x2="${largura - pr}" y1="${pt + ih}" y2="${pt + ih}" stroke="#CBD5E1"/></svg>`);
  return out.join('');
}

export function legenda(series) {
  return `<span class="dg-leg">${series.map(s => `<span><i style="background:${s.cor}"></i>${s.nome}</span>`).join('')}</span>`;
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
  out.push(`<path d="${d} L${x(vals.length - 1).toFixed(1)},${pt + ih} L${x(0).toFixed(1)},${pt + ih} Z" fill="#E8EEFA"/>`);
  out.push(`<path d="${d}" fill="none" stroke="${COR_ENTRADAS}" stroke-width="2" stroke-linejoin="round"/>`);
  vals.forEach((v, i) => out.push(`<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="9" fill="transparent"><title>${mesCurto(pontos[i].mes)}: ${eur0(pontos[i].valor_centimos)}</title></circle>`));
  const ul = vals.length - 1;
  out.push(`<circle cx="${x(ul).toFixed(1)}" cy="${y(vals[ul]).toFixed(1)}" r="4.5" fill="${COR_ENTRADAS}" stroke="#fff" stroke-width="2"/>`);
  out.push(`<text x="${(x(ul) + 8).toFixed(1)}" y="${(y(vals[ul]) + 4).toFixed(1)}" font-size="11" font-weight="800" fill="#0F172A" font-family="${FONTE}">${eur0(pontos[ul].valor_centimos)}</text>`);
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
  const cor = (!inverso && pct > 100) ? 'var(--red, #BE123C)' : COR_ENTRADAS;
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
