/* G1-4 — Qualidade adaptativa (Triple Baka)
   Mede o FPS durante a reprodução e desce/sobe degraus de qualidade
   (DPR, sombra, partículas, cones, pós-processamento) p/ manter fluidez
   no celular, sem passar do teto da qualidade manual (S.qualidade).
   Integração: ver g1-4-adaptativa.md. Sem import de THREE (duck typing). */

// índice 0 = mínimo … 3 = completo (= qualidade manual, sem corte)
// sombra = fração do mapa manual (não tamanho fixo: se o G1-2 halvar os
// mapas p/ 512/1024/2048, este módulo acompanha sozinho, sem reinflar)
const NIVEIS = [
  { nome: 'Mínimo',    dpr: .85,      sombra: 0,  particulas: 0,   cones: false, fx: false },
  { nome: 'Econômico', dpr: 1,        sombra: .5, particulas: .25, cones: false, fx: true },
  { nome: 'Leve',      dpr: 1.25,     sombra: 1,  particulas: .5,  cones: true,  fx: true },
  { nome: 'Completo',  dpr: Infinity, sombra: 1,  particulas: 1,   cones: true,  fx: true },
];
const TETO_DPR = { baixa: 1, media: 1.5, alta: 2 };        // = resize() atual
const MULT_SOMBRA = { baixa: 1, media: 2, alta: 4 };       // proporção entre qualidades
const CHAVE = 'tb-qualidade-adaptativa';

