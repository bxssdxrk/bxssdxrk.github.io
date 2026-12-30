/* IIFE: carrega via <script src> clássico sem colisão de nomes */
(()=>{
'use strict';
/* NEAT de verdade, zero deps, Node + browser.
   Genomas nós/conexões, inovação histórica (por população), mutação
   peso/add-conexão/add-nó, crossover por inovação, especiação com
   fitness sharing + elitismo + torneio dentro da espécie. */

function mulberry32(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (rng) => { // Box-Muller
  let u = 0; while (!u) u = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
};
const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;

class Genome {
  constructor(nIn, nOut) {
    this.nIn = nIn; this.nOut = nOut;
    this.nodes = new Map(); // id -> 'in'|'hidden'|'out'
    this.conns = new Map(); // innovation -> {inn,in,out,w,on}
    this.fitness = 0; this.adjFitness = 0; this.species = -1;
    this._compiled = null;
    for (let i = 0; i < nIn; i++) this.nodes.set(i, 'in');
    for (let i = 0; i < nOut; i++) this.nodes.set(nIn + i, 'out');
  }
  clone() {
    const g = new Genome(this.nIn, this.nOut);
    g.nodes = new Map(this.nodes);
    g.conns = new Map();
    for (const [k, c] of this.conns) g.conns.set(k, { ...c });
    g.fitness = this.fitness;
    return g;
  }
  compile() {
    if (this._compiled) return this._compiled;
    const ids = [...this.nodes.keys()];
    const idx = new Map(ids.map((id, i) => [id, i]));
    const incoming = ids.map(() => []);
    const edges = [];
    for (const c of this.conns.values()) {
      if (!c.on || !idx.has(c.in) || !idx.has(c.out)) continue;
      incoming[idx.get(c.out)].push([idx.get(c.in), c.w]);
      edges.push([idx.get(c.in), idx.get(c.out)]);
    }
    // Kahn: ordem topológica; se houver ciclo (crossover pode criar), resto vai no fim e avaliamos 2 passes
    const indeg = new Array(ids.length).fill(0), adj = ids.map(() => []);
    for (const [a, b] of edges) { adj[a].push(b); indeg[b]++; }
    const queue = ids.map((_, i) => i).filter(i => indeg[i] === 0), order = [];
    for (let qi = 0; qi < queue.length; qi++) {
      const n = queue[qi]; order.push(n);
      for (const m of adj[n]) if (--indeg[m] === 0) queue.push(m);
    }
    const cyclic = order.length < ids.length;
    if (cyclic) {
      const inOrder = new Uint8Array(ids.length);
      for (const i of order) inOrder[i] = 1;
      for (let i = 0; i < ids.length; i++) if (!inOrder[i]) order.push(i);
    }
    const inSet = new Uint8Array(ids.length);
    for (let i = 0; i < this.nIn; i++) inSet[idx.get(i)] = 1;
    const evalOrder = order.filter(i => !inSet[i]);
    const starts = new Int32Array(ids.length + 1);
    let total = 0;
    incoming.forEach((inc, i) => { starts[i] = total; total += inc.length; });
    starts[ids.length] = total;
    const from = new Int32Array(total), ws = new Float64Array(total);
    incoming.forEach((inc, i) => inc.forEach(([f, w], k) => { from[starts[i] + k] = f; ws[starts[i] + k] = w; }));
    this._compiled = {
      ids, idx, order: Int32Array.from(evalOrder), cyclic, starts, from, ws,
      inIdx: Int32Array.from({ length: this.nIn }, (_, i) => idx.get(i)),
      outIdx: Int32Array.from({ length: this.nOut }, (_, i) => idx.get(this.nIn + i)),
      values: new Float64Array(ids.length),
      outputs: new Float64Array(this.nOut),
    };
    return this._compiled;
  }
  activate(inputs) {
    const c = this._compiled || this.compile(), v = c.values;
    const inIdx = c.inIdx, outIdx = c.outIdx, order = c.order;
    const starts = c.starts, from = c.from, ws = c.ws;
    for (let i = 0; i < this.nIn; i++) v[inIdx[i]] = inputs[i] || 0;
    const passes = c.cyclic ? 2 : 1;
    for (let p = 0; p < passes; p++) {
      for (let oi = 0; oi < order.length; oi++) {
        const n = order[oi], b = starts[n], e = starts[n + 1];
        if (b === e) { v[n] = 0; continue; }
        let sum = 0;
        for (let k = b; k < e; k++) sum += v[from[k]] * ws[k];
        v[n] = Math.tanh(sum);
      }
      if (c.cyclic) for (let i = 0; i < this.nIn; i++) v[inIdx[i]] = inputs[i] || 0;
    }
    for (let i = 0; i < this.nOut; i++) c.outputs[i] = v[outIdx[i]];
    return c.outputs; // reusado: copie se precisar guardar
  }
  hasPath(from, to) { // existe caminho from -> ... -> to? (p/ não criar ciclo)
    const adj = new Map();
    for (const c of this.conns.values()) if (c.on) {
      if (!adj.has(c.in)) adj.set(c.in, []);
      adj.get(c.in).push(c.out);
    }
    const seen = new Set(), stack = [from];
    while (stack.length) {
      const n = stack.pop();
      if (n === to) return true;
      if (seen.has(n)) continue; seen.add(n);
      for (const m of adj.get(n) || []) stack.push(m);
    }
    return false;
  }
}

class Population {
  constructor({ size = 36, nIn, nOut, seed = 1, name = 'pop',
    addConnRate = 0.06, addNodeRate = 0.03, weightRate = 0.8,
    crossoverRate = 0.75, elite = 2, compatThreshold = 0.32 } = {}) {
    this.size = size; this.nIn = nIn; this.nOut = nOut; this.name = name;
    this.rng = mulberry32(seed);
    this.addConnRate = addConnRate; this.addNodeRate = addNodeRate;
    this.weightRate = weightRate; this.crossoverRate = crossoverRate;
    this.elite = elite; this.compatThreshold = compatThreshold;
    this.generation = 1;
    this.innovation = 0; this.nextNodeId = nIn + nOut;
    this.connInnov = new Map(); // "in>out" -> innovation
    this.splitInnov = new Map(); // innovation da conexão dividida -> {node, innIn, innOut}
    this.species = []; // [{rep, members}]
    this.history = [];
    this.genomes = [];
    for (let i = 0; i < size; i++) this.genomes.push(this._initialGenome());
  }
  _innovFor(a, b) {
    const k = a + '>' + b;
    if (!this.connInnov.has(k)) this.connInnov.set(k, this.innovation++);
    return this.connInnov.get(k);
  }
  _initialGenome() { // mínimo: sem escondidos, entradas->saídas pesos aleatórios (gen 1 idiota)
    const g = new Genome(this.nIn, this.nOut);
    for (let o = 0; o < this.nOut; o++)
      for (let i = 0; i < this.nIn; i++) {
        const inn = this._innovFor(i, this.nIn + o);
        g.conns.set(inn, { inn, in: i, out: this.nIn + o, w: gauss(this.rng) * 0.3, on: true });
      }
    return g;
  }
  distance(a, b) { // distância de compatibilidade NEAT clássica
    let matching = 0, wDiff = 0, disjoint = 0;
    let maxA = 0, maxB = 0;
    for (const inn of a.conns.keys()) if (inn > maxA) maxA = inn;
    for (const inn of b.conns.keys()) if (inn > maxB) maxB = inn;
    let excess = 0;
    for (const [inn, c] of a.conns) {
      const d = b.conns.get(inn);
      if (d) { matching++; wDiff += Math.abs(c.w - d.w); }
      else if (inn > maxB) excess++; else disjoint++;
    }
    for (const inn of b.conns.keys()) if (!a.conns.has(inn)) {
      if (inn > maxA) excess++; else disjoint++;
    }
    const N = Math.max(a.conns.size, b.conns.size, 1);
    return (excess + disjoint) / N + 0.4 * (matching ? wDiff / matching : 0);
  }
  speciate() {
    const prev = this.species.map(s => s.rep);
    this.species = prev.map(rep => ({ rep, members: [] }));
    for (const g of this.genomes) {
      let placed = false;
      for (let i = 0; i < this.species.length; i++) {
        if (this.distance(g, this.species[i].rep) < this.compatThreshold) {
          this.species[i].members.push(g); g.species = i; placed = true; break;
        }
      }
      if (!placed) { this.species.push({ rep: g, members: [g] }); g.species = this.species.length - 1; }
    }
    this.species = this.species.filter(s => s.members.length);
    // shift pelo mínimo: fitness pode ser negativa (custos/morte) e
    // max(0.01, f) apagava o sinal de seleção quando a média cruzava zero
    const minFit = Math.min(...this.genomes.map(g => g.fitness));
    this.species.forEach((s, i) => {
      s.members.sort((a, b) => b.fitness - a.fitness);
      s.rep = s.members[Math.floor(this.rng() * s.members.length)];
      s.members.forEach(g => { g.species = i; g.adjFitness = (g.fitness - minFit + 1) / s.members.length; });
      s.totalAdj = s.members.reduce((t, g) => t + g.adjFitness, 0);
    });
    return this.species;
  }
  _tournament(members) {
    let best = null;
    for (let i = 0; i < 3; i++) {
      const g = members[Math.floor(this.rng() * members.length)];
      if (!best || g.fitness > best.fitness) best = g;
    }
    return best;
  }
  crossover(a, b) { // a = mais apto (ou igual)
    const child = new Genome(this.nIn, this.nOut);
    child.nodes = new Map(a.nodes);
    for (const [inn, c] of a.conns) {
      const d = b.conns.get(inn);
      const gene = d && this.rng() < 0.5 ? d : c; // matching: sorteia; disjoint/excess: do mais apto
      child.conns.set(inn, { ...gene, on: gene.on && !(d && (!c.on || !d.on) && this.rng() < 0.75) });
      if (!child.nodes.has(gene.in)) child.nodes.set(gene.in, b.nodes.get(gene.in) || 'hidden');
      if (!child.nodes.has(gene.out)) child.nodes.set(gene.out, b.nodes.get(gene.out) || 'hidden');
    }
    return child;
  }
  mutate(g) {
    const rng = this.rng;
    if (rng() < this.weightRate) {
      for (const c of g.conns.values()) {
        if (rng() < 0.08) c.w = rng() < 0.05 ? gauss(rng) : clamp(c.w + gauss(rng) * 0.25, -6, 6);
      }
    }
    if (rng() < this.addConnRate) {
      const sources = [...g.nodes].filter(([, t]) => t !== 'out').map(([id]) => id);
      const dests = [...g.nodes].filter(([, t]) => t !== 'in').map(([id]) => id);
      for (let tries = 0; tries < 12; tries++) {
        const a = sources[Math.floor(rng() * sources.length)];
        const b = dests[Math.floor(rng() * dests.length)];
        if (a === b || g.hasPath(b, a)) continue;
        const inn = this._innovFor(a, b);
        if (g.conns.has(inn)) { if (!g.conns.get(inn).on) g.conns.get(inn).on = true; break; }
        g.conns.set(inn, { inn, in: a, out: b, w: gauss(rng), on: true });
        break;
      }
    }
    if (rng() < this.addNodeRate) {
      const enabled = [...g.conns.values()].filter(c => c.on);
      if (enabled.length) {
        const c = enabled[Math.floor(rng() * enabled.length)];
        let split = this.splitInnov.get(c.inn);
        if (!split) {
          const node = this.nextNodeId++;
          split = { node, innIn: this._innovFor(c.in, node), innOut: this._innovFor(node, c.out) };
          this.splitInnov.set(c.inn, split);
        }
        c.on = false;
        g.nodes.set(split.node, 'hidden');
        g.conns.set(split.innIn, { inn: split.innIn, in: c.in, out: split.node, w: 1, on: true });
        g.conns.set(split.innOut, { inn: split.innOut, in: split.node, out: c.out, w: c.w, on: true });
      }
    }
    g._compiled = null;
    return g;
  }
  /* Avalia fitness já preenchido em cada genoma, registra histórico e
     produz a próxima geração. Retorna {avg,best,species}. */
  evolve() {
    const fits = this.genomes.map(g => g.fitness);
    const stats = {
      generation: this.generation,
      avg: fits.reduce((a, b) => a + b, 0) / fits.length,
      best: Math.max(...fits),
    };
    this.speciate();
    stats.species = this.species.length;
    this.history.push(stats);

    const next = [];
    const ranked = [...this.genomes].sort((a, b) => b.fitness - a.fitness);
    for (let i = 0; i < Math.min(this.elite, this.size); i++) next.push(ranked[i].clone());
    // roleta sobre fitness ajustado (sharing clássico): espécie recebe filhos
    // ∝ total ajustado. Torneio sobre adjFitness deixava espécie de 1 membro
    // (adj gigante) vencer sempre e apagava a seleção. Crossover só na espécie.
    const totalAdj = this.genomes.reduce((t, g) => t + g.adjFitness, 0) || 1;
    const pick = () => {
      let r = this.rng() * totalAdj;
      for (const g of this.genomes) { r -= g.adjFitness; if (r <= 0) return g; }
      return this.genomes[this.genomes.length - 1];
    };
    while (next.length < this.size) {
      const p1 = pick();
      let child;
      if (this.rng() < this.crossoverRate) {
        const p2 = pick();
        child = p2.species === p1.species && p2 !== p1
          ? this.crossover(p1.fitness >= p2.fitness ? p1 : p2, p1.fitness >= p2.fitness ? p2 : p1)
          : p1.clone();
      } else child = p1.clone();
      next.push(this.mutate(child));
    }
    this.genomes = next.slice(0, this.size);
    while (this.genomes.length < this.size) this.genomes.push(this.mutate(ranked[0].clone()));
    this.genomes.forEach(g => { g.fitness = 0; g._compiled = null; });
    this.generation++;
    return stats;
  }
}

const api = { Genome, Population, mulberry32, gauss, clamp };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.NEAT = api;
})();
