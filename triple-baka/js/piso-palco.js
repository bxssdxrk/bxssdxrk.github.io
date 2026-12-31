// Pista de LED do palco: reflexo planar de verdade, placas que acendem no ritmo,
// sombra de contato e luz colorida sob cada personagem.
// Desenha por cima do deck com alpha pré-multiplicado, então as sombras reais
// do deck continuam aparecendo por baixo.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

const RAIO_X = 42.5, RAIO_Z = 28.9, CENTRO_Z = -4, ALTURA = .1;

const SHADER = {
  name: 'PisoPalco',
  uniforms: {
    color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null },
    cA: { value: null }, cB: { value: null }, cC: { value: null },
    uT: { value: 0 }, uBeat: { value: 0 }, uEnergia: { value: 0 }, uPico: { value: 0 },
    uReflexo: { value: 0 }, uEspelho: { value: 0 }, uPes: { value: null },
  },
  vertexShader: /* glsl */`
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vMundo;
    varying vec2 vDisco;
    void main(){
      vDisco = position.xy;
      vUv = textureMatrix * vec4(position, 1.);
      vec4 mundo = modelMatrix * vec4(position, 1.);
      vMundo = mundo.xyz;
      gl_Position = projectionMatrix * viewMatrix * mundo;
    }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform vec3 cA, cB, cC;
    uniform float uT, uBeat, uEnergia, uPico, uReflexo, uEspelho;
    uniform vec3 uPes[3];
    varying vec4 vUv;
    varying vec3 vMundo;
    varying vec2 vDisco;

    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    vec3 paleta(float i){ return i < 1. ? cA : (i < 2. ? cB : cC); }

    vec3 reflexo(){
      vec2 uv = vUv.xy / vUv.w;
      vec2 passo = vec2(.0022, .0034);
      vec3 c = texture2D(tDiffuse, uv).rgb * .28;
      c += (texture2D(tDiffuse, uv + vec2(passo.x, passo.y)).rgb
          + texture2D(tDiffuse, uv + vec2(-passo.x, passo.y)).rgb
          + texture2D(tDiffuse, uv + vec2(passo.x, -passo.y)).rgb
          + texture2D(tDiffuse, uv - passo).rgb) * .12;
      c += (texture2D(tDiffuse, uv + vec2(0., passo.y * 3.)).rgb
          + texture2D(tDiffuse, uv - vec2(0., passo.y * 3.)).rgb) * .12;
      return min(c, vec3(4.));
    }

    void main(){
      float r = length(vDisco);
      float borda = smoothstep(1., .975, r);

      // placas quadradas de LED com junta antisserrilhada
      vec2 grade = vMundo.xz / 3.4;
      vec2 cel = floor(grade);
      vec2 f = abs(fract(grade) - .5);
      vec2 aa = fwidth(grade) * 1.2;
      float junta = max(smoothstep(.47 - aa.x, .47 + aa.x, f.x), smoothstep(.47 - aa.y, .47 + aa.y, f.y));
      float placa = (1. - smoothstep(.34, .47, max(f.x, f.y)));

      // o desenho troca a cada 2 compassos: onda do centro, xadrez, varredura
      vec2 centro = (cel + .5) * 3.4;
      float dist = length(centro - vec2(0., ${CENTRO_Z}.));
      float modo = mod(floor(uBeat / 8.), 3.);
      float aceso;
      if (modo < .5) aceso = pow(.5 + .5 * sin(dist * .34 - uBeat * 3.14159), 6.);
      else if (modo < 1.5) aceso = step(.5, mod(cel.x + cel.y + floor(uBeat), 2.))
                                 * step(.55, hash(cel + floor(uBeat / 2.))) * exp(-fract(uBeat) * 2.2);
      else aceso = pow(.5 + .5 * sin((cel.x + cel.y) * .55 - uBeat * 1.5708), 8.);
      aceso *= smoothstep(.25, .9, uEnergia);

      vec3 tinta = paleta(mod(floor(dist / 9. - uBeat * .25), 3.));
      vec3 emissao = tinta * aceso * placa * (.20 + .28 * uPico);
      emissao += mix(cA, cB, r) * junta * (.014 + .05 * uEnergia) * smoothstep(1.05, .2, r);
      emissao += paleta(mod(floor(uBeat / 4.), 3.)) * smoothstep(.035, 0., abs(r - .955)) * (.35 + .5 * uEnergia);

      // contato + poça de luz de cada personagem (cor própria)
      float sombra = 0.;
      for (int i = 0; i < 3; i++) {
        vec3 pe = uPes[i];
        if (pe.z < .5) continue;
        float d = length(vMundo.xz - pe.xy);
        vec3 propria = i == 0 ? cA : (i == 1 ? cB : cC);
        sombra = max(sombra, smoothstep(3.4, .3, d) * .62);
        float anel = smoothstep(.22, 0., abs(d - 4.4 - .35 * exp(-fract(uBeat) * 4.)));
        emissao += propria * (anel * (.22 + .4 * uEnergia) + exp(-d * d * .055) * .07);
      }

      vec3 cor = emissao;
      float cobre = sombra;
      if (uEspelho > 0.) {
        vec3 vista = normalize(cameraPosition - vMundo);
        float fresnel = .26 + .66 * pow(1. - clamp(vista.y, 0., 1.), 3.);
        float forca = uReflexo * uEspelho * fresnel * (1. - .55 * junta);
        cor += reflexo() * forca;
        cobre = max(cobre, forca * .72);
      }
      gl_FragColor = vec4(cor * borda, cobre * borda);
    }`,
};

