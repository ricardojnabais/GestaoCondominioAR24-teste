/**
 * v2.28.45 · "Orçamento cumprido": medidor circular em segmentos (admin e portal).
 *
 * Mostra quanto do orçamento já foi gasto (ou recebido). Passar o rato numa linha
 * (ou tocar, no telemóvel) mostra no medidor o orçamentado, o gasto e a percentagem
 * dessa linha. Sem a linha selecionada, mostra o total das despesas.
 *
 * Só números agregados: no portal usa o resumo público (sem nomes de condóminos).
 */
import { escHtml } from '../utils/html.js';

const N = 42;                       // nº de segmentos do arco
const INI = 135, ARCO = 270;        // arco de 270°, aberto em baixo
const C = 110, R1 = 80, R2 = 97;    // centro e raios (viewBox 220×220)

const eur = (c) => Math.round((c || 0) / 100).toLocaleString('pt-PT') + ' €';
const reduzido = () => typeof requestAnimationFrame !== 'function' || typeof matchMedia !== 'function'
  || matchMedia('(prefers-reduced-motion: reduce)').matches;

function pctAnoDecorrido(ano) {
  const a = Number(ano), hoje = new Date();
  if (hoje.getFullYear() > a) return 100;
  if (hoje.getFullYear() < a) return 0;
  const ini = new Date(a, 0, 1), fim = new Date(a + 1, 0, 1);
  return Math.round((hoje - ini) / (fim - ini) * 100);
}

const ponto = (ang, r) => {
  const t = ang * Math.PI / 180;
  return [(C + r * Math.cos(t)).toFixed(1), (C + r * Math.sin(t)).toFixed(1)];
};

/** Linhas do cartão: total de despesas, receitas e cada rúbrica. */
function itensDe(sumario, execucao) {
  const itens = [{
    id: 'desp', nome: 'Despesas do ano', tipo: 'desp', total: true,
    orcado: sumario.despesas?.orcado || 0, real: sumario.despesas?.realizado || 0,
  }, {
    id: 'rec', nome: 'Receitas do ano', tipo: 'rec', total: true,
    orcado: sumario.receitas?.orcado || 0, real: sumario.receitas?.realizado || 0,
  }];
  (execucao || [])
    .filter(r => (r.orcado_centimos || 0) > 0 || (r.realizado_centimos || 0) > 0)
    .forEach((r, i) => itens.push({
      id: 'r' + i, nome: r.nome || 'Rúbrica', tipo: 'desp',
      orcado: r.orcado_centimos || 0, real: r.realizado_centimos || 0,
    }));
  return itens;
}

const pctDe = (it) => it.orcado > 0 ? Math.round(it.real / it.orcado * 100) : null;

/**
 * Estado de cor de uma linha: ok (azul), alerta (âmbar: a gastar mais depressa do que o
 * ano avança), acima (vermelho: passou o orçado ou não estava orçado), bom (receita cumprida).
 */
function estado(it, marca) {
  const p = pctDe(it);
  if (it.tipo === 'rec') return p !== null && p >= 100 ? 'bom' : 'ok';
  if (p === null) return it.real > 0 ? 'acima' : 'ok';
  if (p > 100) return 'acima';
  if (p > marca + 15) return 'alerta';
  return 'ok';
}

/**
 * HTML do cartão. `classe` = classe do cartão na página (dh-card no admin, pt-card no portal).
 * Devolve '' se não houver orçamento aprovado nem rascunho com números.
 */
