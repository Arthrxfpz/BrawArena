/* ===================== REDE: Firebase e conexão entre os jogadores =====================
   - Login Google (Authentication)
   - Nomes de usuário e salas (Realtime Database)
   - Partida: conexão direta entre os dois jogadores (WebRTC). Se a rede não deixar,
     as mensagens passam pelo próprio Realtime Database. */
const Rede = (() => {
  const VERSAO = '13.5.1';
  let db = null, auth = null, carregando = null, desligando = 0;

  const configurado = () => {
    const c = window.FIREBASE_CONFIG;
    return !!c && !JSON.stringify(c).includes('COLE_AQUI') && !JSON.stringify(c).includes('SEU-PROJETO');
  };
  const script = src => new Promise((ok, erro) => {
    const s = document.createElement('script');
    s.src = src; s.onload = ok;
    s.onerror = () => { s.remove(); erro(new Error('Não consegui carregar o Firebase. Verifique a internet.')); };
    document.head.appendChild(s);
  });
  // o Firebase só é baixado quando alguém clica em "Jogar Online": o modo offline não depende dele
  function iniciar() {
    if (carregando) return carregando;
    carregando = (async () => {
      if (!window.firebase) {
        const base = 'https://www.gstatic.com/firebasejs/' + VERSAO + '/';
        await script(base + 'firebase-app-compat.js');
        await script(base + 'firebase-auth-compat.js');
        await script(base + 'firebase-database-compat.js');
      }
      if (!firebase.apps.length) firebase.initializeApp(window.FIREBASE_CONFIG);
      auth = firebase.auth(); db = firebase.database();
      await new Promise(ok => { const parar = auth.onAuthStateChanged(() => { ok(); setTimeout(() => parar(), 0); }); });
    })();
    carregando.catch(() => carregando = null);
    return carregando;
  }

  // a conexão com o banco só existe enquanto o jogador está no modo online
  function conectar() { clearTimeout(desligando); if (db) db.goOnline(); }
  function desconectar() { // espera um instante para as últimas gravações saírem
    clearTimeout(desligando);
    desligando = setTimeout(() => { if (db) db.goOffline(); }, 1500);
  }

  const usuario = () => auth && auth.currentUser;
  function entrarGoogle() {
    return auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
  }
  const sair = () => auth.signOut();

  /* ---------- nome de usuário (único) ---------- */
  const lerNome = async () => (await db.ref('users/' + usuario().uid + '/name').once('value')).val();
  async function salvarNome(nome) {
    const uid = usuario().uid, antigo = await lerNome(), chave = nome.toLowerCase();
    const r = await db.ref('usernames/' + chave).transaction(v => (v === null || v === uid) ? uid : undefined);
    if (!r.committed) throw new Error('Esse nome já está em uso. Escolha outro.');
    await db.ref('users/' + uid).update({ name: nome });
    if (antigo && antigo.toLowerCase() !== chave) await db.ref('usernames/' + antigo.toLowerCase()).remove();
  }

  /* ---------- salas ---------- */
  const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sem O/0 e I/1, para não confundir
  const sortear = n => Array.from({ length: n }, () => LETRAS[Math.random() * LETRAS.length | 0]).join('');

  async function criarSala(nome, regras) {
    for (let tentativa = 0; tentativa < 6; tentativa++) {
      const codigo = sortear(5), ref = db.ref('rooms/' + codigo);
      const dados = { host: { uid: usuario().uid, name: nome, char: 0, ready: false }, rules: JSON.stringify(regras), created: firebase.database.ServerValue.TIMESTAMP };
      let r;
      try { r = await ref.transaction(v => v === null ? dados : undefined, undefined, false); }
      catch (e) { if (tentativa < 5) continue; throw e; } // código ocupado por outra sala
      if (r.committed) { await ref.onDisconnect().remove(); return codigo; }
    }
    throw new Error('Não consegui criar a sala. Tente de novo.');
  }

  async function entrarSala(codigo, nome) {
    const indisponivel = new Error('Sala não encontrada ou já cheia.');
    const uid = usuario().uid;
    let dono;
    try { dono = (await db.ref('rooms/' + codigo + '/host').once('value')).val(); }
    catch (e) { throw indisponivel; }
    if (!dono) throw indisponivel;
    if (dono.uid === uid) throw new Error('Essa sala é sua. Use outra conta Google para o segundo jogador.');
    const sid = sortear(8), ref = db.ref('rooms/' + codigo + '/guest');
    let r;
    try {
      r = await ref.transaction(v => (v && v.uid !== uid) ? undefined : { uid, name: nome, char: 1, ready: false, sid }, undefined, false);
    } catch (e) { throw indisponivel; }
    if (!r.committed) throw indisponivel;
    await ref.onDisconnect().remove();
    return sid;
  }

  const ref = caminho => db.ref(caminho);

  /* ---------- ligação da partida ---------- */
  // aoReceber(mensagem) | aoStatus('p2p' | 'relay')
  function ligar(codigo, sid, souDono, aoReceber, aoStatus) {
    const sig = db.ref('rooms/' + codigo + '/sig/' + sid), relay = db.ref('rooms/' + codigo + '/relay/' + sid);
    const saida = relay.child(souDono ? 'h' : 'g'), entrada = relay.child(souDono ? 'g' : 'h');
    const escutas = [];
    const ouvir = (r, evento, fn) => { r.on(evento, fn, () => {}); escutas.push(() => r.off(evento, fn)); };
    let pc = null, ctl = null, rapido = null, modo = null, fechado = false, relogio = 0;
    const fila = []; let remotos = [], pendentes = 0;

    const definirModo = m => {
      if (modo === m || fechado) return;
      modo = m; aoStatus(m);
      while (fila.length) enviar(fila.shift());
    };
    const receber = texto => { if (!fechado) { try { aoReceber(JSON.parse(texto)); } catch (e) { console.warn(e); } } };
    function enviar(obj) {
      if (fechado) return;
      if (!modo) { fila.push(obj); return; }
      const t = JSON.stringify(obj);
      if (modo === 'p2p' && ctl && ctl.readyState === 'open') ctl.send(t);
      else saida.child('msg').push(t).catch(() => {});
    }
    // estado da partida: pode perder pacote, o próximo substitui
    function enviarRapido(obj) {
      if (fechado || !modo) return;
      const t = JSON.stringify(obj);
      if (modo === 'p2p' && rapido && rapido.readyState === 'open') { if (rapido.bufferedAmount < 65536) rapido.send(t); }
      else { pendentes++; const fim = () => pendentes--; saida.child('snap').set(t).then(fim, fim); }
    }
    // canal reserva: sempre ouvindo
    ouvir(entrada.child('msg'), 'child_added', s => { receber(s.val()); s.ref.remove().catch(() => {}); });
    ouvir(entrada.child('snap'), 'value', s => { if (s.val()) receber(s.val()); });

    const usarReserva = () => { if (souDono) { sig.child('mode').set('relay').catch(() => {}); definirModo('relay'); } };
    const aberto = () => {
      if (souDono && modo !== 'p2p' && ctl && ctl.readyState === 'open' && rapido && rapido.readyState === 'open') {
        clearTimeout(relogio); sig.child('mode').set('p2p'); definirModo('p2p');
      }
    };
    const prepararCanal = c => {
      if (c.label === 'ctl') ctl = c; else rapido = c;
      c.onmessage = e => receber(e.data);
      c.onopen = aberto;
      c.onclose = () => { if (modo === 'p2p') usarReserva(); };
    };
    const ice = c => {
      if (!pc) return;
      if (pc.remoteDescription) pc.addIceCandidate(c).catch(() => {}); else remotos.push(c);
    };
    const descreverRemoto = async d => {
      await pc.setRemoteDescription(d);
      remotos.splice(0).forEach(ice);
    };

    (async () => {
      try {
        if (!window.RTCPeerConnection || window.SEM_P2P) throw new Error('sem WebRTC');
        pc = new RTCPeerConnection({ iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] });
        pc.onicecandidate = e => { if (e.candidate) sig.child(souDono ? 'iceH' : 'iceG').push(JSON.stringify(e.candidate)).catch(() => {}); };
        pc.onconnectionstatechange = () => { if (pc && pc.connectionState === 'failed') usarReserva(); };
        ouvir(sig.child(souDono ? 'iceG' : 'iceH'), 'child_added', s => ice(JSON.parse(s.val())));
        if (souDono) {
          prepararCanal(pc.createDataChannel('ctl'));
          prepararCanal(pc.createDataChannel('rapido', { ordered: false, maxRetransmits: 0 }));
          ouvir(sig.child('answer'), 'value', s => { if (s.val() && !pc.currentRemoteDescription) descreverRemoto(JSON.parse(s.val())).catch(usarReserva); });
          await pc.setLocalDescription(await pc.createOffer());
          await sig.child('offer').set(JSON.stringify(pc.localDescription));
        } else {
          pc.ondatachannel = e => prepararCanal(e.channel);
          let feito = false;
          ouvir(sig.child('offer'), 'value', async s => {
            if (!s.val() || feito) return; feito = true;
            try {
              await descreverRemoto(JSON.parse(s.val()));
              await pc.setLocalDescription(await pc.createAnswer());
              await sig.child('answer').set(JSON.stringify(pc.localDescription));
            } catch (e) { console.warn(e); }
          });
        }
      } catch (e) { usarReserva(); }
    })();
    // o dono decide o modo; o convidado segue
    if (souDono) relogio = setTimeout(() => { if (!modo) usarReserva(); }, 7000);
    else ouvir(sig.child('mode'), 'value', s => { if (s.val()) definirModo(s.val()); });

    return {
      enviar, enviarRapido,
      get modo() { return modo; },
      // rede lenta: não empilha estados (é o que faz o ping disparar)
      get livre() {
        if (modo === 'p2p' && rapido) return rapido.bufferedAmount < 16384;
        return pendentes < 4;
      },
      fechar() {
        fechado = true; clearTimeout(relogio);
        escutas.splice(0).forEach(f => f());
        if (pc) { pc.close(); pc = null; }
      }
    };
  }

  return { configurado, iniciar, conectar, desconectar, usuario, entrarGoogle, sair, lerNome, salvarNome, criarSala, entrarSala, ligar, ref };
})();
