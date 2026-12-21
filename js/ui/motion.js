/**
 * v2.28.43 · Movimento nos painéis (Início do admin e do portal).
 *
 * Só transform e opacity, curto, e nada com "Reduzir movimento" ligado.
 * - entrada escalonada dos cartões (sobe + aparece; desfoque leve só em PC);
 * - números a contar até ao valor;
 * - barras do gráfico a crescer e medidores a encher;
 * - dica escura ao passar o rato / tocar nas barras.
 *
 * Sem efeitos sobre dados: só lê o DOM já desenhado.
 */

// sem requestAnimationFrame/matchMedia (browsers muito antigos, testes) → sem movimento
const reduzido = () => typeof requestAnimationFrame !== 'function' || typeof matchMedia !== 'function'
  || matchMedia('(prefers-reduced-motion: reduce)').matches;

const CARTOES = '.dh-card, .pt-card, .pt-tile, .ck-hero, .pt-top';
const NUMEROS = '.dh-big, .dh-num, .pt-big';

/** Anima um painel acabado de desenhar. `root` = elemento que contém os cartões. */
export function animarPainel(root) {
  if (!root) return;
  ativarDicas(root);
  if (reduzido()) return;
  root.classList.add('mv-on');

  // 1 · entrada escalonada (máx. 10 passos para não arrastar)
  [...root.querySelectorAll(CARTOES)].forEach((el, i) => {
    el.style.setProperty('--mv-i', Math.min(i, 10));
    el.classList.add('mv-in');
    // tirar a classe no fim: um transform preso no cartão mudaria o posicionamento de janelas lá dentro
    el.addEventListener('animationend', function fim(e) {
      if (e.target !== el) return;
      el.classList.remove('mv-in');
      el.removeEventListener('animationend', fim);
    });
  });

  // 2 · números a contar
  root.querySelectorAll(NUMEROS).forEach((el, i) => contar(el, 120 + Math.min(i, 8) * 50));

  // 3 · gráficos (barras e linha do saldo)
  animarGraficos(root);

  // 4 · medidores: encher a partir de zero (barra pequena; width é aceitável aqui)
  root.querySelectorAll('.dg-meter-fill').forEach(f => {
    const alvo = f.style.width;
    f.style.width = '0%';
    requestAnimationFrame(() => requestAnimationFrame(() => { f.style.width = alvo; }));
  });
}

/**
 * Gráficos SVG de dash-graficos: barras crescem e a linha do saldo desenha-se
 * quando o gráfico aparece no ecrã. Pode ser usado fora dos painéis (Análise, Contas do prédio).
 */
export function animarGraficos(root) {
  if (!root) return;
  ativarDicas(root);
  if (reduzido()) return;
  root.classList.add('mv-on');
  root.querySelectorAll('.dg-svg').forEach(svg => {
    svg.querySelectorAll('.dg-bar').forEach((b, i) => b.style.setProperty('--mv-d', i));
    // as barras crescem quando o gráfico aparece no ecrã (no telemóvel fica mais abaixo)
    if (typeof IntersectionObserver !== 'function') { svg.classList.add('mv-vis'); return; }
    const io = new IntersectionObserver((ents) => {
      if (ents.some(e => e.isIntersecting)) { svg.classList.add('mv-vis'); io.disconnect(); }
    }, { threshold: 0.25 });
    io.observe(svg);
  });
}

/** Números pt-PT dentro do texto: "1 486,00 €", "82%", "7 / 10". */
const RE_NUM = /\d{1,3}(?:[\s\u00A0\u202F.]\d{3})*(?:,\d+)?|\d+(?:,\d+)?/g;

function contar(el, atraso = 0) {
  // só elementos com texto simples (sem filhos), para não estragar marcação
  if (el.children.length || el.dataset.mvContado) return;
  const original = el.textContent;
  const partes = [];
  let m;
  RE_NUM.lastIndex = 0;
  while ((m = RE_NUM.exec(original))) {
    const txt = m[0];
    const dec = (txt.split(',')[1] || '').length;
    const sep = (txt.match(/[\s\u00A0\u202F.]/) || [null])[0];
    const valor = parseFloat(txt.replace(/[\s\u00A0\u202F.]/g, '').replace(',', '.'));
    if (!isFinite(valor)) continue;
    partes.push({ ini: m.index, fim: m.index + txt.length, valor, dec, sep });
  }
  if (!partes.length) return;
  el.dataset.mvContado = '1';
  const fmt = (v, p) => {
    let [int, frac] = v.toFixed(p.dec).split('.');
    if (p.sep && int.length > 3) int = int.replace(/\B(?=(\d{3})+(?!\d))/g, p.sep);
    return frac ? `${int},${frac}` : int;
  };
  const montar = (k) => {
    let s = '', pos = 0;
    for (const p of partes) { s += original.slice(pos, p.ini) + fmt(p.valor * k, p); pos = p.fim; }
    return s + original.slice(pos);
  };
  const dur = 700;
  el.textContent = montar(0);
  let t0 = null;
  const passo = (t) => {
    if (!el.isConnected) return;
    if (t0 === null) t0 = t + atraso;
    const k = Math.max(0, Math.min(1, (t - t0) / dur));
    const e = 1 - Math.pow(1 - k, 3);
    if (k >= 1) { el.textContent = original; return; }
    el.textContent = montar(e);
    requestAnimationFrame(passo);
  };
  requestAnimationFrame(passo);
}