export function criarQualidadeAdaptativa({ renderer, sol, particulas, cones, fxPass, S, resize, toast, ligadaInicial }) {
  let ligada = ligadaInicial ?? padraoLigada();
  let nivel = 3, fps = 0, ultimoT = null, tempoJanela = 0, framesJanela = 0;
  let boas = 0, ruins = 0, subirApos = 0, ignorarJanelas = 1, tocandoAntes = false;
  let ultimoDpr = null, qualidadeVista = S.qualidade, avisou = false;
  let fpsAntesDeDescer = 0, aguardandoMelhora = false, trava30 = false;
  const totalParticulas = particulas.geometry.attributes.position.count;
  // mapa manual deduzido do que o app já configurou em sol (criar o módulo
  // depois do setup da luz); vale p/ tabela atual e p/ a do G1-2
  const baseSombra = sol.shadow.mapSize.x / MULT_SOMBRA[S.qualidade];

  function padraoLigada() {
    const q = new URLSearchParams(globalThis.location?.search || '').get('adaptativa');
    if (q !== null) return q !== '0';                       // ?adaptativa=0|1 p/ QA
    try {
      const salvo = localStorage.getItem(CHAVE);
      if (salvo !== null) return salvo === '1';
    } catch { /* sem storage: cai no padrão */ }
    return false; // bx rodada 3: automática começa desligada (só liga se salva ligada ou ?adaptativa=1)
  }

  function aplicar() {
    const n = NIVEIS[nivel];
    S.dprAdaptativo = ligada ? Math.min(TETO_DPR[S.qualidade], n.dpr) : null;
    if (S.dprAdaptativo !== ultimoDpr) { ultimoDpr = S.dprAdaptativo; resize(); }
    const mapaManual = baseSombra * MULT_SOMBRA[S.qualidade];
    const mapa = n.sombra ? Math.max(512, mapaManual * n.sombra) : mapaManual;
    if (sol.shadow.mapSize.x !== mapa) {                    // realloc: só ao trocar de degrau
      sol.shadow.mapSize.set(mapa, mapa);
      sol.shadow.map?.dispose(); sol.shadow.map = null;
      renderer.shadowMap.needsUpdate = true;
    }
    particulas.geometry.setDrawRange(0, Math.floor(totalParticulas * (ligada ? n.particulas : 1)));
    fxPass.enabled = !ligada || n.fx;
    qualidadeVista = S.qualidade;
    imporVisibilidade();
    atualizarRotulo();
  }
  // vontade do usuário (S.*) manda; o degrau só pode cortar, nunca religar
  function imporVisibilidade() {
    if (!ligada) return;
    const n = NIVEIS[nivel];
    sol.castShadow = S.sombras && n.sombra > 0;
    cones.visible = S.cones && n.cones;
    particulas.visible = S.particulas && n.particulas > 0;
  }

  function descer(agora) {
    if (nivel === 0) return;
    fpsAntesDeDescer = fps; aguardandoMelhora = true;
    nivel--; boas = ruins = 0;
    subirApos = agora + 20000;                              // sem sobe-desce: 20s sem subir
    aplicar();
    if (!avisou && nivel <= 1) {                            // avisa 1x, sem spam de toast
      avisou = true;
      toast?.('Qualidade ajustada automaticamente p/ manter a fluidez (dá p/ desligar em Luz).');
    }
  }
  function avaliar(agora) {
    if (ignorarJanelas > 0) { ignorarJanelas--; return; }   // compilação de shader etc.
    if (aguardandoMelhora) {                                // tela travada em 30Hz (economia
      aguardandoMelhora = false;                            // de bateria)? descer não ajuda:
      trava30 = fps >= 27 && fps <= 34 && fps <= fpsAntesDeDescer + 2;
    }
    if (fps < 28 && nivel > 0) descer(agora);               // travando feio: desce já
    else if (fps < 45) {                                    // abaixo do alvo: 2 janelas ruins
      boas = 0;
      if (!(trava30 && fps >= 27) && ++ruins >= 2) descer(agora);
    } else if (fps >= 57) {                                 // folga: 6 janelas boas p/ subir 1
      ruins = 0;
      if (++boas >= 6 && nivel < 3 && agora >= subirApos) { nivel++; boas = 0; aplicar(); }
    } else boas = ruins = 0;                                // 45–56: zona morta, mantém
    atualizarRotulo();
  }

  // chamar 1x por frame no loop(), com performance.now()
  function frame(agora) {
    if (!ligada) return;
    imporVisibilidade();                                    // 3 atribuições: dispensa patch nos toggles
    if (S.qualidade !== qualidadeVista) aplicar();          // usuário trocou o teto manual
    const tocando = S.pronto !== false && S.tocando !== false && !globalThis.document?.hidden;
    if (tocando && !tocandoAntes) ignorarJanelas = Math.max(ignorarJanelas, 1);
    tocandoAntes = tocando;
    if (!tocando) { ultimoT = null; tempoJanela = framesJanela = 0; return; } // pausado não mede
    if (ultimoT === null) { ultimoT = agora; return; }
    const dt = agora - ultimoT; ultimoT = agora;
    if (dt <= 0 || dt > 250) return;                        // hitch/seek/troca de aba não conta
    tempoJanela += dt; framesJanela++;
    if (tempoJanela >= 1000) {
      fps = Math.round(framesJanela * 1000 / tempoJanela);
      tempoJanela = framesJanela = 0;
      avaliar(agora);
    }
  }

  function setLigada(v, persistir = true) {
    ligada = !!v;
    if (persistir) try { localStorage.setItem(CHAVE, ligada ? '1' : '0'); } catch { /* ok */ }
    nivel = 3; boas = ruins = 0; ignorarJanelas = 1; trava30 = false; ultimoT = null;
    aplicar();                                              // desligar restaura o manual inteiro
  }

  /* painel (aba Luz): mesmo markup .row/.switch do app */
  function htmlPainel() {
    return `<div class="row"><label for="adaptativa">Qualidade automática</label>
      <span class="switch"><input id="adaptativa" type="checkbox" ${ligada ? 'checked' : ''}><i></i></span></div>
    <p class="hint" id="adaptativa-nivel">${rotulo()}</p>`;
  }
  function rotulo() {
    return ligada
      ? `Automática: nível ${NIVEIS[nivel].nome}${fps ? ` · ${fps} fps` : ''}. Ajusta resolução, sombras, partículas e efeitos p/ manter a fluidez, sem passar da qualidade manual acima.`
      : 'Automática desligada: vale só a qualidade manual acima.';
  }
  function atualizarRotulo() {
    const el = globalThis.document?.getElementById('adaptativa-nivel');
    if (el) el.textContent = rotulo();
  }
  function ligarPainel() {
    document.getElementById('adaptativa').onchange = e => setLigada(e.target.checked);
  }

  if (ligada) aplicar();
  return { frame, setLigada, htmlPainel, ligarPainel,
    estado: () => ({ ligada, nivel, nome: NIVEIS[nivel].nome, fps }) };
}
