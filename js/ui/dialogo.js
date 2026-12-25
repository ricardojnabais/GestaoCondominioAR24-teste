/**
 * v03.01 · Avisos, confirmações e perguntas da própria app (em vez das janelas
 * cinzentas do browser: alert / confirm / prompt).
 *
 *   await avisar('Gravado.')                     → Promise<void>, fecha com OK / Enter / Esc
 *   if (await confirmar('Apagar?')) …            → Promise<boolean>
 *   const v = await pedir('Nome:', 'valor')      → Promise<string|null> (null = cancelado)
 *
 * O texto é sempre inserido com textContent (nunca HTML). Quebras de linha (\n) mantêm-se.
 */

let fila = Promise.resolve();   // um diálogo de cada vez, pela ordem em que foram pedidos

function tipoDe(msg) {
  const t = String(msg || '');
  if (/^(❌|⚠|Erro|Não foi possível|Falhou)/i.test(t)) return 'erro';
  if (/^(✓|✅)/.test(t)) return 'ok';
  return 'info';
}

function abrir({ msg, modo, valor = '', okLabel, cancelLabel, perigo = false }) {
  return new Promise((resolve) => {
    const anterior = document.activeElement;
    const ov = document.createElement('div');
    ov.className = 'dlg-ov';
    const box = document.createElement('div');
    box.className = `dlg dlg-${modo === 'avisar' ? tipoDe(msg) : (perigo ? 'erro' : 'info')}`;
    box.setAttribute('role', modo === 'avisar' ? 'alertdialog' : 'dialog');
    box.setAttribute('aria-modal', 'true');
    const p = document.createElement('p');
    p.className = 'dlg-msg';
    p.id = 'dlg-msg-' + Date.now();
    p.textContent = String(msg ?? '').replace(/^(❌|⚠️|⚠|✅|✓)\s*/, '');
    box.setAttribute('aria-describedby', p.id);
    box.appendChild(p);
    let inp = null;
    if (modo === 'pedir') {
      inp = document.createElement('input');
      inp.className = 'dlg-inp';
      inp.value = valor == null ? '' : String(valor);
      box.appendChild(inp);
    }
    const acts = document.createElement('div');
    acts.className = 'dlg-acts';
    const ok = document.createElement('button');
    ok.type = 'button';
    ok.className = 'btn primary' + (perigo ? ' dlg-perigo' : '');
    ok.textContent = okLabel || 'OK';
    if (modo !== 'avisar') {
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'btn';
      cancel.textContent = cancelLabel || 'Cancelar';
      cancel.addEventListener('click', () => fechar(modo === 'pedir' ? null : false));
      acts.appendChild(cancel);
    }
    acts.appendChild(ok);
    box.appendChild(acts);
    ov.appendChild(box);
    document.body.appendChild(ov);
    requestAnimationFrame(() => ov.classList.add('on'));

    function fechar(res) {
      document.removeEventListener('keydown', tecla, true);
      ov.classList.remove('on');
      setTimeout(() => ov.remove(), 160);
      try { anterior?.focus?.(); } catch (e) { /* elemento já não existe */ }
      resolve(res);
    }
    function tecla(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(modo === 'avisar' ? undefined : modo === 'pedir' ? null : false); }
      else if (e.key === 'Enter' && (modo !== 'pedir' || document.activeElement === inp)) { e.preventDefault(); ok.click(); }
      else if (e.key === 'Tab') {   // manter o foco dentro do diálogo
        const f = [...box.querySelectorAll('button, input')];
        const i = f.indexOf(document.activeElement);
        e.preventDefault();
        f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
      }
    }
    ok.addEventListener('click', () => fechar(modo === 'avisar' ? undefined : modo === 'pedir' ? inp.value : true));
    ov.addEventListener('mousedown', (e) => { if (e.target === ov && modo === 'avisar') fechar(undefined); });
    document.addEventListener('keydown', tecla, true);
    (inp || ok).focus();
    if (inp) inp.select();
  });
}

function emFila(opts) {
  if (typeof document === 'undefined') {   // testes em Node: comportamento neutro
    return Promise.resolve(opts.modo === 'confirmar' ? true : opts.modo === 'pedir' ? (opts.valor ?? '') : undefined);
  }
  const p = fila.then(() => abrir(opts));
  fila = p.catch(() => {});
  return p;
}

export const avisar = (msg) => emFila({ msg, modo: 'avisar' });
export const confirmar = (msg, o = {}) => emFila({ msg, modo: 'confirmar', okLabel: o.ok || 'Confirmar', cancelLabel: o.cancelar, perigo: o.perigo ?? /apagar|eliminar|remover|cancelar o recibo|anular|perdem-se|TODOS/i.test(String(msg)) });
export const pedir = (msg, valor = '', o = {}) => emFila({ msg, modo: 'pedir', valor, okLabel: o.ok || 'OK', cancelLabel: o.cancelar });
