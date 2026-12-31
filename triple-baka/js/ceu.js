// Ambiente distante: domo com gradiente, brilho de horizonte, estrelas, aurora e
// uma cidade ao fundo. Tudo procedural (sem textura) e função pura do relógio
// do áudio: pausa congela, seek acompanha.
import * as THREE from 'three';

const VERT = /* glsl */`
  varying vec3 vP;
  void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;

const RUIDO = /* glsl */`
  float hash21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float hash31(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float ruido(vec2 p){
    vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x),
               mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
  }`;

const FRAG_DOMO = /* glsl */`
  varying vec3 vP;
  uniform vec3 topo, baixo, cA, cB, cC;
  uniform float uT, uNoite, uEnergia;
  ${RUIDO}
  float estrelas(vec3 d, float escala, float raridade){
    vec3 p = d * escala, cel = floor(p);
    float h = hash31(cel);
    if (h < raridade) return 0.;
    vec3 centro = vec3(.3) + .4 * vec3(hash31(cel + 1.), hash31(cel + 2.), hash31(cel + 3.));
    float pisca = .65 + .35 * sin(uT * (1.5 + 4. * hash31(cel + 4.)) + h * 80.);
    return smoothstep(.22, .0, length(fract(p) - centro)) * pisca;
  }
  void main(){
    vec3 d = normalize(vP);
    float h = clamp(d.y * .5 + .5, 0., 1.);
    vec3 cor = mix(baixo, topo, pow(h, 1.35));
    float horizonte = exp(-abs(d.y - .03) * 9.);
    cor += mix(cA, cB, .5 + .5 * d.x) * horizonte * (.05 + .09 * uEnergia) * uNoite;
    if (d.y > .02 && uNoite > .01) {
      float alto = smoothstep(.02, .35, d.y);
      cor += vec3(.85, .9, 1.) * (estrelas(d, 90., .93) + .7 * estrelas(d, 190., .95)) * alto * uNoite * 1.3;
      // aurora: cortinas onduladas nas três cores do trio
      float az = atan(d.x, -d.z);
      for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float onda = ruido(vec2(az * 2.2 + fi * 7.3 + uT * .035, fi * 3.1));
        float base = .24 + fi * .11 + (onda - .5) * .22;
        float dy = d.y - base;
        float veu = dy > 0. ? exp(-dy * 11.) : exp(dy * 55.);
        float fibras = .45 + .55 * ruido(vec2(az * 26. + fi * 11. - uT * .12, d.y * 4.));
        vec3 tinta = i == 0 ? cA : (i == 1 ? cB : cC);
        cor += tinta * veu * fibras * (.05 + .07 * uEnergia) * uNoite;
      }
    }
    gl_FragColor = vec4(cor, 1.);
  }`;

const FRAG_CIDADE = /* glsl */`
  varying vec3 vP;
  uniform vec3 baixo, cA, cB, cC;
  uniform float uT, uNoite, uEnergia;
  ${RUIDO}
  void main(){
    float volta = atan(vP.x, vP.z) / 6.28318 + .5;
    float col = volta * 150.;
    float id = floor(col);
    float altura = -6. + 30. * pow(hash21(vec2(id, 1.)), 1.6) + 6. * step(.93, hash21(vec2(id, 2.)));
    if (vP.y > altura || fract(col) > .9) discard;
    vec3 predio = baixo * mix(.22, .5, hash21(vec2(id, 3.))) * (.55 + .45 * smoothstep(-30., altura, vP.y));
    vec2 janela = vec2(fract(col) * 5., vP.y * .62);
    vec2 cel = floor(janela);
    float sorte = hash21(cel + vec2(id * 13., 0.));
    float acesa = step(.78, sorte) * step(.2, fract(janela.x)) * step(fract(janela.x), .75)
                * step(.3, fract(janela.y)) * step(fract(janela.y), .72) * step(-12., vP.y);
    acesa *= step(.08, fract(sorte * 9. + uT * .015));
    vec3 tinta = sorte > .93 ? cB : sorte > .86 ? cA : cC;
    vec3 cor = predio + tinta * acesa * (.25 + .3 * uEnergia) * (.25 + .75 * uNoite);
    // topo iluminado: silhueta legível contra o céu escuro
    cor += cA * smoothstep(.35, 0., altura - vP.y) * .14 * uNoite;
    gl_FragColor = vec4(cor, 1.);
  }`;

export function criarCeu({ tema }) {
  const u = {
    topo: { value: new THREE.Color(tema.topo) }, baixo: { value: new THREE.Color(tema.baixo) },
    cA: { value: new THREE.Color(tema.parede[0]) }, cB: { value: new THREE.Color(tema.parede[1]) },
    cC: { value: new THREE.Color(tema.parede[2]) },
    uT: { value: 0 }, uNoite: { value: tema.noite }, uEnergia: { value: 0 },
  };
  const grupo = new THREE.Group(); grupo.name = 'ceu';

  const domo = new THREE.Mesh(new THREE.SphereGeometry(280, 32, 16),
    new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: u, vertexShader: VERT, fragmentShader: FRAG_DOMO }));
  domo.renderOrder = -2;

  const cidade = new THREE.Mesh(new THREE.CylinderGeometry(235, 235, 80, 160, 1, true),
    new THREE.ShaderMaterial({ side: THREE.BackSide, fog: false,
      uniforms: u, vertexShader: VERT, fragmentShader: FRAG_CIDADE }));
  grupo.add(domo, cidade);

  return {
    grupo,
    setTema(t) {
      u.topo.value.set(t.topo); u.baixo.value.set(t.baixo); u.uNoite.value = t.noite;
      u.cA.value.set(t.parede[0]); u.cB.value.set(t.parede[1]); u.cC.value.set(t.parede[2]);
    },
    atualizar(t, energia) { u.uT.value = t; u.uEnergia.value = energia; },
  };
}