export function criarPisoPalco({ cameraPrincipal, cores }) {
  const piso = new Reflector(new THREE.CircleGeometry(1, 96),
    { shader: SHADER, textureWidth: 512, textureHeight: 512, multisample: 0, clipBias: .003 });
  piso.rotation.x = -Math.PI / 2;
  piso.scale.set(RAIO_X, RAIO_Z, 1);
  piso.position.set(0, ALTURA, CENTRO_Z);
  piso.renderOrder = 2;

  const mat = piso.material;
  Object.assign(mat, { transparent: true, depthWrite: false, blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const u = mat.uniforms;
  u.cA.value = new THREE.Color(cores[0]);
  u.cB.value = new THREE.Color(cores[1]);
  u.cC.value = new THREE.Color(cores[2]);
  u.uPes.value = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

  // O reflexo custa um passe de cena: roda só para a câmera principal (as
  // câmeras ao vivo do telão veem a pista sem espelho).
  const refletir = piso.onBeforeRender;
  let refletindo = false;
  piso.onBeforeRender = (renderer, cena, camera) => {
    const usar = refletindo && camera === cameraPrincipal;
    if (usar) refletir.call(piso, renderer, cena, camera);
    u.uEspelho.value = usar ? 1 : 0;
    mat.uniformsNeedUpdate = true;
  };

  return {
    mesh: piso,
    setCores(novas) { [u.cA, u.cB, u.cC].forEach((c, i) => c.value.set(novas[i])); },
    /** intensidade 0..1 do painel; `ligado` vem do perfil de qualidade. */
    setReflexo(intensidade, ligado) {
      u.uReflexo.value = intensidade;
      refletindo = ligado && intensidade > .02;
    },
    setTamanho(largura, altura) {
      piso.getRenderTarget().setSize(Math.max(1, Math.round(largura)), Math.max(1, Math.round(altura)));
    },
    /** pes: posições (Vector3) das três personagens. */
    setPes(indice, posicao) { u.uPes.value[indice].set(posicao.x, posicao.z, 1); },
    atualizar(t, beat, energia, pico) {
      u.uT.value = t; u.uBeat.value = beat; u.uEnergia.value = energia; u.uPico.value = pico;
    },
  };
}
