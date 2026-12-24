// ============================================
// Birds, bats and other small things of the air
//
// They stand on the ground or hang over it with their wings half open, so the
// shape says what they are at the size of a tile.
// ============================================

import { ellipse, tube, type Path, type Pt } from '../pen';
import { fur } from '../parts/texture';
import { Clay, comb, far, horn, lightOf, lineOf, mix, shadeOf, type P3 } from './clay';
import { drawBeastHead, drawHorns, type Coat } from './heads';
import { featherWing, skinWing } from './wings';

export function drawBird(c: Clay): void {
  const { pen, front, k, at } = c;
  const hide = c.colour('hide', '#8a5f3c');
  const coat: Coat = {
    hide,
    belly: c.colour('belly', '#e9d9b8'),
    mark: c.colour('mark', shadeOf(hide, 0.45)),
    horn: c.colour('horn', '#e0a63a'),
    eyes: c.colour('eyes', '#e8b32c'),
  };
  const headHide = c.colour('head', hide);
  const wingColour = c.colour('wing', hide);
  const skin = c.part('wings', 'feather') === 'skin';
  const hover = c.part('pose', 'stand') === 'hover';
  const lift = hover ? 74 : 0;
  const reach = Number(c.part('span', '100')) / 100;
  const id = c.part('head', 'eagle');
  const headAt: P3 = front ? [52, 0, 158 + lift] : [34, 0, 154 + lift];
  const tailKind = c.part('tail', 'fan');

  const wing = (near: boolean) => c.winged(hover || c.pose.step !== null, () => wingAt(near));
  const wingAt = (near: boolean) => {
    const root = at([14, near ? 25 : -22, 118 + lift]);
    const left = near === front;
    const r = reach * k;
    const out: [number, number] = left ? [-122 * r, 22 * r] : [114 * r, -14 * r];
    const frame = {
      root: [root[0], root[1]] as const,
      out: (near ? out : [out[0], out[1] - 22 * r]) as [number, number],
      up: [left ? -16 * r : 18 * r, -96 * r] as const,
      far: !near,
    };
    if (skin) skinWing(pen, frame, wingColour, mix(hide, wingColour, 0.4));
    else featherWing(pen, frame, wingColour, c.colour('wingTip', shadeOf(wingColour, 0.4)));
  };

  const short = c.part('legs', 'long') === 'short';
  const leg = (side: 1 | -1) => {
    if (short || hover) return legAt(side);
    c.leg(side > 0 ? 0 : 0.5, [0, side * 18, 0], 54, () => legAt(side), side, 16);
  };
  const legAt = (side: 1 | -1) => {
    const s = side * 17;
    if (short) {
      // Little legs tucked up under the body.
      pen.solid(
        c.limb(
          [
            [-16, s, 70 + lift],
            [-26, s * 1.2, 52 + lift],
            [-22, s * 1.2, 44 + lift],
          ],
          [15, 9, 6]
        ),
        side < 0 ? far(hide) : hide,
        { shade: 1.6 }
      );
      const [x, y] = at([-22, s * 1.2, 44 + lift]);
      for (const d of [-6, 0, 6])
        horn(
          pen,
          [
            [x + d * 0.4 * k, y],
            [x + d * k, y + 7 * k],
            [x + d * 0.8 * k, y + 14 * k],
          ],
          5 * k,
          coat.horn
        );
      return;
    }
    const tone = side < 0 ? far(coat.horn) : coat.horn;
    const base = hover ? 26 + lift * 0.4 : 0;
    const foot: P3 = [4 - side * 5, s * 1.1, base + 3];
    pen.solid(
      c.limb(
        [[-4 - side * 4, s, 56 + lift * 0.82], [-8 - side * 4, s, 30 + base], foot],
        [13, 9, 8],
        'cut'
      ),
      tone,
      { shade: 1.6 }
    );
    const u = c.spot(foot, 1);
    for (const [dx, dy] of front
      ? [
          [-9, 10],
          [5, 12],
          [19, 6],
        ]
      : [
          [4, -8],
          [18, -7],
          [21, 4],
        ]) {
      pen.solid(
        tube(
          u.ps([
            [0, 0],
            [dx * 0.6, dy * 0.6 + (hover ? 3 : 0)],
            [dx, dy + (hover ? 8 : 0)],
          ]),
          [7 * k, 6 * k, 4 * k]
        ),
        tone,
        { shade: 1.2 }
      );
      horn(
        pen,
        u.ps([
          [dx * 0.9, dy * 0.9 + (hover ? 7 : 0)],
          [dx * 1.25, dy * 1.15 + (hover ? 11 : 1)],
          [dx * 1.35, dy * 1.4 + (hover ? 16 : 4)],
        ]),
        4.4 * k,
        shadeOf(coat.mark, 0.4)
      );
    }
  };

  const tail = () => c.wag(0.04, at([-30, 0, 76 + lift]), tailAt);
  const tailAt = () => {
    if (tailKind === 'none') return;
    const [x, y] = at([-40, 0, 74 + lift]);
    if (tailKind === 'lizard') {
      pen.solid(
        c.limb(
          [
            [-34, 0, 74 + lift],
            [-70, -8, 50],
            [-104, -4, 34],
            [-120, 26, 44],
          ],
          [32, 22, 13, 3]
        ),
        c.colour('tail', '#7d8a4a'),
        { shade: 5 }
      );
      return;
    }
    if (tailKind === 'whip') {
      pen.solid(
        c.limb(
          [
            [-26, 0, 78 + lift],
            [-62, 0, 60 + lift],
            [-96, 0, 70 + lift],
          ],
          [12, 8, 4]
        ),
        hide,
        { shade: 2 }
      );
      return;
    }
    const base = front ? 2.62 : 2.36;
    for (const d of [0.42, -0.42, 0.2, -0.2, 0]) {
      const a = base + d;
      const l = (tailKind === 'long' ? 78 : 56) * k * (1 - Math.abs(d) * 0.3);
      const [dx, dy] = [Math.cos(a), Math.sin(a)];
      pen.solid(
        tube(
          [
            [x, y],
            [x + dx * l * 0.55, y + dy * l * 0.55],
            [x + dx * l, y + dy * l],
          ],
          [13 * k, 18 * k, 12 * k]
        ),
        d === 0 ? wingColour : c.colour('wingTip', shadeOf(wingColour, 0.4)),
        { shade: 2.4, line: 1.2 }
      );
    }
  };

  const body = () => {
    const trunk = c.limb(
      [
        [-34, 0, 78 + lift],
        [-6, 0, 92 + lift],
        [20, 0, 112 + lift],
      ],
      [38, 64, 58]
    );
    const neck = c.limb([[16, 0, 114 + lift], [36, 0, 134 + lift], headAt], [54, 42, 38]);
    const thigh = (side: 1 | -1) => c.ball([-4 - side * 4, side * 16, 68 + lift], 18, 24);
    c.mass([trunk, neck, thigh(1)], hide, { shade: 8 });
    pen.withinAny([trunk, neck], (b) => {
      if (front) {
        b.fill(
          c.limb(
            [
              [36, 0, 140 + lift],
              [34, 4, 110 + lift],
              [14, 8, 80 + lift],
            ],
            [30, 50, 36]
          ),
          coat.belly,
          0.92
        );
        for (const [a, h] of [
          [34, 126],
          [26, 112],
          [40, 112],
          [18, 97],
          [32, 97],
          [12, 82],
          [24, 83],
        ]) {
          const [x, y] = at([a, 4, h + lift]);
          b.stroke(
            [
              [x - 5 * k, y - 3 * k],
              [x, y + 2 * k],
              [x + 5 * k, y - 3 * k],
            ],
            2 * k,
            coat.mark,
            0.6
          );
        }
      } else
        for (const [a, h] of [
          [14, 128],
          [2, 116],
          [18, 112],
          [-10, 104],
          [8, 98],
          [-20, 90],
          [-4, 86],
        ]) {
          const [x, y] = at([a, 6, h + lift]);
          b.stroke(
            [
              [x - 6 * k, y - 3 * k],
              [x, y + 3 * k],
              [x + 6 * k, y - 3 * k],
            ],
            2 * k,
            lineOf(hide),
            0.45
          );
        }
      if (skin) fur(b, trunk, hide, 6);
    });
    if (id === 'vulture') {
      const [x, y] = at([26, 0, 134 + lift]);
      pen.solid(
        comb(
          [
            [-22, 2],
            [-12, 8],
            [0, 11],
            [12, 10],
            [22, 5],
          ].map(([dx, dy]) => [x + dx * k, y + dy * k] as [number, number]),
          [15 * k, 11 * k],
          [-0.1, 1],
          10
        ),
        coat.belly,
        { shade: 3 }
      );
    }
  };

  const head = () => {
    const [x, y] = at(headAt);
    const u = (Number(c.part('headSize', '90')) / 100) * k;
    const horns = c.part('horns', 'none');
    drawHorns(pen, front, horns, coat.horn, x, y, u, false);
    if (c.part('crest', 'none') === 'comb') {
      const s = c.spot(headAt, u / k);
      pen.solid(
        s.ps(
          front
            ? [
                [14, -20],
                [17, -34],
                [8, -33],
                [4, -43],
                [-4, -35],
                [-14, -41],
                [-15, -30],
                [-27, -32],
                [-22, -17],
              ]
            : [
                [12, -22],
                [10, -36],
                [2, -33],
                [-6, -43],
                [-10, -32],
                [-22, -34],
                [-18, -18],
              ]
        ),
        '#c0343f',
        { shade: 3 }
      );
    }
    drawBeastHead(
      pen,
      front,
      id,
      { ...coat, hide: headHide, belly: c.colour('face', coat.belly) },
      x,
      y,
      u
    );
    if (c.part('crest', 'none') === 'comb' && front)
      pen.solid(
        c.spot(headAt, u / k).ps([
          [18, 14],
          [26, 20],
          [24, 34],
          [16, 36],
          [12, 24],
        ]),
        '#c0343f',
        { shade: 2 }
      );
    if (c.part('crest', 'none') === 'blade')
      horn(
        pen,
        c.spot(headAt, u / k).ps(
          front
            ? [
                [-2, -16],
                [-26, -30],
                [-58, -40],
              ]
            : [
                [-2, -14],
                [-24, -24],
                [-52, -28],
              ]
        ),
        17 * u,
        coat.mark
      );
    drawHorns(pen, front, horns, coat.horn, x, y, u, true);
  };

  wing(false);
  if (front) {
    tail();
    leg(-1);
    if (hover) wing(true);
    body();
    leg(1);
    if (!hover) wing(true);
    head();
  } else {
    leg(-1);
    leg(1);
    body();
    head();
    wing(true);
    tail();
  }
}

