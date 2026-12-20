/**
 * Página: troca obrigatória de password · Portal do condómino · v2.28.42
 *
 * Regra de segurança 2: a password inicial é aleatória e a troca no 1.º acesso
 * é imposta pelo servidor (claim mustChangePassword + regras Firestore). Enquanto a
 * claim existir, as regras só deixam ler o próprio registo; por isso:
 *  1. o condómino escolhe a nova password (Firebase Auth);
 *  2. a app regista a data da troca no seu registo (passwordAlteradaEm);
 *  3. a administração corre o script `tools/contas-condominos.mjs ativar`, que
 *     retira a claim a quem já trocou → o acesso fica ativo.
 */
import * as auth from '../../auth/local-auth.js';
import * as router from '../router.js';
import { icon } from '../icons.js';

const MIN = 10;

export async function render(container) {
  const s = auth.getSession();
  if (!s || s.role !== 'condomino') return router.navigate('login');
  if (!s.mustChangePassword && !s.aguardaAtivacao) return router.navigate('condomino/home');

  container.innerHTML = `
    <div class="login">
      <div class="login-card">
        <div class="login-mark">${icon('logo-full', 'login-mark-svg')}</div>
        <div class="login-sub">Av. Amália Rodrigues, 24 · Amadora</div>
        <div id="pw-body"></div>
        <div id="pw-msg" style="margin-top:12px;font-size:13px;text-align:center;display:none"></div>
        <button class="login-link" id="pw-sair" style="margin-top:14px">Terminar sessão</button>
      </div>
    </div>`;
  container.querySelector('#pw-sair').addEventListener('click', async () => {
    await auth.logout?.();
    router.navigate('login');
  });
  desenhar(container);
}

function msg(container, texto, erro) {
  const el = container.querySelector('#pw-msg');
  el.textContent = texto;
  el.style.color = erro ? 'var(--red)' : 'var(--green, #15803D)';
  el.style.display = texto ? 'block' : 'none';
}

function desenhar(container) {
  const s = auth.getSession();
  const body = container.querySelector('#pw-body');

  if (s.aguardaAtivacao) {
    body.innerHTML = `
      <div class="login-title">Password alterada ✓</div>
      <div class="login-desc" style="text-align:center">
        Falta a administração ativar o seu acesso. Normalmente fica feito no próprio dia.
      </div>
      <button class="btn-google login-enter" id="pw-verificar" style="margin-top:16px">Verificar agora</button>`;
    body.querySelector('#pw-verificar').addEventListener('click', async (ev) => {
      ev.target.disabled = true;
      const { claimTrocaPendente } = await import('../../auth/firebase-auth.js');
      if (await claimTrocaPendente()) {
        msg(container, 'Ainda não foi ativado. Tente mais tarde.', true);
        ev.target.disabled = false;
        return;
      }
      const sess = auth.getSession();
      sess.aguardaAtivacao = false; sess.mustChangePassword = false;
      sessionStorage.setItem('ar24:session', JSON.stringify(sess));
      window.location.hash = '#condomino/home';
      window.location.reload();   // novas permissões → recarregar os dados
    });
    return;
  }

  body.innerHTML = `
    <div class="login-title">Escolha a sua password</div>
    <div class="login-desc" style="text-align:center">
      Por segurança, a password que recebeu só serve para o primeiro acesso.
    </div>
    <div class="login-form" style="margin-top:12px">
      <label class="login-label">Password que recebeu</label>
      <input type="password" id="pw-atual" autocomplete="current-password">
      <label class="login-label">Nova password (mín. ${MIN} caracteres)</label>
      <input type="password" id="pw-nova" autocomplete="new-password" minlength="${MIN}">
      <label class="login-label">Repetir a nova password</label>
      <input type="password" id="pw-nova2" autocomplete="new-password" minlength="${MIN}">
    </div>
    <button class="btn-google login-enter" id="pw-guardar" style="margin-top:14px">Guardar password</button>`;

  body.querySelector('#pw-guardar').addEventListener('click', async (ev) => {
    const atual = body.querySelector('#pw-atual').value;
    const nova = body.querySelector('#pw-nova').value;
    const nova2 = body.querySelector('#pw-nova2').value;
    msg(container, '');
    if (!atual) return msg(container, 'Indique a password que recebeu.', true);
    if (nova.length < MIN) return msg(container, `A nova password tem de ter pelo menos ${MIN} caracteres.`, true);
    if (nova !== nova2) return msg(container, 'As duas passwords novas não coincidem.', true);
    if (nova === atual) return msg(container, 'A nova password tem de ser diferente da que recebeu.', true);
    if (/^\d{9}$/.test(nova)) return msg(container, 'Não use o NIF nem outro número conhecido.', true);
    ev.target.disabled = true; ev.target.textContent = 'A guardar…';
    try {
      await auth.changeOwnPassword(atual, nova);
      const s = auth.getSession();
      if (!s.aguardaAtivacao) {
        window.location.hash = '#condomino/home';
        window.location.reload();
        return;
      }
      desenhar(container);
    } catch (e) {
      msg(container, e.message || 'Não foi possível alterar a password.', true);
      ev.target.disabled = false; ev.target.textContent = 'Guardar password';
    }
  });
}
