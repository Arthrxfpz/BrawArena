/* ===================== TELAS DO MODO ONLINE =====================
   login Google > nome de usuário > início (criar / entrar) > sala */

// regras que o dono da sala pode mudar: [chave, rótulo, opções [valor, texto]]
const OPCOES = [
  ['Partida', [
    ['arena', 'Arena', () => [[-1, 'Aleatória'], ...STAGES.map((s, i) => [i, s.name])]],
    ['mapa', 'Plataformas', [['normal', 'Normais'], ['chao', 'Só o chão'], ['larga', 'Arena larga'], ['muitas', 'Muitas']]],
    ['rounds', 'Rounds para vencer', [1, 2, 3, 5, 7].map(v => [v, v])],
    ['tempo', 'Tempo por round', [[0, 'Sem limite'], [30, '30 s'], [60, '60 s'], [99, '99 s']]],
    ['escolha', 'Escolha de lutador', [['livre', 'Livre'], ['aleatoria', 'Aleatória'], ['espelho', 'Espelho (mesmo lutador)']]]
  ]],
  ['Combate', [
    ['vida', 'Vida', [[.5, '50%'], [1, '100%'], [1.5, '150%'], [2, '200%'], [3, '300%']]],
    ['dano', 'Dano', [[.5, '50%'], [1, '100%'], [1.5, '150%'], [2, '200%'], [3, '300%']]],
    ['empurrao', 'Empurrão', [[.5, 'Fraco'], [1, 'Normal'], [1.5, 'Forte'], [2.5, 'Absurdo']]],
    ['rec', 'Recarga', [[1.5, 'Lenta'], [1, 'Normal'], [.5, 'Rápida'], [0, 'Sem recarga']]],
    ['skills', 'Habilidades', [[1, 'Ligadas'], [0, 'Desligadas']]],
    ['furia', 'Fúria', [['normal', 'Normal'], ['rapida', 'Enche rápido'], ['infinita', 'Sempre cheia'], ['off', 'Desligada']]],
    ['roubo', 'Roubo de vida', [[0, 'Não'], [.2, '20%'], [.5, '50%']]],
    ['regen', 'Regeneração', [[0, 'Não'], [1, 'Lenta'], [3, 'Rápida']]]
  ]],
  ['Movimento', [
    ['vel', 'Velocidade', [[.75, 'Lenta'], [1, 'Normal'], [1.3, 'Rápida'], [1.6, 'Turbo']]],
    ['pulo', 'Força do pulo', [[.8, 'Baixo'], [1, 'Normal'], [1.25, 'Alto']]],
    ['pulos', 'Pulos no ar', [[1, '1 pulo'], [2, '2 pulos'], [3, '3 pulos'], [5, '5 pulos']]],
    ['grav', 'Gravidade', [[.5, 'Lua'], [.75, 'Leve'], [1, 'Normal'], [1.4, 'Pesada']]]
  ]],
  ['Conexão', [
    ['justo', 'Igualar o atraso', [[1, 'Sim'], [0, 'Não']]]
  ]]
];
const PADRAO_SALA = { ...REGRAS_PADRAO, arena: -1, escolha: 'livre', justo: 1, proibidos: [] };
const PRESETS = {
  'Clássico': {},
  'Lua': { grav: .5, pulos: 3, empurrao: 1.5 },
  'Caos': { rec: .5, furia: 'rapida', empurrao: 1.5, vel: 1.3, mapa: 'muitas' },
  'Morte súbita': { dano: 3, rounds: 5, tempo: 30 },
  'Só na porrada': { skills: 0, furia: 'off', mapa: 'chao' }
};
const opcoesDe = o => typeof o === 'function' ? o() : o;
// aceita apenas valores conhecidos (o que vem da rede não é confiável)
function limparRegras(r) {
  const out = { ...PADRAO_SALA, proibidos: [] };
  for (const [, lista] of OPCOES) for (const [k, , op] of lista)
    if (r && opcoesDe(op).some(([v]) => v === r[k])) out[k] = r[k];
  if (r && Array.isArray(r.proibidos)) {
    const p = [...new Set(r.proibidos.filter(i => Number.isInteger(i) && i >= 0 && i < CH.length))];
    if (p.length < CH.length) out.proibidos = p;
  }
  return out;
}

