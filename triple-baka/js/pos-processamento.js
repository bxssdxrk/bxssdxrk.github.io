// Pós-processamento HDR do show em um único caminho:
//   cena (HDR linear + MSAA) -> bloom dual-filter -> composição (bloom, grade,
//   tone mapping, sRGB e dithering) direto na tela.
// Um passe de composição só, em vez de um passe por efeito: menos leitura de
// textura em tela cheia, o que pesa em GPU de celular.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const NIVEIS_BLOOM = 5;

const VERT = /* glsl */`
  varying vec2 vUv;
  void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

// Redução 5-tap (dual Kawase). No primeiro nível aplica o limiar com joelho
// suave: só o que é emissivo de verdade (lentes, neon, lasers) brilha.
const FRAG_REDUZ = /* glsl */`
  varying vec2 vUv;
  uniform sampler2D tEntrada;
  uniform vec2 uTexel;
  uniform float uLimiar, uJoelho, uPrimeiro;
  vec3 amostra(vec2 uv){ return min(texture2D(tEntrada, uv).rgb, vec3(8.)); }
  void main(){
    vec3 c = amostra(vUv) * 4.
           + amostra(vUv - uTexel) + amostra(vUv + uTexel)
           + amostra(vUv + vec2(uTexel.x, -uTexel.y))
           + amostra(vUv + vec2(-uTexel.x, uTexel.y));
    c /= 8.;
    if (uPrimeiro > .5) {
      float brilho = max(c.r, max(c.g, c.b));
      float suave = clamp(brilho - uLimiar + uJoelho, 0., 2. * uJoelho);
      suave = suave * suave / (4. * uJoelho + 1e-4);
      c *= max(suave, brilho - uLimiar) / max(brilho, 1e-4);
    }
    gl_FragColor = vec4(max(c, vec3(0.)), 1.);
  }`;

// Ampliação tent 8-tap, somada no nível maior (blending aditivo).
const FRAG_AMPLIA = /* glsl */`
  varying vec2 vUv;
  uniform sampler2D tEntrada;
  uniform vec2 uTexel;
  void main(){
    vec2 t = uTexel;
    vec3 c = texture2D(tEntrada, vUv + vec2(-2. * t.x, 0.)).rgb
           + texture2D(tEntrada, vUv + vec2( 2. * t.x, 0.)).rgb
           + texture2D(tEntrada, vUv + vec2(0., -2. * t.y)).rgb
           + texture2D(tEntrada, vUv + vec2(0.,  2. * t.y)).rgb
           + 2. * (texture2D(tEntrada, vUv + t).rgb
                 + texture2D(tEntrada, vUv - t).rgb
                 + texture2D(tEntrada, vUv + vec2(t.x, -t.y)).rgb
                 + texture2D(tEntrada, vUv + vec2(-t.x, t.y)).rgb);
    gl_FragColor = vec4(c / 12., 1.);
  }`;

const FRAG_COMPOR = /* glsl */`
  varying vec2 vUv;
  uniform sampler2D tCena, tBloom;
  uniform float uBloom, uGrade, uSat, uCon, uMatiz, uVin, uBlur;
  uniform vec2 uRes;
  vec3 matiz(vec3 c, float a){
    float s = sin(a), co = cos(a);
    return c * mat3(.299 + .701*co + .168*s, .587 - .587*co + .330*s, .114 - .114*co - .5*s,
                    .299 - .299*co - .328*s, .587 + .413*co + .035*s, .114 - .114*co + .292*s,
                    .299 - .3*co + 1.25*s,   .587 - .588*co - 1.05*s, .114 + .886*co - .203*s);
  }
  vec3 cena(){
    if (uBlur < .001) return texture2D(tCena, vUv).rgb;
    vec2 px = uBlur * 7. / uRes;
    return texture2D(tCena, vUv).rgb * .4
      + (texture2D(tCena, vUv + vec2(px.x, 0.)).rgb + texture2D(tCena, vUv - vec2(px.x, 0.)).rgb
       + texture2D(tCena, vUv + vec2(0., px.y)).rgb + texture2D(tCena, vUv - vec2(0., px.y)).rgb) * .15;
  }
  void main(){
    vec3 c = uGrade > .5 ? cena() : texture2D(tCena, vUv).rgb;
    if (uBloom > 0.) c += texture2D(tBloom, vUv).rgb * uBloom;
    if (uGrade > .5) {
      c = matiz(c, uMatiz);
      c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, uSat);
      c = (c - .5) * uCon + .5;
      c *= 1. - uVin * smoothstep(.42, .92, distance(vUv, vec2(.5)));
    }
    gl_FragColor = vec4(max(c, vec3(0.)), 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    // dithering: céu e névoa escuros criam faixas em 8 bits
    gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
  }`;

const novoAlvo = opcoes => new THREE.WebGLRenderTarget(1, 1,
  { type: THREE.HalfFloatType, ...opcoes });

export function criarPosProcessamento({ renderer }) {
  const alvoCena = novoAlvo({ samples: 0 });
  const mips = Array.from({ length: NIVEIS_BLOOM }, () => novoAlvo({ depthBuffer: false }));

  const material = (fragmentShader, uniforms, extra) => new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra });
  const reduz = material(FRAG_REDUZ, { tEntrada: { value: null }, uTexel: { value: new THREE.Vector2() },
    uLimiar: { value: .92 }, uJoelho: { value: .3 }, uPrimeiro: { value: 0 } });
  const amplia = material(FRAG_AMPLIA, { tEntrada: { value: null }, uTexel: { value: new THREE.Vector2() } },
    { blending: THREE.AdditiveBlending, transparent: true });
  const compor = material(FRAG_COMPOR, { tCena: { value: alvoCena.texture }, tBloom: { value: mips[0].texture },
    uBloom: { value: 0 }, uGrade: { value: 1 }, uSat: { value: 1 }, uCon: { value: 1 },
    uMatiz: { value: 0 }, uVin: { value: 0 }, uBlur: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) } });
  const quad = new FullScreenQuad(reduz);

  let bloomAtivo = true, forcaBloom = 1, reforco = 0;

  function passar(mat, destino) {
    quad.material = mat;
    renderer.setRenderTarget(destino);
    quad.render(renderer);
  }

  function renderizarBloom() {
    let entrada = alvoCena;
    mips.forEach((mip, i) => {
      reduz.uniforms.tEntrada.value = entrada.texture;
      reduz.uniforms.uTexel.value.set(1 / entrada.width, 1 / entrada.height);
      reduz.uniforms.uPrimeiro.value = i === 0 ? 1 : 0;
      passar(reduz, mip);
      entrada = mip;
    });
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    for (let i = mips.length - 1; i > 0; i--) {
      amplia.uniforms.tEntrada.value = mips[i].texture;
      amplia.uniforms.uTexel.value.set(.5 / mips[i].width, .5 / mips[i].height);
      passar(amplia, mips[i - 1]);
    }
    renderer.autoClear = autoClear;
  }

  return {
    /** false = sem bloom nem grade (degrau mínimo da qualidade adaptativa). */
    enabled: true,
    configurar({ amostras, bloom }) {
      if (alvoCena.samples !== amostras) { alvoCena.samples = amostras; alvoCena.dispose(); }
      bloomAtivo = bloom;
    },
    setGrade({ saturacao, contraste, matiz, vinheta, desfoque, bloom }) {
      const u = compor.uniforms;
      u.uSat.value = saturacao; u.uCon.value = contraste;
      u.uMatiz.value = THREE.MathUtils.degToRad(matiz);
      u.uVin.value = vinheta; u.uBlur.value = desfoque;
      forcaBloom = bloom;
    },
    /** Impacto momentâneo (0..1) vindo dos picos da música. */
    setReforco(v) { reforco = v; },
    setSize(largura, altura, dpr) {
      const w = Math.max(1, Math.round(largura * dpr)), h = Math.max(1, Math.round(altura * dpr));
      alvoCena.setSize(w, h);
      mips.forEach((mip, i) => mip.setSize(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1))));
      compor.uniforms.uRes.value.set(w, h);
    },
    render(cena, camera) {
      renderer.setRenderTarget(alvoCena);
      renderer.render(cena, camera);
      const comBloom = this.enabled && bloomAtivo && forcaBloom > 0;
      if (comBloom) renderizarBloom();
      // os níveis se acumulam na ampliação: divide para a força não depender deles
      compor.uniforms.uBloom.value = comBloom ? forcaBloom * (1 + .5 * reforco) * 1.8 / NIVEIS_BLOOM : 0;
      compor.uniforms.uGrade.value = this.enabled ? 1 : 0;
      passar(compor, null);
    },
  };
}