/* ── Dica escura das barras (substitui o <title> nativo, lento e cinzento) ── */
let dica = null;
function ativarDicas(root) {
  const barras = root.querySelectorAll('.dg-bar, .dg-pt');
  if (!barras.length) return;
  if (!dica) {
    dica = document.createElement('div');
    dica.className = 'mv-dica';
    dica.setAttribute('role', 'status');
    document.body.appendChild(dica);
  }
  const mostrar = (b, x, y) => {
    dica.textContent = b.dataset.dica || '';
    dica.style.left = `${Math.min(x + 14, window.innerWidth - dica.offsetWidth - 8)}px`;
    dica.style.top = `${Math.max(8, y - 44)}px`;
    dica.classList.add('on');
    root.querySelectorAll('.dg-bar.on, .dg-pt.on').forEach(o => o !== b && o.classList.remove('on'));
    b.classList.add('on');
  };
  const esconder = (b) => { dica.classList.remove('on'); b?.classList.remove('on'); };
  barras.forEach(b => {
    if (b.dataset.mvDica) return;   // já ativado (gráfico redesenhado no mesmo sítio)
    b.dataset.mvDica = '1';
    const t = b.querySelector('title');
    if (t) { b.dataset.dica = t.textContent; t.remove(); b.setAttribute('aria-label', b.dataset.dica); }
    b.addEventListener('mousemove', e => mostrar(b, e.clientX, e.clientY));
    b.addEventListener('mouseleave', () => esconder(b));
    b.addEventListener('click', e => {
      // no telemóvel o toque mostra a dica sem abrir a página do cartão
      if (typeof matchMedia === 'function' && !matchMedia('(hover: hover)').matches) { e.preventDefault(); e.stopPropagation(); mostrar(b, e.clientX, e.clientY); }
    });
  });
  // esconder ao sair da página ou ao fazer scroll
  const fora = () => esconder(root.querySelector('.dg-bar.on, .dg-pt.on'));
  window.addEventListener('scroll', fora, { passive: true, once: true });
}

/** Esqueleto com a forma dos cartões, enquanto os dados chegam. */
export function esqueletoAdmin() {
  const ln = (w, h = 12) => `<span class="sk" style="width:${w};height:${h}px"></span>`;
  return `
    <div class="dh-card dh-saldo sk-card">${ln('40%')}${ln('65%', 30)}${ln('80%')}</div>
    <div class="dh-card dh-cob sk-card">${ln('45%')}${ln('30%', 30)}${ln('85%')}${ln('100%', 8)}</div>
    <div class="dh-card dh-strip sk-card">${ln('30%')}${ln('55%', 22)}${ln('70%')}</div>
    <div class="dh-card dh-aten sk-card">${ln('50%')}${ln('100%', 44)}${ln('100%', 44)}${ln('100%', 44)}</div>
    <div class="dh-card dh-graf sk-card">${ln('45%')}${ln('100%', 200)}</div>`;
}

export function esqueletoPortal() {
  const ln = (w, h = 12) => `<span class="sk" style="width:${w};height:${h}px"></span>`;
  return `<div class="app pt"><main class="main pt-main" aria-busy="true" aria-label="A carregar">
    <div class="pt-top">${ln('56px', 56)}<span style="flex:1;display:flex;flex-direction:column;gap:8px">${ln('30%')}${ln('55%', 22)}</span></div>
    <section class="pt-card sk-card">${ln('60%', 18)}${ln('85%')}</section>
    <section class="pt-card sk-card">${ln('35%')}${ln('70%', 22)}${ln('100%', 44)}</section>
    <section class="pt-card sk-card">${ln('25%')}${ln('100%', 56)}</section>
  </main></div>`;
}