/** A blood drinker: a round furred body, four hooked legs, skin wings and a needle for a mouth. */
export function drawStirge(c: Clay): void {
  const { pen, front, k, at } = c;
  const hide = c.colour('hide', '#8a4a3c');
  const up = 104;
  const wing = (near: boolean) => c.winged(true, () => wingAt(near));
  const wingAt = (near: boolean) => {
    const root = at([-4, near ? 18 : -16, up + 22]);
    const left = near === front;
    for (const [w, h, l] of [
      [104, 70, 14],
      [82, 20, 26],
    ])
      skinWing(
        pen,
        {
          root: [root[0], root[1]],
          out: [(left ? -w : w) * k, l * (left ? 1 : -0.4) * k],
          up: [(left ? -10 : 10) * k, -h * k],
          far: !near,
        },
        c.colour('wing', '#c9826a'),
        hide
      );
  };
  const leg = (side: 1 | -1) => c.wag(0.12, at([0, side * 14, up - 14]), () => legAt(side), 0.3);
  const legAt = (side: 1 | -1) => {
    for (const a of [-14, 14])
      c.mass(
        [
          c.limb(
            [
              [a, side * 14, up - 14],
              [a - 5, side * 32, up - 30],
              [a + 5, side * 30, up - 58],
            ],
            [9, 7, 2.4]
          ),
        ],
        side < 0 ? far(hide) : hide,
        { shade: 1.4 }
      );
  };
  const body = () => {
    const bulb = c.limb(
      [
        [-32, 0, up - 6],
        [0, 0, up + 2],
        [28, 0, up + 10],
      ],
      [34, 54, 36]
    );
    c.solid(bulb, hide, { shade: 8, inside: (b) => fur(b, bulb, hide, 3) });
  };
  const head = () => {
    const u = c.spot([36, 0, up + 14], 1);
    horn(
      pen,
      u.ps(
        front
          ? [
              [12, 6],
              [36, 26],
              [54, 54],
            ]
          : [
              [12, -4],
              [38, -8],
              [58, 8],
            ]
      ),
      11 * k,
      c.colour('horn', '#f0d9a8'),
      3
    );
    pen.solid(u.ps(ellipse(0, 0, 21, 19)), hide, { shade: 5 });
    if (!front) return;
    for (const [x, r] of [
      [-3, 8],
      [13, 6.4],
    ]) {
      pen.solid(u.ps(ellipse(x, -3, r, r * 1.05)), c.colour('eyes', '#f0c63c'), {
        shade: 1.6,
        light: 0.9,
      });
      pen.flat(u.ps(ellipse(x + 1.4, -2, r * 0.42, r * 0.6)), '#180f1c');
    }
  };
  wing(false);
  leg(-1);
  if (front) {
    body();
    leg(1);
    wing(true);
    head();
  } else {
    head();
    body();
    leg(1);
    wing(true);
  }
}