export function cartao(sumario, execucao, ano, { classe = 'dh-card', extra = '', rota = '', compacto = false } = {}) {
  if (!sumario || sumario.estado !== 'aprovado') {
    const txt = sumario && sumario.estado === 'rascunho'
      ? `O orçamento de ${ano} aguarda aprovação em assembleia.`
      : `Ainda não há orçamento aprovado para ${ano}.`;
    return `<section class="${classe} og ${extra}"><span class="og-tit">Orçamento ${escHtml(ano)} cumprido</span><div class="og-vazio">${txt}</div></section>`;
  }
  const itens = itensDe(sumario, execucao);
  const marca = pctAnoDecorrido(ano);
  const segs = [];
  for (let i = 0; i < N; i++) {
    const ang = INI + ARCO * i / (N - 1);
    const [x1, y1] = ponto(ang, R1), [x2, y2] = ponto(ang, R2);
    segs.push(`<line class="og-seg" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
  }
  const [mx, my] = ponto(INI + ARCO * Math.min(100, marca) / 100, R2 + 9);
  const linhas = itens.map((it, k) => {
    const p = pctDe(it);
    const est = estado(it, marca);
    return `<button type="button" class="og-it ${it.total ? 'og-tot' : ''} ${k === 0 ? 'sel' : ''}" data-k="${k}" aria-pressed="${k === 0}">
      <span class="og-nm">${escHtml(it.nome)}</span>
      <span class="og-pc og-${est}">${p === null ? (it.real > 0 ? 'não orçado' : '—') : p + '%'}</span>
      <span class="og-tr"><i class="og-${est}" style="width:${Math.min(100, p ?? (it.real > 0 ? 100 : 0))}%"></i></span>
    </button>`;
  }).join('');
  const dados = escHtml(JSON.stringify(itens.map(i => [i.nome, i.tipo, i.orcado, i.real])));
  return `<section class="${classe} og ${compacto === 'auto' ? 'og-auto' : compacto ? 'og-compacto' : ''} ${extra}" data-og="${dados}" data-og-marca="${marca}" ${rota ? `data-og-rota="${escHtml(rota)}"` : ''}>
    <div class="og-cab"><span class="og-tit">Orçamento ${escHtml(ano)} cumprido</span>
      <span class="og-leg"><i></i>esperado até hoje · ${marca}%</span></div>
    <div class="og-corpo">
      <div class="og-med">
        <div class="og-arco">
          <svg viewBox="0 0 220 220" aria-hidden="true">${segs.join('')}
            <circle class="og-marca" cx="${mx}" cy="${my}" r="3.5"/></svg>
          <div class="og-centro" aria-live="polite">
            <span class="og-nome"></span>
            <strong class="og-pct">0%</strong>
            <span class="og-de"></span>
          </div>
        </div>
        <div class="og-tres">
          <div><span>Orçamentado</span><strong class="og-v1">—</strong></div>
          <div><span class="og-l2">Gasto</span><strong class="og-v2">—</strong></div>
          <div><span class="og-l3">Por gastar</span><strong class="og-v3">—</strong></div>
        </div>
      </div>
      ${compacto === true ? '' : `<div class="og-lista" role="list">${linhas}</div>`}
    </div>
    ${compacto && rota ? `<a class="og-ver" href="#" data-route="${escHtml(rota)}">Ver por rúbrica ›</a>` : ''}
    ${compacto === true ? '' : `<div class="og-dica">${typeof matchMedia === 'function' && matchMedia('(hover: hover)').matches ? 'Passe o rato' : 'Toque'} numa linha para a ver no medidor</div>`}
  </section>`;
}

/** Liga o cartão: animação de entrada, rato/toque nas linhas. Chamar depois de inserir o HTML. */
export function ativar(root) {
  root?.querySelectorAll('.og[data-og]').forEach(card => {
    if (card.dataset.ogOn) return;
    card.dataset.ogOn = '1';
    let itens;
    try { itens = JSON.parse(card.dataset.og).map(([nome, tipo, orcado, real]) => ({ nome, tipo, orcado, real })); }
    catch (e) { return; }
    const marca = Number(card.dataset.ogMarca) || 0;
    const segs = [...card.querySelectorAll('.og-seg')];
    const q = (s) => card.querySelector(s);
    const botoes = [...card.querySelectorAll('.og-it')];
    let acesos = 0, numAtual = 0, sel = 0, anim = null;

    const mostrar = (k, imediato = false) => {
      const it = itens[k];
      const p = pctDe(it);
      const est = estado(it, marca);
      const alvo = p === null ? (it.real > 0 ? N : 0) : Math.round(Math.min(100, p) / 100 * N);
      const sobe = alvo >= acesos;
      segs.forEach((s, i) => {
        s.setAttribute('class', `og-seg ${i < alvo ? 'on og-' + est : ''}`);
        const d = imediato || reduzido() ? 0
          : sobe ? Math.max(0, i - acesos) * 13 : Math.max(0, acesos - 1 - i) * 8;
        s.style.transitionDelay = `${d}ms`;
      });
      acesos = alvo;
      // centro e valores
      q('.og-nome').textContent = it.nome;
      q('.og-de').textContent = p === null ? (it.real > 0 ? 'não estava orçado' : 'sem movimento') : `de ${eur(it.orcado)}`;
      q('.og-pct').className = `og-pct og-${est}`;
      q('.og-v1').textContent = it.orcado ? eur(it.orcado) : '—';
      q('.og-l2').textContent = it.tipo === 'rec' ? 'Recebido' : 'Gasto';
      q('.og-v2').textContent = eur(it.real);
      const dif = it.orcado - it.real;
      q('.og-l3').textContent = it.tipo === 'rec' ? (dif >= 0 ? 'Falta receber' : 'Acima do previsto') : (dif >= 0 ? 'Por gastar' : 'Ultrapassado');
      q('.og-v3').textContent = it.orcado ? eur(Math.abs(dif)) : '—';
      q('.og-v3').className = `og-v3 ${it.tipo === 'desp' && dif < 0 ? 'og-acima' : ''}`;
      // número a contar
      const fim = p ?? 0, ini = numAtual;
      numAtual = fim;
      if (anim) cancelAnimationFrame(anim);
      if (imediato || reduzido() || p === null) { q('.og-pct').textContent = p === null ? '—' : `${fim}%`; return; }
      let t0 = null;
      const passo = (t) => {
        if (t0 === null) t0 = t;
        const k2 = Math.min(1, (t - t0) / 550), e = 1 - Math.pow(1 - k2, 3);
        q('.og-pct').textContent = `${Math.round(ini + (fim - ini) * e)}%`;
        if (k2 < 1) anim = requestAnimationFrame(passo);
      };
      anim = requestAnimationFrame(passo);
    };

    const selecionar = (k) => {
      sel = k;
      botoes.forEach((b, i) => { b.classList.toggle('sel', i === k); b.setAttribute('aria-pressed', String(i === k)); });
      mostrar(k);
    };
    const rato = typeof matchMedia === 'function' && matchMedia('(hover: hover)').matches;
    botoes.forEach((b, k) => {
      if (rato) b.addEventListener('mouseenter', () => { if (k !== sel || acesos === 0) mostrar(k); });
      b.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        selecionar(k);
        // no telemóvel, se o medidor estiver fora do ecrã, trazê-lo à vista
        if (!rato) {
          const r = q('.og-arco').getBoundingClientRect();
          if (r.top < 60 || r.bottom > window.innerHeight) q('.og-med').scrollIntoView({ behavior: reduzido() ? 'auto' : 'smooth', block: 'center' });
        }
      });
    });
    if (rato) q('.og-lista')?.addEventListener('mouseleave', () => mostrar(sel));

    // entrada: arco enche quando o cartão aparece no ecrã
    q('.og-nome').textContent = itens[0].nome;
    if (reduzido() || typeof IntersectionObserver !== 'function') { mostrar(0, reduzido()); return; }
    const io = new IntersectionObserver((ents) => {
      if (ents.some(e => e.isIntersecting)) { io.disconnect(); setTimeout(() => mostrar(0), 150); }
    }, { threshold: 0.3 });
    io.observe(card);
  });
}
