// Vetoriza o canal alfa de uma imagem RGBA: marching squares com interpolação
// subpixel, suavização, simplificação e separação entre contornos e furos.
const T = 127.5;

const area = (loop) =>
  loop.reduce((sum, [x, y], i) => {
    const [nx, ny] = loop[(i + 1) % loop.length];
    return sum + (x * ny - nx * y);
  }, 0) / 2;

const smooth = (loop, radius = 2) =>
  loop.map((_, i) => {
    let sx = 0, sy = 0;
    for (let k = -radius; k <= radius; k++) {
      const [x, y] = loop[(i + k + loop.length) % loop.length];
      sx += x; sy += y;
    }
    return [sx / (radius * 2 + 1), sy / (radius * 2 + 1)];
  });

function rdp(list, epsilon) {
  if (list.length < 3) return list;
  const [ax, ay] = list[0];
  const [bx, by] = list[list.length - 1];
  const length = Math.hypot(bx - ax, by - ay) || 1;
  let index = 0, max = 0;
  for (let i = 1; i < list.length - 1; i++) {
    const [px, py] = list[i];
    const d = Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / length;
    if (d > max) { max = d; index = i; }
  }
  if (max <= epsilon) return [list[0], list[list.length - 1]];
  return [...rdp(list.slice(0, index + 1), epsilon).slice(0, -1), ...rdp(list.slice(index), epsilon)];
}

function simplifyClosed(loop, epsilon) {
  // divide o contorno no ponto mais distante do início para o RDP não degenerar
  let far = 0, max = 0;
  loop.forEach(([x, y], i) => {
    const d = Math.hypot(x - loop[0][0], y - loop[0][1]);
    if (d > max) { max = d; far = i; }
  });
  const a = rdp(loop.slice(0, far + 1), epsilon);
  const b = rdp([...loop.slice(far), loop[0]], epsilon);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

function contains(loop, [px, py]) {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i];
    const [xj, yj] = loop[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Devolve { shapes: [{ outer, holes }], bounds } para os pixels aceitos por inRegion. */
export function vectorize(rgba, width, height, inRegion = () => true) {
  const alphaAt = (x, y) =>
    x < 0 || y < 0 || x >= width || y >= height || !inRegion(x, y) ? 0 : rgba[(y * width + x) * 4 + 3];
  const points = new Map();
  const links = new Map();

  function edgePoint(x, y, dir) {
    const key = `${x},${y},${dir}`;
    if (!points.has(key)) {
      const a = alphaAt(x, y);
      const b = dir === 'h' ? alphaAt(x + 1, y) : alphaAt(x, y + 1);
      const t = (T - a) / (b - a);
      points.set(key, dir === 'h' ? [x + t, y] : [x, y + t]);
    }
    return key;
  }
  function connect(a, b) {
    if (!links.has(a)) links.set(a, []);
    if (!links.has(b)) links.set(b, []);
    links.get(a).push(b);
    links.get(b).push(a);
  }

  for (let y = -1; y < height; y++) {
    for (let x = -1; x < width; x++) {
      const tl = alphaAt(x, y) > T;
      const tr = alphaAt(x + 1, y) > T;
      const br = alphaAt(x + 1, y + 1) > T;
      const bl = alphaAt(x, y + 1) > T;
      const code = (tl << 3) | (tr << 2) | (br << 1) | bl;
      if (code === 0 || code === 15) continue;
      const top = () => edgePoint(x, y, 'h');
      const right = () => edgePoint(x + 1, y, 'v');
      const bottom = () => edgePoint(x, y + 1, 'h');
      const left = () => edgePoint(x, y, 'v');
      const center = (alphaAt(x, y) + alphaAt(x + 1, y) + alphaAt(x + 1, y + 1) + alphaAt(x, y + 1)) / 4 > T;
      switch (code) {
        case 1: case 14: connect(left(), bottom()); break;
        case 2: case 13: connect(bottom(), right()); break;
        case 3: case 12: connect(left(), right()); break;
        case 4: case 11: connect(top(), right()); break;
        case 6: case 9: connect(top(), bottom()); break;
        case 7: case 8: connect(left(), top()); break;
        case 5:
          if (center) { connect(left(), top()); connect(bottom(), right()); }
          else { connect(left(), bottom()); connect(top(), right()); }
          break;
        case 10:
          if (center) { connect(top(), right()); connect(left(), bottom()); }
          else { connect(left(), top()); connect(bottom(), right()); }
          break;
      }
    }
  }

  const loops = [];
  const seen = new Set();
  for (const start of links.keys()) {
    if (seen.has(start)) continue;
    const loop = [];
    let previous = null;
    let current = start;
    while (current && !seen.has(current)) {
      seen.add(current);
      loop.push(points.get(current));
      const next = links.get(current).find((k) => k !== previous && !seen.has(k));
      previous = current;
      current = next;
    }
    loops.push(loop);
  }

  const round = (n) => Math.round(n * 10) / 10;
  const clean = loops
    .filter((loop) => Math.abs(area(loop)) > 40)
    .map((loop) => simplifyClosed(smooth(loop), 0.7).map(([x, y]) => [round(x), round(y)]));
  const depth = clean.map((loop, i) => clean.filter((other, j) => j !== i && contains(other, loop[0])).length);
  const shapes = clean
    .map((loop, i) => ({ loop, i }))
    .filter(({ i }) => depth[i] % 2 === 0)
    .map(({ loop, i }) => ({
      outer: loop.flat(),
      holes: clean.filter((hole, j) => depth[j] === depth[i] + 1 && contains(loop, hole[0])).map((hole) => hole.flat()),
    }));
  const xs = clean.flat().map((p) => p[0]);
  const ys = clean.flat().map((p) => p[1]);
  return {
    shapes,
    bounds: { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) },
  };
}
