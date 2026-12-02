/**
 * DATA SIMULADA · v2.15 · SÓ PARA TESTES
 *
 * Permite testar a passagem de ano sem esperar pelo calendário:
 *   …/GestaoCondominioAR24-teste/?hoje=2027-01-05   → a app comporta-se como se fosse 5/1/2027
 *   …/?hoje=off                                      → volta à data real
 * A data fica guardada na sessão do separador (sobrevive à navegação interna).
 *
 * SEGURANÇA: só funciona no site de TESTE (caminho com "-teste") ou em localhost.
 * Em produção este ficheiro não faz nada, mesmo que alguém acrescente ?hoje= ao endereço.
 *
 * Técnica: só `new Date()` SEM argumentos é deslocado. `Date.now()` mantém a hora real,
 * para não perturbar o Firebase (validade dos tokens de sessão). Os carimbos createdAt
 * continuam com a hora real, o que é o comportamento desejado num teste.
 *
 * Tem de ser o PRIMEIRO import do app.js (corre antes de qualquer outro módulo).
 */

const KEY = 'ar24:hojeSimulado';
const permitido =
  typeof location !== 'undefined' &&
  (location.pathname.includes('-teste') || ['localhost', '127.0.0.1'].includes(location.hostname));

if (permitido) {
  try {
    const param = new URLSearchParams(location.search).get('hoje');
    if (param === 'off') sessionStorage.removeItem(KEY);
    else if (param && /^\d{4}-\d{2}-\d{2}$/.test(param)) sessionStorage.setItem(KEY, param);

    const alvo = sessionStorage.getItem(KEY);
    if (alvo) {
      const RealDate = Date;
      // meio-dia local do dia simulado + o tempo que já passou desde o arranque
      const [y, m, d] = alvo.split('-').map(Number);
      const agoraReal = new RealDate();
      const inicioSim = new RealDate(y, m - 1, d, agoraReal.getHours(), agoraReal.getMinutes(), agoraReal.getSeconds());
      const offset = inicioSim.getTime() - agoraReal.getTime();

      class DataSimulada extends RealDate {
        constructor(...args) {
          if (args.length === 0) super(RealDate.now() + offset);
          else super(...args);
        }
      }
      DataSimulada.now = RealDate.now;   // hora real (ver nota acima)
      DataSimulada.parse = RealDate.parse;
      DataSimulada.UTC = RealDate.UTC;
      globalThis.Date = DataSimulada;
      globalThis.__ar24HojeSimulado = alvo;

      const marcar = () => {
        if (document.getElementById('ar24-data-simulada')) return;
        const b = document.createElement('div');
        b.id = 'ar24-data-simulada';
        b.textContent = `⚠ TESTE · data simulada ${alvo.split('-').reverse().join('/')} · ?hoje=off para sair`;
        b.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99999;background:#b91c1c;color:#fff;' +
          'font:600 12px system-ui;text-align:center;padding:6px';
        document.body.appendChild(b);
      };
      if (document.body) marcar(); else document.addEventListener('DOMContentLoaded', marcar);
      console.warn('[data-simulada] ATIVA:', alvo);
    }
  } catch (e) {
    console.warn('[data-simulada] ignorada:', e);
  }
}
