/* ===================== SALA E PARTIDA ONLINE =====================
   O DONO da sala roda o jogo (física, golpes, placar) e manda o estado.
   O CONVIDADO manda só os comandos e desenha o que recebe. */
(() => {
  const orig = { gameStep, keyIn, burst, sfx, togglePause, toMenu, showOver, label };
  const PLATS_NORMAIS = PLATS.map(p => ({ ...p }));
  const MAPAS = {
    normal: PLATS_NORMAIS,
    chao: [PLATS_NORMAIS[0]],
    larga: [{ x: 160, y: 500, w: 960, h: 30, main: 1 }, ...PLATS_NORMAIS.slice(1)],
    muitas: [...PLATS_NORMAIS, { x: 290, y: 165, w: 150, h: 20 }, { x: 840, y: 165, w: 150, h: 20 }, { x: 565, y: 360, w: 150, h: 20 }]
  };
  const usarMapa = m => PLATS.splice(0, PLATS.length, ...MAPAS[m].map(p => ({ ...p })));

  let nome = '', online_aberto = false, tarefas = [];
  let sala = null; // { codigo, dono, regras, host, guest, match, link, ... }
  const zerado = () => ({ H: 0, L: 0, R: 0, D: 0, J: 0, A: 0, C: 0, S1: 0, S2: 0, F: 0 });

  /* ---------- entrada no modo online ---------- */
  function telaOnline(id) {
    state = 'on'; train = null; paused = false;
    ['menu', 'sel', 'diff', 'train', 'over', 'pause'].forEach(x => $(x).classList.add('hide'));
    Telas.mostrar(id);
  }
  const erroTexto = e => {
    const c = (e && (e.code || e.message) || '') + '';
    if (/popup-closed|cancelled-popup/.test(c)) return 'Login cancelado.';
    if (/popup-blocked/.test(c)) return 'O navegador bloqueou a janela do Google. Libere pop-ups e tente de novo.';
    if (/unauthorized-domain/.test(c)) return 'Este endereço não está autorizado no Firebase (Authentication > Settings > Domínios autorizados).';
    if (/operation-not-allowed/.test(c)) return 'Ative o login com Google no console do Firebase.';
    if (/permission.?denied/i.test(c)) return 'O Firebase negou o acesso. Publique as regras do arquivo database.rules.json.';
    return (e && e.message) || 'Algo deu errado.';
  };
  async function ocupado(botao, tela, fn) {
    botao.disabled = true; Telas.aviso(tela, '');
    try { await fn(); } catch (e) { console.warn(e); Telas.aviso(tela, erroTexto(e)); }
    botao.disabled = false;
  }
  async function abrir() {
    telaOnline('onLogin');
    if (!Rede.configurado()) { Telas.aviso('onLogin', 'Falta configurar o Firebase: preencha online/firebase-config.js (veja o LEIA-ME).'); $('bGoogle').disabled = true; return; }
    if (location.protocol === 'file:') { Telas.aviso('onLogin', 'O login do Google não funciona abrindo o arquivo direto. Publique no Firebase Hosting (veja o LEIA-ME).'); $('bGoogle').disabled = true; return; }
    online_aberto = true;
    await ocupado($('bGoogle'), 'onLogin', async () => {
      await Rede.iniciar();
      if (!online_aberto) return Rede.desconectar(); // voltou ao menu enquanto carregava
      Rede.conectar();
      if (Rede.usuario()) await depoisDoLogin();
    });
  }
  function fecharOnline() { online_aberto = false; Rede.desconectar(); Telas.mostrar(null); orig.toMenu(); }
  async function depoisDoLogin() {
    nome = await Rede.lerNome() || '';
    if (state !== 'on') return;
    if (nome) inicio(); else pedirNome();
  }
  function pedirNome() { telaOnline('onNome'); $('iNome').value = nome; $('iNome').focus(); }
  function inicio(mensagem) {
    telaOnline('onHome'); $('meuNome').textContent = nome;
    Telas.aviso('onHome', mensagem);
  }

  /* ---------- sala ---------- */
  function abrirSala(codigo, souDono, sid) {
    sala = { codigo, dono: souDono, regras: limparRegras(), host: null, guest: null, match: null, link: null, sid: souDono ? null : sid, modo: null, ping: null, amostras: [], n: 0, escutas: [] };
    telaOnline('onSala');
    $('codigo').textContent = codigo;
    ligarTarefas();
    Telas.montarAjustes(mudarRegras, () => sala.regras);
    const ouvir = (parte, fn) => {
      const r = Rede.ref('rooms/' + codigo + '/' + parte), cb = s => { if (sala && sala.codigo === codigo) fn(s.val()); };
      r.on('value', cb, e => console.warn(e)); sala.escutas.push(() => r.off('value', cb));
    };
    ouvir('host', v => {
      if (!v) return deixarSala(sala.dono ? 'A conexão caiu e a sala foi fechada.' : 'O dono fechou a sala.');
      sala.host = v; pintarSala();
    });
    ouvir('guest', v => {
      sala.guest = v;
      if (sala.dono) {
        const novo = v ? v.sid : null;
        if (novo !== sala.sid) {
          fecharLink(); sala.sid = novo;
          if (novo) conectar();
          if (sala.match) { encerrarPartida(); Telas.aviso('onSala', 'O outro jogador saiu da partida.'); }
        }
      } else if (!v) return deixarSala('Você saiu da sala.');
      pintarSala();
    });
    if (!souDono) {
      ouvir('rules', v => { try { sala.regras = limparRegras(JSON.parse(v)); } catch (e) {} pintarSala(); });
      ouvir('match', v => {
        if (v && v !== sala.match) { sala.match = v; try { comecarPartida(JSON.parse(v)); } catch (e) { console.warn(e); } }
        else if (!v && sala.match) encerrarPartida();
      });
      conectar();
    }
  }
  function conectar() {
    sala.link = Rede.ligar(sala.codigo, sala.sid, sala.dono, receber, m => { if (sala) { sala.modo = m; pintarSala(); ping(); } });
  }
  function fecharLink() {
    if (sala.link) sala.link.fechar();
    sala.link = null; sala.modo = null; sala.ping = null; sala.amostras = [];
  }
  function deixarSala(mensagem) {
    if (!sala) return inicio(mensagem);
    const s = sala;
    fecharLink(); sala = null;
    desligarTarefas();
    s.escutas.forEach(f => f());
    const r = Rede.ref('rooms/' + s.codigo + (s.dono ? '' : '/guest'));
    r.onDisconnect().cancel(); r.remove().catch(() => {});
    restaurarJogo();
    inicio(mensagem);
  }
  function mudarRegras(r) {
    if (!sala || !sala.dono) return;
    sala.regras = limparRegras(r);
    const base = 'rooms/' + sala.codigo;
    Rede.ref(base + '/rules').set(JSON.stringify(sala.regras));
    // mudou a regra: o convidado confirma de novo
    if (sala.guest && sala.guest.ready) Rede.ref(base + '/guest/ready').set(false).catch(() => {});
    pintarSala();
  }
  const meu = () => sala.dono ? sala.host : sala.guest;
  const meuCaminho = () => 'rooms/' + sala.codigo + (sala.dono ? '/host' : '/guest');
  const charDe = p => Math.max(0, Math.min(CH.length - 1, (p && p.char) | 0));

  function pintarSala() {
    if (!sala || !sala.host) return;
    const r = sala.regras, livre = r.escolha === 'livre';
    Telas.pintarAjustes(r, sala.dono);
    [sala.host, sala.guest].forEach((p, i) => {
      const v = $('vaga' + i);
      if (!p) { v.innerHTML = '<div class="q">?</div><b>Esperando jogador…</b><small>Passe o código para um amigo</small>'; v.classList.remove('ok'); return; }
      const sorteado = r.escolha === 'aleatoria' || (r.escolha === 'espelho' && i === 1);
      v.innerHTML = `<small>${i ? 'Convidado' : 'Dono'}${p === meu() ? ' (você)' : ''}</small><b>${esc(p.name)}</b>${sorteado && r.escolha === 'aleatoria' ? '<div class="q">?</div>' : '<canvas width="120" height="110"></canvas>'}
        <span>${r.escolha === 'aleatoria' ? 'Sorteado' : CH[charDe(r.escolha === 'espelho' ? sala.host : p)].nome}</span><em>${i === 0 ? '' : p.ready ? '✔ Pronto' : 'Escolhendo…'}</em>`;
      v.classList.toggle('ok', !!(i && p.ready));
      const cv2 = v.querySelector('canvas');
      if (cv2) Telas.retrato(cv2, charDe(r.escolha === 'espelho' ? sala.host : p), i ? -1 : 1, 1.3, 68);
    });
    const grade = $('grade');
    if (!grade.children.length) {
      grade.innerHTML = CH.map((c, i) => `<button type="button" data-c="${i}" style="--d:${c.dark}"><canvas width="90" height="90"></canvas><span>${c.nome}</span></button>`).join('');
      grade.querySelectorAll('canvas').forEach((n, i) => Telas.retrato(n, i, 1, 1.8, 82));
    }
    const podeEscolher = livre || (r.escolha === 'espelho' && sala.dono);
    [...grade.children].forEach((b, i) => {
      b.disabled = !podeEscolher || r.proibidos.includes(i);
      b.classList.toggle('sel', podeEscolher && !!meu() && charDe(meu()) === i);
    });
    const eu = meu();
    const proibido = livre && eu && r.proibidos.includes(charDe(eu));
    if (proibido) { Rede.ref(meuCaminho() + '/char').set(CH.findIndex((_, i) => !r.proibidos.includes(i))).catch(() => {}); }
    $('dica').textContent = sala.dono ? 'Você é o dono: ajuste as regras ao lado.' : 'Só o dono da sala muda as regras.';
    const b = $('bAcao');
    if (sala.dono) { b.textContent = 'Começar partida'; b.disabled = !(sala.guest && sala.guest.ready && sala.modo); }
    else { b.textContent = eu && eu.ready ? 'Cancelar pronto' : 'Estou pronto!'; b.disabled = !sala.modo; }
    $('status').textContent = !sala.guest ? 'Aguardando o segundo jogador' : !sala.modo ? 'Conectando…'
      : (sala.modo === 'p2p' ? '🟢 Conexão direta' : '🟡 Via servidor') + (sala.ping != null ? ' · ' + sala.ping + ' ms' : '');
  }

  /* ---------- início e fim da partida ---------- */
  const sortearLutador = r => { const l = CH.map((_, i) => i).filter(i => !r.proibidos.includes(i)); return l[Math.random() * l.length | 0]; };
  function iniciarComoDono() {
    if (!sala || !sala.dono || !sala.guest || !sala.guest.ready || !sala.modo) return;
    const r = sala.regras;
    let c = [charDe(sala.host), charDe(sala.guest)].map(i => r.proibidos.includes(i) ? sortearLutador(r) : i);
    if (r.escolha === 'aleatoria') c = [sortearLutador(r), sortearLutador(r)];
    if (r.escolha === 'espelho') c = [c[0], c[0]];
    const m = { n: Date.now(), c, e: r.arena < 0 ? Math.random() * STAGES.length | 0 : r.arena, r, nomes: [sala.host.name, sala.guest.name] };
    sala.match = JSON.stringify(m);
    Rede.ref('rooms/' + sala.codigo + '/match').set(sala.match);
    comecarPartida(m);
  }
  function comecarPartida(m) {
    const regras = limparRegras(m.r);
    REG = { ...REGRAS_PADRAO };
    for (const k in REG) REG[k] = regras[k];
    usarMapa(regras.mapa);
    EU = sala.dono ? 0 : 1;
    Object.assign(sala, {
      n: m.n, nomes: m.nomes.map(String), justo: regras.justo, remoto: zerado(), toques: {}, miraRemota: 0, ultimoCmd: performance.now(),
      atraso: [], eventos: [], seq: 0, ultimoSeq: 0, quadro: 0, ultimoEstado: performance.now(), semNovo: 0, ultimoEnvio: '', mira: 0
    });
    mode = 'on'; train = null; paused = false;
    cur = m.c.map(i => Math.max(0, Math.min(CH.length - 1, i | 0)));
    const arenaAntes = stageSel;
    stageSel = Math.max(0, Math.min(STAGES.length - 1, m.e | 0));
    Telas.mostrar(null); down.clear(); tapped.clear();
    document.activeElement && document.activeElement.blur();
    startMatch();
    sala.base = [0, 1].map(lutadorPadrao);
    stageSel = arenaAntes;
  }
  function restaurarJogo() {
    REG = { ...REGRAS_PADRAO }; usarMapa('normal'); EU = 0; mode = '1';
    F = []; hits = []; FX = []; IMP = []; FLOAT = []; down.clear(); tapped.clear();
  }
  function encerrarPartida() {
    if (!sala) return;
    sala.match = null;
    restaurarJogo(); telaOnline('onSala');
    if (sala.dono) {
      Rede.ref('rooms/' + sala.codigo + '/match').remove();
      if (sala.guest) Rede.ref('rooms/' + sala.codigo + '/guest/ready').set(false).catch(() => {});
    }
    pintarSala();
  }
  function telaFinal() {
    state = 'over';
    $('onVenceu').textContent = winner === EU ? 'VOCÊ VENCEU!' : (sala.nomes[winner] + ' VENCEU!');
    $('onPlacar').textContent = sala.nomes[0] + ' ' + wins[0] + ' x ' + wins[1] + ' ' + sala.nomes[1];
    $('bDeNovo').hidden = !sala.dono;
    if (!sala.dono) $('onPlacar').textContent += ' · esperando o dono voltar à sala';
    Telas.mostrar('onOver');
  }

  /* ---------- estado da partida ---------- */
  const enxuto = (k, v) => typeof v === 'number' ? Math.round(v * 10) / 10 : v;
  // só viaja o que difere do padrão; os dois lados conhecem o padrão
  const GOLPE = { vx: 0, vy: 0, g: 0, w: 10, h: 10, kind: 'm', col: '#fff', follow: 0, ang: 0 };
  const semFixos = f => { const { ci, bf, plano, pose, ...resto } = f; return resto; };
  const lutadorPadrao = i => JSON.stringify(semFixos(mk(cur[i], i, false)), enxuto);
  function diferenca(f, i) {
    const base = JSON.parse(sala.base[i]), d = {};
    for (const [k, v] of Object.entries(semFixos(f)))
      if (JSON.stringify(v, enxuto) !== JSON.stringify(base[k])) d[k] = v;
    return d;
  }
  function foto() {
    const lutadores = F.map(diferenca);
    const golpes = hits.map(h => {
      const { hit, owner, ...resto } = h;
      for (const k in GOLPE) if (resto[k] === GOLPE[k]) delete resto[k];
      resto.o = owner.id; return resto;
    });
    const efeitos = FX.map(e => e.k === 'ghost' ? { ...e, f: { ...e.f, ci: CH.indexOf(e.f.ci) } } : e);
    return JSON.parse(JSON.stringify({
      t: 's', n: sala.n, q: ++sala.seq, st: state, hs: hitstop, ev: sala.eventos.splice(0, 60),
      g: { rs, rt, round, wins, koWinner, winner, shake, frameN, roundTime, tempoFim },
      F: lutadores, H: golpes, X: efeitos, I: IMP, L: FLOAT
    }, enxuto));
  }
  function aplicar(s) {
    if (!sala || sala.dono || !sala.match || s.n !== sala.n || s.q <= sala.ultimoSeq || F.length < 2) return;
    sala.ultimoSeq = s.q; sala.ultimoEstado = performance.now(); sala.semNovo = 0; sala.hs = s.hs;
    for (const [tipo, ...a] of s.ev) { if (tipo === 'b') orig.burst(...a); else if (tipo === 's' && SFX[a[0]]) orig.sfx(...a); }
    ({ rs, rt, round, wins, koWinner, winner, shake, frameN, roundTime, tempoFim } = s.g);
    s.F.forEach((d, i) => Object.assign(F[i], JSON.parse(sala.base[i]), d));
    hits = s.H.map(h => Object.assign({ ...GOLPE }, h, { owner: F[h.o], hit: new Set() }));
    FX = s.X.map(e => e.k === 'ghost' ? { ...e, f: { ...e.f, ci: CH[e.f.ci] } } : e);
    IMP = s.I; FLOAT = s.L;
    if (s.st === 'over' && state === 'game') telaFinal();
  }

  /* ---------- mensagens ---------- */
  function ping() { if (sala && sala.link && sala.dono && sala.modo) sala.link.enviar({ t: 'ping', ts: performance.now() }); }
  // ping estável: valor do meio das últimas 5 medidas (um pico isolado não aparece nem muda o atraso)
  function medir(ms) {
    sala.amostras.push(ms); if (sala.amostras.length > 5) sala.amostras.shift();
    sala.ping = Math.round([...sala.amostras].sort((a, b) => a - b)[sala.amostras.length >> 1]);
  }
  function receber(m) {
    if (!sala) return;
    if (m.t === 's') aplicar(m);
    else if (m.t === 'ping') sala.link.enviar({ t: 'pong', ts: m.ts });
    else if (m.t === 'pong') { medir(performance.now() - m.ts); sala.link.enviar({ t: 'ms', v: sala.ping }); if (state === 'on') pintarSala(); }
    else if (m.t === 'ms') { sala.ping = m.v | 0; if (state === 'on') pintarSala(); }
    else if (m.t === 'i' && sala.dono && m.n === sala.n) {
      sala.ultimoCmd = performance.now();
      for (const k of ['H', 'L', 'R', 'D']) sala.remoto[k] = m.h[k] ? 1 : 0;
      for (const k of m.p) if (['J', 'A', 'C', 'S1', 'S2', 'F'].includes(k)) sala.toques[k] = 1;
      if (m.m) sala.miraRemota = m.m > 0 ? 1 : -1;
    }
  }

  /* ---------- ganchos no jogo ---------- */
  const online = () => mode === 'on' && sala && sala.match;
  // comandos do teclado/controle/toque deste aparelho (WASD ou setas)
  function locais() {
    const a = orig.keyIn(KEYS[0]), b = orig.keyIn(KEYS[1]);
    for (const k in a) a[k] = a[k] || b[k] ? 1 : 0;
    return a;
  }
  keyIn = m => {
    if (!online()) return orig.keyIn(m);
    if (m === KEYS[1]) { // lutador do convidado
      if (sala.toques.C && sala.miraRemota) { F[1].dir = sala.miraRemota; sala.miraRemota = 0; }
      const i = Object.assign(zerado(), sala.remoto, sala.toques);
      sala.toques = {};
      return i;
    }
    // o dono não tem atraso de rede: segura os comandos dele por um instante para ficar justo
    const n = sala.justo ? Math.min(6, Math.round((sala.ping || 0) / 2 / (1000 / 60))) : 0;
    sala.atraso.push(locais());
    while (sala.atraso.length > n + 1) { // o atraso diminuiu: junta sem perder toques
      const x = sala.atraso.shift(), prox = sala.atraso[0];
      for (const k of ['J', 'A', 'C', 'S1', 'S2', 'F']) prox[k] = prox[k] || x[k];
    }
    return sala.atraso.length > n ? sala.atraso.shift() : zerado();
  };
  let gravando = false;
  // via servidor, os rastros de 1 partícula não são enviados (só enfeite)
  burst = (...a) => { orig.burst(...a); if (gravando && (a[2] > 1 || sala.modo === 'p2p')) sala.eventos.push(['b', ...a]); };
  sfx = (n, a) => { orig.sfx(n, a); if (gravando) sala.eventos.push(['s', n, a]); };

  gameStep = () => {
    if (!online()) return orig.gameStep();
    if (sala.dono) {
      if (performance.now() - sala.ultimoCmd > 1000) sala.remoto = zerado(); // sem notícias: solta as teclas
      gravando = true;
      try { orig.gameStep(); } finally { gravando = false; }
      if (rs !== 'play') { sala.toques = {}; sala.atraso = []; }
      // direta: 30 estados por segundo; via servidor: 15 (gasta menos e o ping oscila menos)
      if (state === 'game' && ++sala.quadro >= (sala.modo === 'p2p' ? 2 : 4) && sala.link && sala.link.livre) {
        sala.quadro = 0; sala.link.enviarRapido(foto());
      }
    } else comoConvidado();
  };
  function comoConvidado() {
    const i = locais(), seg = { H: i.H, L: i.L, R: i.R, D: i.D }, toques = ['J', 'A', 'C', 'S1', 'S2', 'F'].filter(k => i[k]);
    const agora = JSON.stringify(seg);
    if (sala.link && (toques.length || agora !== sala.ultimoEnvio || ++sala.quadro % (sala.modo === 'p2p' ? 12 : 30) === 0)) {
      sala.link.enviar({ t: 'i', n: sala.n, h: seg, p: toques, m: toques.includes('C') ? sala.mira : 0 });
      sala.ultimoEnvio = agora; if (toques.includes('C')) sala.mira = 0;
    }
    // entre um estado e outro, continua o movimento para não travar a imagem
    if (sala.semNovo++ > 0 && sala.semNovo < 10 && !sala.hs) {
      for (const f of F) { f.x += f.vx; if (!f.onG) f.y += f.vy; }
      for (const h of hits) if (!h.follow && !h.delay) { h.x += h.vx; h.y += h.vy; }
    }
    hitstop = 0;
  }
  // o convidado manda para onde clicou
  cv.addEventListener('pointerdown', () => { if (online() && !sala.dono && F[1]) sala.mira = F[1].aim; });

  showOver = () => {
    if (!online()) return orig.showOver();
    telaFinal();
    if (sala.link) sala.link.enviar(foto());
  };
  label = i => mode === 'on' && sala && sala.nomes ? sala.nomes[i] : orig.label(i);
  // online não existe pausa: abre um menu por cima
  togglePause = () => {
    if (!online()) return orig.togglePause();
    const aberto = !$('onPausa').classList.contains('hide');
    $('bLobby').hidden = !sala.dono;
    Telas.mostrar(aberto ? null : 'onPausa'); down.clear();
  };
  toMenu = () => {
    if (online()) { if (state === 'game') togglePause(); return; }
    if (sala) return deixarSala();
    if (online_aberto) return fecharOnline();
    orig.toMenu();
  };

  // se o dono trocar de aba, o navegador pausa o desenho: um relógio separado mantém a partida viva
  function ligarTarefas() {
    desligarTarefas();
    const url = URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),50)'], { type: 'text/javascript' }));
    const relogio = new Worker(url); URL.revokeObjectURL(url);
    relogio.onmessage = () => { if (document.hidden && online() && sala.dono) for (let i = 0; i < 3; i++) step(); };
    const medidor = setInterval(ping, 2000);
    // convidado sem receber nada por muito tempo
    const vigia = setInterval(() => {
      if (online() && !sala.dono && state === 'game' && !document.hidden && performance.now() - sala.ultimoEstado > 15000)
        deixarSala('A conexão com o dono da sala caiu.');
    }, 2000);
    tarefas = [() => relogio.terminate(), () => clearInterval(medidor), () => clearInterval(vigia)];
  }
  function desligarTarefas() { tarefas.splice(0).forEach(f => f()); }

  /* ---------- ping no topo da tela durante a luta ---------- */
  const hudOriginal = drawHUD;
  drawHUD = () => {
    hudOriginal();
    if (!online()) return;
    const ms = sala.ping, cor = ms == null ? '#9aa3bf' : ms < 80 ? '#6ee05a' : ms < 160 ? '#ffd166' : '#ff5a66';
    const barras = ms == null ? 0 : ms < 80 ? 3 : ms < 160 ? 2 : 1;
    const texto = (ms == null ? '...' : ms + ' ms') + (sala.modo === 'p2p' ? ' · direta' : ' · servidor');
    g.save();
    g.font = '15px Lilita One,system-ui'; g.textAlign = 'left'; g.textBaseline = 'middle';
    const larg = g.measureText(texto).width + 40, x = W / 2 - larg / 2;
    g.fillStyle = 'rgba(8,12,30,.85)'; rr(x, 3, larg, 21, 10); g.fill();
    for (let k = 0; k < 3; k++) { g.fillStyle = k < barras ? cor : 'rgba(255,255,255,.2)'; g.fillRect(x + 10 + k * 6, 15 - k * 4, 4, 5 + k * 4); }
    g.fillStyle = cor; g.fillText(texto, x + 32, 14);
    g.restore();
  };

  /* ---------- botões ---------- */
  $('btnOnline').addEventListener('click', abrir);
  document.querySelectorAll('[data-voltar]').forEach(b => b.addEventListener('click', fecharOnline));
  $('bGoogle').onclick = () => ocupado($('bGoogle'), 'onLogin', async () => { await Rede.entrarGoogle(); await depoisDoLogin(); });
  $('fNome').onsubmit = e => {
    e.preventDefault();
    ocupado(e.submitter || $('fNome').querySelector('button'), 'onNome', async () => {
      const n = $('iNome').value.trim();
      if (!/^[\p{L}\p{N}_]{3,16}$/u.test(n)) throw new Error('Use de 3 a 16 letras, números ou _ (sem espaços).');
      await Rede.salvarNome(n); nome = n; inicio();
    });
  };
  $('bTrocar').onclick = pedirNome;
  $('bSair').onclick = () => Rede.sair().then(() => { nome = ''; telaOnline('onLogin'); });
  $('bCriar').onclick = () => ocupado($('bCriar'), 'onHome', async () => {
    const codigo = await Rede.criarSala(nome, PADRAO_SALA);
    if (state !== 'on') return Rede.ref('rooms/' + codigo).remove();
    abrirSala(codigo, true);
  });
  $('fEntrar').onsubmit = e => {
    e.preventDefault();
    ocupado($('fEntrar').querySelector('button'), 'onHome', async () => {
      const codigo = $('iCodigo').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (codigo.length !== 5) throw new Error('O código tem 5 caracteres.');
      const sid = await Rede.entrarSala(codigo, nome);
      $('iCodigo').value = '';
      abrirSala(codigo, false, sid);
    });
  };
  $('grade').onclick = e => {
    const b = e.target.closest('[data-c]'); if (!b || !sala) return;
    Rede.ref(meuCaminho() + '/char').set(+b.dataset.c);
  };
  $('bAcao').onclick = () => {
    if (!sala) return;
    if (sala.dono) iniciarComoDono();
    else Rede.ref(meuCaminho() + '/ready').set(!(sala.guest && sala.guest.ready));
  };
  $('bCopiar').onclick = () => navigator.clipboard && navigator.clipboard.writeText(sala.codigo).then(() => { $('bCopiar').textContent = 'Copiado!'; setTimeout(() => $('bCopiar').textContent = 'Copiar', 1500); });
  $('bDeixar').onclick = $('bSairFim').onclick = $('bAbandonar').onclick = () => deixarSala();
  $('bContinuar').onclick = () => togglePause();
  $('bDeNovo').onclick = $('bLobby').onclick = () => encerrarPartida();
})();
