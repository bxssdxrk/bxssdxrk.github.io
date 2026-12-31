// Acabamento das personagens MMD: luz de recorte (rim) na cor de cada uma e
// contorno estilo anime (casca invertida usando os parâmetros de borda do PMX).
// O contorno compartilha esqueleto e morphs com o modelo: dança e expressão
// sincronizam sem custo de CPU.
import * as THREE from 'three';

const DECLARACAO_RIM = /* glsl */`
  uniform vec3 uRimCor;
  uniform float uRimForca;
  #include <common>`;
// recorte mais forte em cima e nos lados, como contraluz vindo do fundo do palco
const APLICACAO_RIM = /* glsl */`
  float rim = pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 3.);
  rim *= smoothstep(-.55, .65, normal.y + abs(normal.x) * .6);
  outgoingLight += uRimCor * rim * uRimForca;
  #include <opaque_fragment>`;

const VERT_CONTORNO = /* glsl */`
  #include <common>
  #include <uv_pars_vertex>
  #include <morphtarget_pars_vertex>
  #include <skinning_pars_vertex>
  uniform float uEspessura;
  uniform vec2 uResolucao;
  void main(){
    #include <uv_vertex>
    #include <beginnormal_vertex>
    #include <morphinstance_vertex>
    #include <morphnormal_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <begin_vertex>
    #include <morphtarget_vertex>
    #include <skinning_vertex>
    #include <project_vertex>
    vec4 ponta = projectionMatrix * modelViewMatrix * vec4(transformed + objectNormal * .1, 1.);
    vec2 direcao = (ponta.xy / ponta.w - gl_Position.xy / gl_Position.w) * uResolucao;
    float comprimento = length(direcao);
    if (comprimento > 1e-5) {
      float distancia = clamp(55. / gl_Position.w, .55, 1.7);
      gl_Position.xy += direcao / comprimento * uEspessura * distancia * 2. / uResolucao * gl_Position.w;
      gl_Position.z += .00004 * gl_Position.w;
    }
  }`;
const FRAG_CONTORNO = /* glsl */`
  #include <common>
  #include <uv_pars_fragment>
  #include <map_pars_fragment>
  uniform vec3 uCor;
  void main(){
    #ifdef USE_MAP
      if (texture2D(map, vMapUv).a < .6) discard;
    #endif
    gl_FragColor = vec4(uCor, 1.);
  }`;

const BRANCO = new THREE.Color(0xffffff);

export function criarVisualPersonagens() {
  const personagens = [];
  const resolucao = { value: new THREE.Vector2(1, 1) };
  const escala = { value: 1 }; // pixels por unidade CSS (= pixelRatio)
  let contornoLigado = true;

  function aplicarRim(material, rim) {
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, rim);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', DECLARACAO_RIM)
        .replace('#include <opaque_fragment>', APLICACAO_RIM);
    };
    material.customProgramCacheKey = () => 'mmd-rim';
    material.needsUpdate = true;
  }

  function materialContorno(original) {
    const borda = original.userData.outlineParameters;
    const visivel = !!borda?.visible && !original.transparent;
    const [r, g, b] = borda?.color ?? [0, 0, 0];
    const uniforms = {
      uCor: { value: new THREE.Color(r, g, b).multiplyScalar(.35).addScalar(.006) },
      // edgeSize do PMX (≈1) vira espessura em pixels de tela
      uEspessura: { value: 0 }, uResolucao: resolucao,
      map: { value: original.map ?? null }, mapTransform: { value: new THREE.Matrix3() },
    };
    const material = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT_CONTORNO,
      fragmentShader: FRAG_CONTORNO, side: THREE.BackSide, visible: visivel });
    if (original.map) material.map = original.map;
    material.userData.pixels = THREE.MathUtils.clamp((borda?.thickness ?? 0) * 300, .5, 1.5);
    return material;
  }

  return {
    adicionar(mesh, cor) {
      const rim = { uRimCor: { value: new THREE.Color(cor) }, uRimForca: { value: .4 } };
      const originais = [].concat(mesh.material);
      originais.forEach(m => aplicarRim(m, rim));

      const materiais = originais.map(materialContorno);
      const contorno = new THREE.SkinnedMesh(mesh.geometry, materiais);
      contorno.bind(mesh.skeleton, mesh.bindMatrix);
      contorno.morphTargetInfluences = mesh.morphTargetInfluences;
      contorno.morphTargetDictionary = mesh.morphTargetDictionary;
      contorno.frustumCulled = false;
      contorno.visible = contornoLigado;
      mesh.add(contorno); // filho: some junto quando os convidados entram
      personagens.push({ cor: new THREE.Color(cor), rim, contorno, materiais });
    },
    setContorno(ligado) {
      contornoLigado = ligado;
      personagens.forEach(p => { p.contorno.visible = ligado; });
    },
    setResolucao(largura, altura, dpr) {
      resolucao.value.set(largura * dpr, altura * dpr);
      escala.value = dpr;
    },
    atualizar(energia, pico) {
      for (const p of personagens) {
        p.rim.uRimCor.value.copy(p.cor).lerp(BRANCO, .15 + .35 * pico);
        p.rim.uRimForca.value = .22 + .28 * energia + .4 * pico;
        for (const m of p.materiais)
          m.uniforms.uEspessura.value = m.userData.pixels * escala.value;
      }
    },
  };
}
