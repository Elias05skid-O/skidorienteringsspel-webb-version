// Takes the purple course print away from a map image, in the background (as CourseEraser.java): each purple
// pixel, and the pixels next to it, gets the colour of the map around it, filled in from the edges inwards.
// Message in: { width, height, buffer, reach } (RGBA bytes; reach: how many pixels round the purple go too, 1 by
// default, more for a sharper image); out: the same, without the purple.

const isCourse = (r, g, b) => b >= 200 && r >= 110 && r <= 215 && g <= r - 45 && b >= r + 25;
// The edges of the print are paler, mixed with what is under them, and more so in a JPEG: anything with both red
// and blue clearly over green is purple enough. Water (blue-green), trails (green) and brown or pink areas are
// not: in them green is not the least, or blue is not clearly over it; pink areas have blue below red.
const isCourseOrEdge = (r, g, b) => isCourse(r, g, b) || (b >= 120 && b >= g + 18 && r >= g + 6 && b >= r - 10)
  // Strong magenta: the hatching of forbidden areas and its edges (pink paved areas have much more green).
  || (r >= 150 && b >= 110 && g <= 120 && r - g >= 70 && b - g >= 40);

self.onmessage = (event) => {
  const { width: w, height: h, buffer, reach = 1 } = event.data;
  erase(new Uint8ClampedArray(buffer), w, h, reach);
  self.postMessage({ width: w, height: h, buffer }, [buffer]);
};

function erase(px, w, h, reach) {
  const n = w * h;
  const gone = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (!isCourseOrEdge(px[i], px[i + 1], px[i + 2])) continue;
      for (let dy = Math.max(0, y - reach); dy <= Math.min(h - 1, y + reach); dy++) {
        for (let dx = Math.max(0, x - reach); dx <= Math.min(w - 1, x + reach); dx++) gone[dy * w + dx] = 1;
      }
    }
  }
  let edge = [];
  for (let i = 0; i < n; i++) if (gone[i] && keptNear(gone, w, h, i)) edge.push(i);
  const queued = new Uint8Array(n);
  while (edge.length > 0) {
    const filled = edge.map((i) => average(px, gone, w, h, i));
    edge.forEach((i, k) => {
      const c = filled[k];
      px[i * 4] = c[0];
      px[i * 4 + 1] = c[1];
      px[i * 4 + 2] = c[2];
      gone[i] = 0;
    });
    const next = [];
    for (const i of edge) {
      const x = i % w;
      const y = (i - x) / w;
      for (let dy = Math.max(0, y - 1); dy <= Math.min(h - 1, y + 1); dy++) {
        for (let dx = Math.max(0, x - 1); dx <= Math.min(w - 1, x + 1); dx++) {
          const j = dy * w + dx;
          if (gone[j] && !queued[j]) {
            queued[j] = 1;
            next.push(j);
          }
        }
      }
    }
    for (const j of next) queued[j] = 0;
    edge = next;
  }
}

function keptNear(gone, w, h, i) {
  const x = i % w;
  const y = (i - x) / w;
  for (let dy = Math.max(0, y - 1); dy <= Math.min(h - 1, y + 1); dy++) {
    for (let dx = Math.max(0, x - 1); dx <= Math.min(w - 1, x + 1); dx++) if (!gone[dy * w + dx]) return true;
  }
  return false;
}

function average(px, gone, w, h, i) {
  const x = i % w;
  const y = (i - x) / w;
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  for (let dy = Math.max(0, y - 1); dy <= Math.min(h - 1, y + 1); dy++) {
    for (let dx = Math.max(0, x - 1); dx <= Math.min(w - 1, x + 1); dx++) {
      const j = dy * w + dx;
      if (gone[j]) continue;
      r += px[j * 4];
      g += px[j * 4 + 1];
      b += px[j * 4 + 2];
      count++;
    }
  }
  return count === 0 ? [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]] : [r / count, g / count, b / count];
}