/** A cloak of flesh with a tail, or one with arms round its mouth: things that drop from ceilings. */
export function drawManta(c: Clay): void {
  const { pen, front, k, ox, oy } = c;
  const hide = c.colour('hide', '#4a3f52');
  const belly = c.colour('belly', '#b9a59a');
  const p = (x: number, y: number, corner?: 1): Pt =>
    corner ? [ox + x * k, oy + y * k, corner] : [ox + x * k, oy + y * k];
  const m = (points: Path): Path => points.map(([x, y, corner]) => p(x, y, corner));
  const tail = m([
    [-6, -74],
    [-30, -40],
    [-58, -28],
    [-86, -44],
    [-100, -74],
  ]);
  const drawTail = () => {
  pen.solid(tube(tail, [24 * k, 15 * k, 10 * k, 7 * k, 4 * k]), hide, { shade: 3 });
  horn(
    pen,
    m([
      [-100, -72],
      [-106, -90],
      [-98, -104],
    ]),
    9 * k,
    c.colour('horn', '#e4d6b8')
  );
  };
  c.wag(0.09, p(-6, -74), drawTail);
  const cloak = m([
    [-14, -248],
    [20, -252],
    [44, -232],
    [86, -222],
    [138, -238, 1],
    [122, -190],
    [128, -150, 1],
    [92, -138],
    [66, -84],
    [48, -96, 1],
    [24, -58],
    [2, -78, 1],
    [-24, -54],
    [-46, -92, 1],
    [-74, -82],
    [-92, -132],
    [-134, -136, 1],
    [-120, -184],
    [-142, -232, 1],
    [-86, -220],
    [-42, -232],
  ]);
  pen.solid(cloak, front ? belly : hide, { shade: 10 });
  if (front) {
    const rim = m([
      [-14, -246],
      [20, -250],
      [44, -230],
      [86, -220],
      [136, -236, 1],
      [112, -204],
      [60, -196],
      [4, -206],
      [-58, -196],
      [-110, -200],
      [-140, -230, 1],
      [-86, -218],
      [-42, -230],
    ]);
    pen.within(cloak, (b) => {
      b.fill(rim, hide);
      for (const x of [-92, -58, -24, 18, 56, 94])
        b.stroke(
          m([
            [x * 0.5, -196],
            [x * 0.86, -150],
            [x * 0.9, -90],
          ]),
          4 * k,
          shadeOf(belly, 0.45),
          0.5
        );
    });
    for (const [x, w] of [
      [-14, 10],
      [24, 8],
    ]) {
      const [ex, ey] = p(x, -216);
      pen.flat(ellipse(ex, ey, w * 2 * k, 13 * k), '#e0402e', 0.3);
      pen.solid(
        m([
          [x - w, -216],
          [x, -224 + (x < 0 ? 3 : 0)],
          [x + w, -215],
          [x, -208],
        ]),
        '#f0604a',
        { shade: 0 }
      );
    }
    pen.solid(
      m([
        [-24, -186],
        [6, -180],
        [36, -187],
        [28, -160],
        [6, -150],
        [-16, -160],
      ]),
      '#5a1f2e',
      { shade: 0 }
    );
    for (const [x, d] of [
      [-16, 12],
      [-5, 14],
      [7, 15],
      [19, 13],
      [29, 10],
    ])
      pen.solid(
        m([
          [x - 4, -183, 1],
          [x + 4, -183, 1],
          [x, -183 + d, 1],
        ]),
        '#fff6e2',
        { shade: 0, line: 1 }
      );
  } else
    pen.within(cloak, (b) => {
      for (const [x, y] of [
        [-40, -190],
        [40, -196],
        [0, -160],
        [-62, -150],
        [66, -152],
      ])
        b.fill(
          m([
            [x - 12, y],
            [x, y - 12],
            [x + 12, y],
            [x, y + 15],
          ]),
          c.colour('mark', '#6b5a72'),
          0.7
        );
      b.stroke(
        m([
          [2, -246],
          [0, -170],
          [-2, -80],
        ]),
        5 * k,
        lineOf(hide),
        0.6
      );
      b.fill(m(ellipse(-20, -228, 40, 9)), lightOf(hide, 0.4), 0.5);
    });
}
