/* Vertex layout for small 4-regular multigraphs.
   Distances are in units of a comfortable vertex spacing; the caller adds
   the outer margin, draws parallel lanes, and routes loops in the free space. */
(() => {
  function randomSource(graph) {
    const key = String(graph.seed ?? graph.name ?? "") + "|" + graph.edges.join("|");
    let state = 2166136261;
    for (let i = 0; i < key.length; ++i) state = Math.imul(state ^ key.charCodeAt(i), 16777619);
    return () => {
      state = (state + 0x9E3779B9) | 0;
      let z = state;
      z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
      z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
      return ((z ^ (z >>> 15)) >>> 0) / 4294967296;
    };
  }

  function arrange(graph, ratio) {
    const n = graph.n, rand = randomSource(graph);
    const large = n > 15;
    const start = performance.now();
    const W = Math.sqrt(0.75 * n * ratio), H = W / ratio;
    const x = new Float64Array(n), y = new Float64Array(n);
    const lanes = new Uint8Array(n * n);
    for (const [a,b] of graph.edges) {
      lanes[a*n+b]++;
      lanes[b*n+a]++;
    }

    // Score each parallel bundle as a single edge with extra width.
    const u = [], v = [], mult = [], gap = [];
    for (let i = 0; i < n; ++i) {
      for (let j = 0; j < i; ++j) {
        const k = lanes[i*n+j];
        if (!k) continue;
        u.push(i); v.push(j); mult.push(k);
        gap.push(0.52 + 0.14 * (k - 1));
      }
    }
    const m = u.length, side = new Float64Array(m*n), inv = new Float64Array(m);
    const dx = new Float64Array(m), dy = new Float64Array(m);
    const neighbors = [], disjoint = [];
    for (let e = 0; e < m; ++e) {
      for (let f = 0; f < e; ++f) {
        const a = u[e], b = v[e], c = u[f], d = v[f];
        if (a === c || a === d || b === c || b === d) {
          neighbors.push(e, f, (a === c || b === d) ? 1 : -1,
            0.59 - 0.28 * (mult[e] + mult[f] - 2));
        } else {
          disjoint.push(e, f);
        }
      }
    }

    let polish = false;
    const crossingX = new Float64Array(m*m), crossingY = crossingX.slice();
    function cost(cutoff) {
      let sum = 0, cx = 0, cy = 0;
      for (let i = 0; i < n; ++i) { cx += x[i]-W/2; cy += y[i]-H/2; }
      sum += 0.42*(cx*cx+cy*cy)/n;
      for (let i = 1; i < n; ++i) {
        for (let j = 0; j < i; ++j) {
          const ax = x[i]-x[j], ay = y[i]-y[j], d2 = ax*ax + ay*ay;
          const d = Math.sqrt(d2), k = lanes[i*n+j];
          if (d < 0.76) sum += 50 * (0.76-d)**2;
          sum += 0.15 / (d2 + 0.02) + 0.08 / (d2*d2 + 0.01);
          if (k) sum += 1.3 * (d-1)**2;
        }
      }
      if (sum > cutoff) return sum;
      // Keep other vertices away from the interiors of edges. Cache the
      // signed distances to test for crossings without repeating geometry.
      for (let e = 0; e < m; ++e) {
        const a = u[e], b = v[e], ax = x[a], ay = y[a];
        const ex = x[b]-ax, ey = y[b]-ay;
        const d2 = ex*ex+ey*ey, r = 1/Math.sqrt(d2+1e-10);
        dx[e] = ex; dy[e] = ey; inv[e] = r;
        for (let i = 0; i < n; ++i) {
          if (i === a || i === b) continue;
          const px = x[i]-ax, py = y[i]-ay;
          const cross = ex*py - ey*px, along = ex*px + ey*py;
          side[e*n+i] = cross;
          if (along <= 0 || along >= d2) continue;
          const clear = gap[e] - Math.abs(cross)*r;
          if (clear > 0) sum += 40*clear*clear;
          if (large && polish && clear > 0.18) sum += 350*(clear-0.18)**2;
        }
        if (sum > cutoff) return sum;
      }
      for (let t = 0; t < neighbors.length; t += 4) {
        const e = neighbors[t], f = neighbors[t+1];
        const cos = (dx[e]*dx[f] + dy[e]*dy[f]) * inv[e]*inv[f] * neighbors[t+2];
        const pinch = cos - neighbors[t+3];
        if (pinch > 0) sum += (polish ? 6 + 1.8/(1.004-cos) : 6 + 0.3/(1.10-cos)) * pinch*pinch;
      }
      // Prefer fewer crossings. When a crossing is unavoidable, aim for a
      // right angle and keep the two strands easy to follow.
      let intersections = 0;
      for (let t = 0; t < disjoint.length; t += 2) {
        const e = disjoint[t], f = disjoint[t+1];
        if (side[e*n+u[f]] * side[e*n+v[f]] >= 0 ||
            side[f*n+u[e]] * side[f*n+v[e]] >= 0) continue;
        const cos = (dx[e]*dx[f] + dy[e]*dy[f])*inv[e]*inv[f];
        sum += mult[e]*mult[f] * (8.4 + 3.2*cos*cos);
        if (sum > cutoff) return sum;
        const s0 = side[f*n+u[e]], k = s0/(s0 - side[f*n+v[e]]);
        const cx = x[u[e]] + k*dx[e], cy = y[u[e]] + k*dy[e];
        for (let j = 0; j < intersections; ++j) {
          const ax = crossingX[j]-cx, ay = crossingY[j]-cy;
          const d2 = ax*ax + ay*ay;
          if (d2 < 0.14) sum += (large && polish ? 300 : 80) * (0.14-d2)**2;
        }
        crossingX[intersections] = cx;
        crossingY[intersections++] = cy;
        if (sum > cutoff) return sum;
      }
      return sum;
    }

    const bestX = x.slice(), bestY = y.slice();
    const candidates = [];
    const clamp = (v, max) => Math.min(max, Math.max(0, v));
    // Independent annealing starts explore different cyclic orders. Large
    // moves cross topological barriers; fine moves adjust local spacing.
    // Measure complete attempts on this device. Leave time for curve
    // scoring, worker startup, the exact solver and the entrance animation.
    const passes = large ? 4 : 6;
    const budget = 900;
    for (let run = 0; run < passes; ++run) {
      if (run && (performance.now()-start) * (1 + 1/run) > budget) break;
      for (let i = 0; i < n; ++i) {
        const a = 2*Math.PI*i/n;
        x[i] = W * (run % 2 ? rand() : 0.5 + 0.5*Math.cos(a));
        y[i] = H * (run % 2 ? rand() : 0.5 + 0.5*Math.sin(a));
      }
      polish = false;
      let current = cost(Infinity), best = current;
      bestX.set(x); bestY.set(y);
      const steps = 320*n, cooling = Math.pow(0.0007/5, 1/steps);
      for (let step = 0, temp = 5; step < steps; ++step, temp *= cooling) {
        if (step % 128 === 127 && performance.now()-start >= budget) break;
        const i = (rand()*n)|0, ox = x[i], oy = y[i];
        const type = rand();
        let j = -1;
        if (type < 0.16) {
          j = (i+1 + ((rand()*(n-1))|0))%n;
          x[i] = x[j]; y[i] = y[j]; x[j] = ox; y[j] = oy;
        } else if (type < 0.25) {
          x[i] = rand()*W; y[i] = rand()*H;
        } else {
          const radius = Math.min(1.3, 0.75*Math.sqrt(temp));
          x[i] = clamp(ox + (2*rand()-1)*radius, W);
          y[i] = clamp(oy + (2*rand()-1)*radius, H);
        }
        const threshold = current - temp*Math.log(1-rand());
        const next = cost(threshold);
        if (next <= threshold) {
          current = next;
          if (current < best) {
            best = current;
            bestX.set(x); bestY.set(y);
          }
        } else {
          if (j >= 0) { x[j] = x[i]; y[j] = y[i]; }
          x[i] = ox; y[i] = oy;
        }
      }
      x.set(bestX); y.set(bestY);
      candidates.push(refine());
    }
    return candidates;

    function refine() {
      polish = true;
      let best = cost(Infinity);
      // Finish with small deterministic coordinate improvements.
      for (let delta = large ? 0.12 : 0.07; delta > 0.001; delta *= 0.66) {
        if (performance.now()-start > budget+100) break;
        for (let lap = 0; lap < (large ? 2 : 3); ++lap) {
          for (let i = 0; i < n; ++i) {
            for (let axis = 0; axis < 2; ++axis) {
              const z = axis ? y : x, old = z[i], bound = axis ? H : W;
              z[i] = clamp(old + delta, bound);
              let c = cost(best);
              if (c < best) { best = c; continue; }
              z[i] = clamp(old - delta, bound);
              c = cost(best);
              if (c < best) best = c;
              else z[i] = old;
            }
          }
        }
      }

      // Align nearly horizontal or vertical strands when doing so
      // preserves the spacing and crossing count.
      for (const z of [x, y]) {
        const locked = new Uint8Array(n);
        for (let e = 0; e < m; ++e) {
          const a = u[e], b = v[e], d = Math.abs(z[a] - z[b]);
          if (d > 0.14 || (locked[a] && locked[b])) continue;
          const oldA = z[a], oldB = z[b];
          z[a] = z[b] = locked[a] ? oldA : locked[b] ? oldB : (oldA + oldB)/2;
          const limit = best + 0.054, score = cost(limit);
          if (score <= limit) {
            best = score;
            locked[a] = locked[b] = 1;
          } else {
            z[a] = oldA; z[b] = oldB;
          }
        }
      }
      const left = Math.min(...x), top = Math.min(...y);
      const sx = Math.max(...x)-left, sy = Math.max(...y)-top;
      const coords = Array.from(x, (px,i) => [sx ? (px-left)/sx : 0.5, sy ? (y[i]-top)/sy : 0.5]);
      return {coords,score:best};
    }
  }

  // The straight-line objective is cheap enough for the inner search. Rank
  // its finalists on the *drawn* curves, including loops and parallel edges.
  function routedCost(graph, nodes, wide) {
    if (!globalThis.Drawing?.route) return 0;
    const {curves, radius} = Drawing.route(graph, nodes, wide);
    let sum = (33-radius)*0.46;
    const ink = [];
    function separation(ax,ay,dx,dy) {
      const t = Math.max(0, Math.min(1, (ax*dx+ay*dy)/(dx*dx+dy*dy || 1)));
      return (ax-t*dx)**2 + (ay-t*dy)**2;
    }
    const crossings = [];
    for (let e = 0; e < curves.length; ++e) {
      const [a,b] = graph.edges[e];
      let p = curves[e][0][0];
      const pieces = [];
      const clearance = new Float64Array(e).fill(Infinity);
      const near = new Float64Array(nodes.length).fill(Infinity);
      for (const [A,B,C,D] of curves[e]) {
        for (let k = 1; k <= 16; ++k) {
          const t = k/16, s = 1-t;
          const q = {
            x: s*s*s*A.x + 3*s*s*t*B.x + 3*s*t*t*C.x + t*t*t*D.x,
            y: s*s*s*A.y + 3*s*s*t*B.y + 3*s*t*t*C.y + t*t*t*D.y
          };
          const dx = q.x-p.x, dy = q.y-p.y;
          const left = Math.min(p.x,q.x), right = Math.max(p.x,q.x);
          const top = Math.min(p.y,q.y), bottom = Math.max(p.y,q.y);
          for (let i = 0; i < nodes.length; ++i) {
            if (i === a || i === b) continue;
            const x = nodes[i].x-q.x, y = nodes[i].y-q.y;
            near[i] = Math.min(near[i], x*x+y*y);
          }
          for (const prev of ink) {
            if (left > prev.right+30 || right < prev.left-30 || top > prev.bottom+30 || bottom < prev.top-30) continue;
            const ax = prev.x-p.x, ay = prev.y-p.y;
            if (clearance[prev.e] > 0) {
              clearance[prev.e] = Math.min(clearance[prev.e],
                separation(ax,ay,dx,dy), separation(-ax,-ay,prev.dx,prev.dy));
            }
            const det = dx*prev.dy-dy*prev.dx;
            if (Math.abs(det) < 1e-8) continue;
            const u = (ax*prev.dy-ay*prev.dx)/det, v = (ax*dy-ay*dx)/det;
            if (u <= 0 || u > 1 || v <= 0 || v > 1) continue;
            if (clearance[prev.e] < 0) sum += 20;
            clearance[prev.e] = -1;
            const x = p.x + u*dx, y = p.y + u*dy;
            const sin2 = det*det / ((dx*dx + dy*dy) * (prev.dx*prev.dx + prev.dy*prev.dy));
            sum += 4 + 0.9/(0.05+sin2);
            if (graph.n > 15) sum += 60*Math.max(0,0.3-sin2);
            if (a === b || prev.loop) sum += 12;
            for (const c of crossings) {
              const d = (x-c.x)**2 + (y-c.y)**2;
              if (d < 2000) sum += (graph.n > 15 ? 150 : 70)*(1-d/2000)**2;
            }
            crossings.push({x,y});
          }
          pieces.push({e,x:p.x,y:p.y,dx,dy,left,right,top,bottom,loop:a===b});
          p = q;
        }
      }
      ink.push(...pieces);
      // Non-intersecting arcs still need enough room for both strokes
      // and the small bridge gaps used to distinguish crossings.
      for (const d2 of clearance) {
        if (d2 >= 0 && d2 < 900) sum += 0.033*(30-Math.sqrt(d2))**2;
      }
      for (const d2 of near) {
        const gap = Math.sqrt(d2)-radius;
        if (gap < 42) sum += 0.017 * (42-gap)**2;
        if (gap < 15) sum += 150;
      }
    }
    return sum;
  }

  // Nearby viewport dimensions share the same search results. The actual
  // curve score is rechecked at the requested aspect ratio.
  const cache = new WeakMap();
  function place(graph, width, height) {
    const vertical = height > width;
    const ratio = Math.max(width,height) / Math.max(1,Math.min(width,height));
    const {n, points} = graph;
    const project = coords => coords.map(([a,b]) => ({
      x: (vertical ? b : a)*width,
      y: (vertical ? a : b)*height
    }));
    if (points?.length === n) return project(points);
    if (n === 1) return project([[0.5,0.5]]);
    if (n === 2) return project([[0.16,0.5],[0.84,0.5]]);
    if (n === 3) return project([[0.5,0],[0.04,1],[0.96,1]]);
    const bucket = 1 + 0.375*Math.min(3, Math.round((ratio-1)/0.375));
    if (!cache.has(graph)) cache.set(graph, new Map());
    const layouts = cache.get(graph);
    if (!layouts.has(bucket)) layouts.set(bucket, arrange(graph, bucket));
    let best = Infinity, chosen;
    for (const candidate of layouts.get(bucket)) {
      const score = candidate.score * 0.38 + routedCost(graph, project(candidate.coords), !vertical);
      if (score < best) {
        best = score;
        chosen = candidate.coords;
      }
    }
    return project(chosen);
  }
  globalThis.Layout = {place};
})();