const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const Telas = (() => {
  const TELAS = ['onLogin', 'onNome', 'onHome', 'onSala', 'onPausa', 'onOver'];
  document.body.insertAdjacentHTML('beforeend', `
  <div id="onLogin" class="scr on hide">
    <h2>Jogar Online</h2>
    <p>Entre com sua conta Google para jogar com um amigo.</p>
    <button class="btn" id="bGoogle">Entrar com Google</button>
    <p class="aviso" role="alert"></p>
    <button class="btn sec" data-voltar>Voltar</button>
  </div>
  <div id="onNome" class="scr on hide">
    <h2>Seu nome de usuário</h2>
    <p>É assim que o outro jogador vai ver você.</p>
    <form id="fNome"><input id="iNome" maxlength="16" autocomplete="off" placeholder="3 a 16 letras ou números"><button class="btn">Salvar</button></form>
    <p class="aviso" role="alert"></p>
    <button class="btn sec" data-voltar>Voltar</button>
  </div>
  <div id="onHome" class="scr on hide">
    <h2>Olá, <span id="meuNome"></span>!</h2>
    <div class="painel">
      <button class="btn" id="bCriar">Criar sala</button>
      <div class="ou">ou entre com o código</div>
      <form id="fEntrar"><input id="iCodigo" maxlength="5" autocomplete="off" autocapitalize="characters" placeholder="CÓDIGO"><button class="btn sec">Entrar</button></form>
    </div>
    <p class="aviso" role="alert"></p>
    <div class="linha"><button class="link" id="bTrocar">Trocar nome</button><button class="link" id="bSair">Sair da conta</button></div>
    <button class="btn sec" data-voltar>Voltar</button>
  </div>
  <div id="onSala" class="scr on hide">
    <div class="topo">
      <div>Código da sala <b id="codigo"></b> <button class="link" id="bCopiar">Copiar</button></div>
      <div id="status"></div>
    </div>
    <div class="sala">
      <section class="lutadores">
        <div class="duelo"><div class="vaga" id="vaga0"></div><b>×</b><div class="vaga" id="vaga1"></div></div>
        <div class="grade" id="grade"></div>
        <p class="dica" id="dica"></p>
      </section>
      <section class="ajustes">
        <div class="presets" id="presets"></div>
        <div id="ajustes"></div>
      </section>
    </div>
    <p class="aviso" role="alert"></p>
    <div class="btns"><button class="btn" id="bAcao"></button><button class="btn sec" id="bDeixar">Sair da sala</button></div>
  </div>
  <div id="onPausa" class="scr on hide">
    <h2>A partida continua rolando</h2>
    <div class="btns"><button class="btn" id="bContinuar">Voltar ao jogo</button><button class="btn sec" id="bLobby">Encerrar e voltar à sala</button><button class="btn sec" id="bAbandonar">Sair da sala</button></div>
  </div>
  <div id="onOver" class="scr on hide">
    <div><h1 id="onVenceu"></h1><p id="onPlacar"></p></div>
    <div class="btns"><button class="btn" id="bDeNovo">Voltar à sala</button><button class="btn sec" id="bSairFim">Sair da sala</button></div>
  </div>`);

  const mostrar = id => {
    TELAS.forEach(t => $(t).classList.toggle('hide', t !== id));
    if (id) $(id).querySelectorAll('.aviso').forEach(a => a.textContent = '');
  };
  const aviso = (tela, texto) => { $(tela).querySelector('.aviso').textContent = texto || ''; };
  // teclas digitadas nos campos não podem chegar no jogo (A, D, M, espaço...)
  ['onNome', 'onHome', 'onSala'].forEach(id => {
    for (const ev of ['keydown', 'keyup'])
      $(id).addEventListener(ev, e => { if (e.target.matches('input,select')) e.stopPropagation(); });
  });

  // monta os controles de regras; aoMudar(regras)
  function montarAjustes(aoMudar, lerRegras) {
    $('ajustes').innerHTML = OPCOES.map(([titulo, lista]) => `<fieldset><legend>${titulo}</legend>${lista.map(([k, rotulo, op]) =>
      `<label>${rotulo}<select data-r="${k}">${opcoesDe(op).map(([v, t], i) => `<option value="${i}">${esc(t)}</option>`).join('')}</select></label>`).join('')}</fieldset>`).join('')
      + '<fieldset><legend>Lutadores liberados</legend><div class="liberados">' + CH.map((c, i) => `<button type="button" data-ban="${i}">${esc(c.nome)}</button>`).join('') + '</div></fieldset>';
    $('presets').innerHTML = Object.keys(PRESETS).map(n => `<button type="button" data-preset="${n}">${n}</button>`).join('');
    $('ajustes').onchange = e => {
      const k = e.target.dataset.r; if (!k) return;
      const op = OPCOES.flatMap(g => g[1]).find(o => o[0] === k)[2];
      aoMudar({ ...lerRegras(), [k]: opcoesDe(op)[+e.target.value][0] });
    };
    $('ajustes').onclick = e => {
      const b = e.target.closest('[data-ban]'); if (!b) return;
      const r = lerRegras(), i = +b.dataset.ban;
      const p = r.proibidos.includes(i) ? r.proibidos.filter(x => x !== i) : [...r.proibidos, i];
      if (p.length < CH.length) aoMudar({ ...r, proibidos: p });
    };
    $('presets').onclick = e => {
      const b = e.target.closest('[data-preset]'); if (!b) return;
      aoMudar({ ...PADRAO_SALA, arena: lerRegras().arena, ...PRESETS[b.dataset.preset], proibidos: [] });
    };
  }
  function pintarAjustes(r, souDono) {
    for (const [, lista] of OPCOES) for (const [k, , op] of lista) {
      const s = $('ajustes').querySelector(`[data-r="${k}"]`);
      s.value = opcoesDe(op).findIndex(([v]) => v === r[k]);
      s.disabled = !souDono;
      s.classList.toggle('mudou', r[k] !== PADRAO_SALA[k]);
    }
    $('ajustes').querySelectorAll('[data-ban]').forEach(b => {
      b.classList.toggle('off', r.proibidos.includes(+b.dataset.ban)); b.disabled = !souDono;
    });
    $('presets').hidden = !souDono;
  }

  function retrato(canvas, i, dir, escala, y) {
    const c = canvas.getContext('2d'); c.clearRect(0, 0, canvas.width, canvas.height);
    c.save(); c.translate(canvas.width / 2, y); c.scale(dir * escala, escala);
    drawChar(c, { ci: CH[i], dir: 1, anim: 0, onG: true, lock: 0, stun: 0 }, 0, 0); c.restore();
  }

  return { mostrar, aviso, montarAjustes, pintarAjustes, retrato };
})();
