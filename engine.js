/* Each undirected edge e owns half-edges 2e and 2e+1, in endpoint order.
   At a vertex, sort the four incident half-edges by ID. State 0 keeps the
   junction intact. State s = 1, 2, 3 pairs local position i with i XOR s. */
(() => {
  'use strict';

  const MAX_VERTICES = 24;
  function checkSize(n) {
    if (!Number.isInteger(n) || n < 1 || n > MAX_VERTICES)
      throw new Error('Choose a graph with 1 to ' + MAX_VERTICES + ' vertices.');
  }

  function validate(graph) {
    const { n, edges } = graph || {};
    checkSize(n);
    if (!Array.isArray(edges) || edges.length !== 2 * n)
      throw new Error('A four-regular graph on ' + n + ' vertices requires ' + (2 * n) + ' edges.');
    const degree = new Uint8Array(n);
    for (const edge of edges) {
      if (!Array.isArray(edge) || edge.length !== 2)
        throw new Error('Each edge must have two endpoints.');
      for (const v of edge) {
        if (!Number.isInteger(v) || v < 0 || v >= n)
          throw new Error('Vertex indices must be integers from 0 to ' + (n - 1) + '.');
        degree[v]++; // A loop contributes twice.
      }
    }
    const invalid = degree.findIndex(d => d !== 4);
    if (invalid !== -1)
      throw new Error('Vertex ' + invalid + ' has degree ' + degree[invalid] + ' instead of 4.');
    return true;
  }

  function incidences(graph) {
    validate(graph);
    const ports = Array.from({ length: graph.n }, () => []);
    graph.edges.forEach(([u, v], e) => {
      ports[u].push(2 * e);
      ports[v].push(2 * e + 1);
    });
    return ports;
  }

  // Group edge IDs, allowing unresolved junctions to join all four strands.
  // Groups and members are ordered by the first edge encountered.
  function components(graph, states) {
    const ports = incidences(graph);
    const parent = graph.edges.map((_, i) => i);
    function root(i) {
      while (i !== parent[i]) i = parent[i];
      return i;
    }
    function join(a, b) {
      parent[root(a >> 1)] = root(b >> 1);
    }
    for (let v = 0; v < graph.n; v++) {
      const p = ports[v], s = states[v];
      if (s === 0) {
        for (let i = 1; i < 4; i++) join(p[0], p[i]);
      } else {
        if (s !== 1 && s !== 2 && s !== 3) throw new Error('Invalid pairing at vertex ' + v + '.');
        const other = s === 1 ? 2 : 1;
        join(p[0], p[s]);
        join(p[other], p[other ^ s]);
      }
    }
    const groups = new Map();
    for (let e = 0; e < parent.length; e++) {
      const r = root(e);
      if (!groups.has(r)) groups.set(r, []);
      groups.get(r).push(e);
    }
    return Array.from(groups.values());
  }

  // Exact branch and bound. Number free ends by 4 * vertex + local
  // position, in the same order as incidences(). Each remaining path
  // acts as a single edge between its two free ends.
  function solve(graph) {
    validate(graph);
    const { n, edges } = graph;
    const mate = new Uint8Array(4 * n), next = new Uint8Array(n);
    for (const [u, v] of edges) {
      const a = 4 * u + next[u]++, b = 4 * v + next[v]++;
      mate[a] = b;
      mate[b] = a;
    }
    const current = new Array(n).fill(0);
    let max = -1, states;
    function connect(a, b) {
      const x = mate[a], y = mate[b];
      if (x === b) return 1; // Closing an existing path gives one circuit.
      mate[x] = y;
      mate[y] = x;
      return 0;
    }
    function undo(a, b) {
      // The consumed ends retain their old mates for backtracking.
      mate[mate[a]] = a;
      mate[mate[b]] = b;
    }
    function pair(v, s, left, count) {
      current[v] = s;
      const a = 4 * v, b = a + s, c = a + (s === 1 ? 2 : 1), d = c ^ s;
      const closed = connect(a, b) + connect(c, d);
      visit(left - 1, count + closed);
      undo(c, d);
      undo(a, b);
      current[v] = 0;
    }
    function visit(left, count) {
      if (!left) {
        if (count > max) {
          max = count;
          states = current.slice();
        }
        return;
      }
      // Some optimum always isolates a loop or a pair of parallel paths.
      // Cutting the pair out of two circuits leaves a 2-cycle and a
      // spliced circuit. Cutting it out of one cannot reduce the count.
      let choice;
      for (let v = 0; v < n; v++) {
        if (current[v]) continue;
        choice = v;
        const i = 4 * v;
        const a = mate[i] >> 2, b = mate[i+1] >> 2;
        const c = mate[i+2] >> 2, d = mate[i+3] >> 2;
        // When both edges are loops all four neighbours coincide.
        if (a === v) return pair(v, mate[i] & 3, left, count);
        if (a === b || c === d) return pair(v, 1, left, count);
        if (a === c || b === d) return pair(v, 2, left, count);
        if (a === d || b === c) return pair(v, 3, left, count);
      }
      // The residual graph is simple. Each circuit uses at least three
      // of its 2 * left edges. Stop once this branch cannot beat max.
      const limit = count + Math.floor(2 * left / 3);
      for (let s = 1; s <= 3 && max < limit; s++) pair(choice, s, left, count);
    }
    visit(n, 0);
    return { max, states };
  }

  function generator(seed) {
    let x = 2166136261;
    for (const c of String(seed)) x = Math.imul(x ^ c.codePointAt(0), 16777619);
    // Mulberry32. Keep puzzle generation independent of layout randomness.
    return () => {
      x = (x + 0x6d2b79f5) | 0;
      let z = Math.imul(x ^ (x >>> 15), 1 | x);
      z ^= z + Math.imul(z ^ (z >>> 7), 61 | z);
      return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Uniform simple labelled graphs, conditioned on being connected. Each
  // has exactly (4!)^n preimages under random stub pairing. Reject an
  // entire trial at its first loop or repeated edge, never just that edge.
  function random(n, seed = Math.floor(Math.random() * 4294967296)) {
    checkSize(n);
    const rng = generator(seed);
    const stubs = Array.from({ length: 4 * n }, (_, i) => i >> 2);
    const untouched = new Array(n).fill(0);
    const neighbours = new Uint32Array(n);
    const make = edges => ({n, edges, name:'Random graph', seed});
    // Below 5, use every available pair once, avoid loops whenever
    // possible, then fill the degree deficit with a minimum of repeats.
    if(n===1) return make([[0,0],[0,0]]);
    if(n===2) return make([[0,1],[0,1],[0,1],[0,1]]);
    if(n===3) return make([[0,1],[1,2],[2,0],[0,1],[1,2],[2,0]]);
    if(n===4){
      const other=[1,2,3], a=other.splice(Math.floor(3*rng()),1)[0];
      return make([[0,1],[0,2],[0,3],[1,2],[1,3],[2,3],[0,a],other]);
    }
    trial: for (;;) {
      neighbours.fill(0);
      for (let i = stubs.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [stubs[i], stubs[j]] = [stubs[j], stubs[i]];
        if (i%2===0) {
          const a=stubs[i], b=stubs[i+1];
          if(a===b || (neighbours[a] & (1<<b))) continue trial;
          neighbours[a] |= 1<<b;
          neighbours[b] |= 1<<a;
        }
      }
      const a=stubs[0], b=stubs[1];
      if(a===b || (neighbours[a] & (1<<b))) continue;
      const edges = [];
      for (let i = 0; i < stubs.length; i += 2) edges.push([stubs[i], stubs[i + 1]]);
      const graph = make(edges);
      if (components(graph, untouched).length === 1) return graph;
    }
  }

  const list = (n, make) => Array.from({length: n}, (_, i) => make(i));
  function ring(n, radius = .5, offset = 0) {
    return list(n, i => {
      const t = 2 * Math.PI * (i + offset) / n;
      return [.5 + radius * Math.sin(t), .5 - radius * Math.cos(t)];
    });
  }
  const cycle = (n, step = 1, start = 0) =>
    list(n, i => [start + i, start + (i + step) % n]);

  function antiprism(name, m, radius) {
    return {
      n: 2 * m, name, seed: 'antiprism-' + m,
      points: [...ring(m), ...ring(m, radius, .5)],
      edges: [...cycle(m), ...cycle(m, 1, m),
        ...list(m, i => [[i, m + i], [(i + 1) % m, m + i]]).flat()]
    };
  }

  // The vertices of a line graph represent edges of the original graph.
  // For a generalized Petersen graph, order them as rim, spokes, inner star.
  function lineGraph(name, seed, m, step, spokeRadius, starRadius) {
    return {
      n: 3 * m, name, seed,
      points: [...ring(m, .5, .5), ...ring(m, spokeRadius), ...ring(m, starRadius, step / 2)],
      edges: [...cycle(m), ...cycle(m, step, 2 * m),
        ...list(m, i => [
          [m + i, i], [m + i, (i + m - 1) % m],
          [m + i, 2 * m + i], [m + i, 2 * m + (i + m - step) % m]
        ]).flat()]
    };
  }

  // Each row and each column of the 3 × 3 board is a triangle.
  const rookPoints = [...ring(3), ...ring(3, .5, .5), ...ring(3, .30, .25)];

  // Fixed puzzles are ordinary zero-based edge lists. Repeated entries
  // encode parallel edges and [v, v] encodes a loop. Optional points
  // specify the layout in a normalized unit square.
  const fixed = [
    {
      n: 3, name: 'Doubled triangle', seed: 'triangle',
      points: [[.5, 0], [1, 1], [0, 1]],
      edges: [[0, 1], [1, 2], [2, 0], [0, 1], [1, 2], [2, 0]]
    },
    {
      n: 5, name: 'Complete graph K₅', seed: 'k5',
      points: ring(5),
      edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0],
              [0, 2], [1, 3], [2, 4], [3, 0], [4, 1]]
    },
    {
      n: 6, name: 'Octahedron', seed: 'octahedron',
      points: [[.5, 0], [1, 1], [0, 1], [.63, .505], [.5, .825], [.37, .505]],
      edges: [[0, 1], [1, 2], [2, 0], [3, 4], [4, 5], [5, 3],
              [0, 3], [3, 1], [1, 4], [4, 2], [2, 5], [5, 0]]
    },
    {
      n: 8, name: 'Bipartite graph K₄,₄', seed: 'k44',
      points: [[0, .5], [.31, .5], [.69, .5], [1, .5],
               [.5, 0], [.5, .31], [.5, .69], [.5, 1]],
      edges: Array.from({ length: 16 }, (_, i) => [i >> 2, 4 + (i % 4)])
    },
    {
      n: 10, name: 'Pentagonal antiprism', seed: 'antiprism',
      points: [...ring(5), ...ring(5, .245, .5)],
      edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0],
              [5, 6], [6, 7], [7, 8], [8, 9], [9, 5],
              [0, 5], [5, 1], [1, 6], [6, 2], [2, 7],
              [7, 3], [3, 8], [8, 4], [4, 9], [9, 0]]
    },
    {
      n: 7, name: 'Squared heptagon', seed: 'heptagon',
      points: ring(7), edges: [...cycle(7), ...cycle(7, 2)]
    },
    antiprism('Square antiprism', 4, .26),
    {
      n: 9, name: '3 × 3 rook graph', seed: 'rook',
      points: list(9, i => rookPoints[3 * ((Math.floor(i / 3) + i) % 3) + i % 3]),
      edges: list(9, i => [[i, (i + 3) % 9], [i, 3 * Math.floor(i / 3) + (i + 1) % 3]]).flat()
    },
    {
      n: 10, name: 'Crown graph', seed: 'crown',
      points: [...ring(5), ...ring(5, .5, .5)],
      // A regular decagon, with every other vertex in the same part.
      // Connect opposite parts except for the antipodal matching.
      edges: list(5, i => [0, 1, 3, 4].map(j => [i, 5 + (i + j) % 5])).flat()
    },
    {
      n: 11, name: 'Circulant C₁₁(1, 3)', seed: 'circulant-11',
      points: ring(11), edges: [...cycle(11), ...cycle(11, 3)]
    },
    lineGraph('Cuboctahedron', 'cuboctahedron', 4, 1, .35, .21),
    antiprism('Heptagonal antiprism', 7, .286),
    lineGraph('Petersen line graph', 'petersen-line', 5, 2, .4, .19)
  ].sort((a,b) => a.n - b.n);

  // The entire catalogue ships with the engine, including offline scores.
  // BEGIN GENERATED TARGETS
  const targets = {
    "triangle": 3,
    "k5": 3,
    "octahedron": 4,
    "heptagon": 4,
    "k44": 4,
    "antiprism-4": 5,
    "rook": 6,
    "antiprism": 6,
    "crown": 5,
    "circulant-11": 5,
    "cuboctahedron": 8,
    "antiprism-7": 8,
    "petersen-line": 10
  };
  // END GENERATED TARGETS
  for (const graph of fixed) graph.max = targets[graph.seed];

  globalThis.Engine = { MAX_VERTICES, random, fixed, validate, components, solve };
})();
