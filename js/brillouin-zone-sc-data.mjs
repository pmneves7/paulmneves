// Setyawan–Curtarolo special-point recipes and lattice transformations.
// Derived from ASE 3.29.0, ase/lattice and ase/geometry/bravais_type_engine.py.
// SPDX-License-Identifier: LGPL-2.1-or-later
// See brillouin-zone.LICENSE.txt.

const radians = Math.PI / 180;

export const basisChanges = {
  CUB: [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  ],
  FCC: [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  ],
  BCC: [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  ],
  TET: [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
  ],
  BCT: [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
    [[0, 1, 1], [1, 0, 1], [0, 0, -1]],
    [[0, 0, 1], [1, 1, 1], [-1, 0, -1]],
    [[0, 1, 0], [1, -1, 0], [0, 0, -1]],
  ],
  HEX: [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
  ],
  RHL: [
    [[0, -1, 1], [0, 0, 1], [-1, 0, 1]],
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    [[0, -1, 0], [0, 0, -1], [1, 1, 1]],
  ],
  ORC: [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  ],
  ORCF: [
    [[0, -1, -1], [0, 0, -1], [1, 0, 0]],
    [[-1, 1, 1], [0, 0, 1], [0, 1, 0]],
  ],
  ORCI: [
    [[0, 0, -1], [0, -1, 0], [-1, 0, 0]],
    [[0, 0, 1], [-1, 1, 0], [0, -1, 0]],
    [[0, 1, 1], [1, 0, 1], [0, 0, -1]],
    [[-1, -1, -1], [0, 0, -1], [1, 0, 1]],
  ],
  ORCC: [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    [[0, 0, -1], [1, 0, 1], [0, -1, 0]],
    [[0, 1, 0], [-1, -1, 0], [0, 0, 1]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
    [[0, 0, 1], [0, -1, -1], [1, 0, 0]],
  ],
  MCL: [
    [[0, 0, 1], [0, -1, 0], [1, -1, 0]],
    [[-1, 0, 0], [0, 1, 0], [0, 0, -1]],
    [[0, 0, -1], [1, 0, 0], [1, -1, 0]],
    [[0, -1, 0], [0, 0, 1], [-1, 0, 1]],
    [[0, 1, 0], [-1, 0, 0], [-1, 0, 1]],
    [[-1, 0, 0], [0, 1, 0], [0, 1, -1]],
    [[0, 1, 0], [0, 0, -1], [-1, 0, -1]],
    [[0, 0, 1], [1, 0, 0], [1, 1, 0]],
    [[0, 1, 0], [-1, 0, 0], [0, 0, 1]],
    [[0, 0, -1], [0, 1, 0], [1, 1, 0]],
    [[1, 0, 0], [0, 1, 0], [0, 1, 1]],
    [[0, -1, 0], [-1, 0, 0], [-1, 0, -1]],
    [[-1, 0, 0], [0, 0, 1], [0, 1, 1]],
    [[1, 0, 0], [0, 0, -1], [0, 1, -1]],
    [[0, 0, -1], [1, 0, 0], [0, -1, 0]],
  ],
  MCLC: [
    [[0, 1, 0], [1, -1, 0], [1, 0, -1]],
    [[0, 0, 1], [0, 1, -1], [-1, 1, 0]],
    [[0, -1, 0], [-1, -1, 0], [-1, -2, -1]],
    [[0, 1, 0], [1, 1, 0], [0, 0, -1]],
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    [[-1, -1, 0], [0, -1, 0], [-1, -2, 1]],
    [[0, 0, -1], [0, -1, 1], [-1, -1, 0]],
    [[0, -1, 0], [0, 0, -1], [1, -1, -1]],
    [[0, 0, 1], [1, 0, -1], [0, 1, 0]],
    [[0, 1, 0], [0, 0, 1], [1, 1, 1]],
    [[0, -1, 0], [-1, 0, 0], [-1, -1, -1]],
    [[0, -1, 0], [-1, 1, 0], [0, 0, -1]],
    [[0, -1, 0], [-1, 1, 0], [-1, 0, -1]],
    [[1, 0, 0], [0, -1, 0], [0, -1, -1]],
    [[-1, 0, 0], [0, -1, 0], [-1, -1, 1]],
    [[1, 1, 0], [0, 1, 0], [1, 2, 1]],
    [[0, 0, 1], [1, 0, -1], [1, 1, 0]],
    [[0, -1, 0], [1, 0, 0], [1, 0, 1]],
    [[-1, 1, 0], [0, 1, 0], [0, 1, -1]],
    [[1, 0, 0], [0, 1, 0], [1, 1, 1]],
    [[-1, 0, -1], [0, 0, -1], [-1, -1, -2]],
    [[0, 0, -1], [0, -1, -1], [-1, -1, -2]],
    [[0, 0, -1], [-1, 0, 1], [-1, 1, 0]],
    [[0, 1, 0], [1, 1, 0], [1, 2, -1]],
    [[-1, 0, 0], [0, -1, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 1], [1, 1, 2]],
    [[0, 1, 0], [-1, 1, 0], [-1, 1, 1]],
  ],
  TRI: [
    [[0, -1, 0], [-1, 0, 0], [0, 0, -1]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
    [[0, 0, -1], [-1, -1, 0], [-1, 0, 0]],
    [[0, 0, 1], [0, 1, 0], [-1, 0, 0]],
    [[1, -1, 0], [1, 0, -1], [1, 0, 0]],
    [[1, 1, 0], [0, 0, 1], [1, 0, 0]],
    [[0, 0, -1], [0, -1, 0], [-1, 0, 0]],
    [[-1, 0, 0], [0, 0, -1], [-1, -1, 0]],
    [[0, 0, 1], [1, 0, 0], [1, 1, 0]],
    [[1, 0, -1], [1, 0, 0], [1, -1, 0]],
    [[-1, 0, 0], [0, 1, -1], [0, 0, -1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
    [[-1, 0, 1], [-1, 1, 0], [-1, 0, 0]],
    [[-1, 0, 0], [0, 0, -1], [0, -1, 0]],
    [[0, -1, 0], [0, 0, -1], [1, 0, 0]],
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    [[0, 1, -1], [-1, 1, 0], [0, 1, 0]],
    [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
    [[-1, 0, 0], [-1, 0, 1], [-1, 1, 0]],
  ],
};

export const paths = {
  CUB: {
    sections: ["G X M G R X", "M R"],
    points: {"G": [0, 0, 0], "M": [0.5, 0.5, 0.0], "R": [0.5, 0.5, 0.5], "X": [0.0, 0.5, 0.0]}
  },
  FCC: {
    sections: ["G X W K G L U W L K", "U X"],
    points: {"G": [0, 0, 0], "K": [0.375, 0.375, 0.75], "L": [0.5, 0.5, 0.5], "U": [0.625, 0.25, 0.625], "W": [0.5, 0.25, 0.75], "X": [0.5, 0.0, 0.5]}
  },
  BCC: {
    sections: ["G H N G P H", "P N"],
    points: {"G": [0, 0, 0], "H": [0.5, -0.5, 0.5], "P": [0.25, 0.25, 0.25], "N": [0.0, 0.0, 0.5]}
  },
  TET: {
    sections: ["G X M G Z R A Z", "X R", "M A"],
    points: {"G": [0, 0, 0], "A": [0.5, 0.5, 0.5], "M": [0.5, 0.5, 0.0], "R": [0.0, 0.5, 0.5], "X": [0.0, 0.5, 0.0], "Z": [0.0, 0.0, 0.5]}
  },
  BCT1: {
    sections: ["G X M G Z P N Z1 M", "X P"],
    labels: "GMNPXZZ1"
  },
  BCT2: {
    sections: ["G X Y S G Z S1 N P Y1 Z", "X P"],
    labels: "GNPSS1XYY1Z"
  },
  HEX: {
    sections: ["G M K G A L H A", "L M", "K H"],
    points: {"G": [0, 0, 0], "A": [0.0, 0.0, 0.5], "H": [0.3333333333333333, 0.3333333333333333, 0.5], "K": [0.3333333333333333, 0.3333333333333333, 0.0], "L": [0.5, 0.0, 0.5], "M": [0.5, 0.0, 0.0]}
  },
  RHL1: {
    sections: ["G L B1", "B Z G X", "Q F P1 Z", "L P"],
    labels: "GBB1FLL1PP1P2QXZ"
  },
  RHL2: {
    sections: ["G P Z Q G F P1 Q1 L Z"],
    labels: "GFLPP1QQ1Z"
  },
  ORC: {
    sections: ["G X S Y G Z U R T Z", "Y T", "U X", "S R"],
    points: {"G": [0, 0, 0], "R": [0.5, 0.5, 0.5], "S": [0.5, 0.5, 0.0], "T": [0.0, 0.5, 0.5], "U": [0.5, 0.0, 0.5], "X": [0.5, 0.0, 0.0], "Y": [0.0, 0.5, 0.0], "Z": [0.0, 0.0, 0.5]}
  },
  ORCF1: {
    sections: ["G Y T Z G X A1 Y", "T X1", "X A Z", "L G"],
    labels: "GAA1LTXX1YZ"
  },
  ORCF2: {
    sections: ["G Y C D X G Z D1 H C", "C1 Z", "X H1", "H Y", "L G"],
    labels: "GCC1DD1LHH1XYZ"
  },
  ORCF3: {
    sections: ["G Y T Z G X A1 Y", "X A Z", "L G"],
    labels: "GAA1LTXX1YZ"
  },
  ORCI: {
    sections: ["G X L T W R X1 Z G Y S W", "L1 Y", "Y1 Z"],
    labels: "GLL1L2RSTWXX1YY1Z"
  },
  ORCC: {
    sections: ["G X S R A Z G Y X1 A1 T Y", "Z T"],
    labels: "GAA1RSTXX1YZ"
  },
  MCL: {
    sections: ["G Y H C E M1 A X H1", "M D Z", "Y D"],
    labels: "GACDD1EHH1H2MM1M2XYY1Z"
  },
  MCLC1: {
    sections: ["G Y F L I", "I1 Z F1", "Y X1", "X G N", "M G"],
    labels: "GNN1FF1F2F3II1LMXX1X2YY1Z"
  },
  MCLC2: {
    sections: ["G Y F L I", "I1 Z F1", "N G M"],
    labels: "GNN1FF1F2F3II1LMXX1X2YY1Z"
  },
  MCLC3: {
    sections: ["G Y F H Z I F1", "H1 Y1 X G N", "M G"],
    labels: "GFF1F2HH1H2IMNN1XYY1Y2Y3Z"
  },
  MCLC4: {
    sections: ["G Y F H Z I", "H1 Y1 X G N", "M G"],
    labels: "GFF1F2HH1H2IMNN1XYY1Y2Y3Z"
  },
  MCLC5: {
    sections: ["G Y F L I", "I1 Z H F1", "H1 Y1 X G N", "M G"],
    labels: "GFF1F2HH1H2II1LMNN1XYY1Y2Y3Z"
  },
  TRI1a: {
    sections: ["X G Y", "L G Z", "N G M", "R G"],
    labels: "GLMNRXYZ"
  },
  TRI2a: {
    sections: ["X G Y", "L G Z", "N G M", "R G"],
    labels: "GLMNRXYZ"
  },
  TRI1b: {
    sections: ["X G Y", "L G Z", "N G M", "R G"],
    labels: "GLMNRXYZ"
  },
  TRI2b: {
    sections: ["X G Y", "L G Z", "N G M", "R G"],
    labels: "GLMNRXYZ"
  },
};

export const pointFunctions = {
  BCT({ a, c, variant }) {
    let points;
    const a2 = a * a;
    const c2 = c * c;
    if (variant === "BCT1") {
      const eta = 0.25 * (1 + (c2 / a2));
      points = [
        [0, 0, 0],
        [-0.5, 0.5, 0.5],
        [0, 0.5, 0],
        [0.25, 0.25, 0.25],
        [0, 0, 0.5],
        [eta, eta, -eta],
        [-eta, (1 - eta), eta],
      ];
    } else {
      const eta = 0.25 * (1 + (a2 / c2));
      const zeta = (0.5 * a2) / c2;
      points = [
        [0, 0, 0],
        [0, 0.5, 0],
        [0.25, 0.25, 0.25],
        [-eta, eta, eta],
        [eta, (1 - eta), -eta],
        [0, 0, 0.5],
        [-zeta, zeta, 0.5],
        [0.5, 0.5, -zeta],
        [0.5, 0.5, -0.5],
      ];
    }
    return points;
  },
  RHL({ alpha, variant }) {
    let points;
    if (variant === "RHL1") {
      const cosa = Math.cos((alpha * radians));
      const eta = (1 + (4 * cosa)) / (2 + (4 * cosa));
      const nu = 0.75 - (0.5 * eta);
      points = [
        [0, 0, 0],
        [eta, 0.5, (1 - eta)],
        [0.5, (1 - eta), (eta - 1)],
        [0.5, 0.5, 0],
        [0.5, 0, 0],
        [0, 0, -0.5],
        [eta, nu, nu],
        [(1 - nu), (1 - nu), (1 - eta)],
        [nu, nu, (eta - 1)],
        [(1 - nu), nu, 0],
        [nu, 0, -nu],
        [0.5, 0.5, 0.5],
      ];
    } else {
      const eta = 1 / (2 * (Math.tan(((alpha * radians) / 2)) ** 2));
      const nu = 0.75 - (0.5 * eta);
      points = [
        [0, 0, 0],
        [0.5, -0.5, 0],
        [0.5, 0, 0],
        [(1 - nu), -nu, (1 - nu)],
        [nu, (nu - 1), (nu - 1)],
        [eta, eta, eta],
        [(1 - eta), -eta, -eta],
        [0.5, -0.5, 0.5],
      ];
    }
    return points;
  },
  ORCF({ a, b, c, variant }) {
    let points;
    const a2 = a * a;
    const b2 = b * b;
    const c2 = c * c;
    const xminus = 0.25 * ((1 + (a2 / b2)) - (a2 / c2));
    const xplus = 0.25 * ((1 + (a2 / b2)) + (a2 / c2));
    if (variant === "ORCF1" || variant === "ORCF3") {
      const zeta = xminus;
      const eta = xplus;
      points = [
        [0, 0, 0],
        [0.5, (0.5 + zeta), zeta],
        [0.5, (0.5 - zeta), (1 - zeta)],
        [0.5, 0.5, 0.5],
        [1.0, 0.5, 0.5],
        [0, eta, eta],
        [1.0, (1 - eta), (1 - eta)],
        [0.5, 0, 0.5],
        [0.5, 0.5, 0],
      ];
    } else {
      const phi = 0.25 * ((1 + (c2 / b2)) - (c2 / a2));
      const delta = 0.25 * ((1 + (b2 / a2)) - (b2 / c2));
      const eta = xminus;
      points = [
        [0, 0, 0],
        [0.5, (0.5 - eta), (1 - eta)],
        [0.5, (0.5 + eta), eta],
        [(0.5 - delta), 0.5, (1 - delta)],
        [(0.5 + delta), 0.5, delta],
        [0.5, 0.5, 0.5],
        [(1 - phi), (0.5 - phi), 0.5],
        [phi, (0.5 + phi), 0.5],
        [0, 0.5, 0.5],
        [0.5, 0, 0.5],
        [0.5, 0.5, 0],
      ];
    }
    return points;
  },
  ORCI({ a, b, c }) {
    let points;
    const a2 = a ** 2;
    const b2 = b ** 2;
    const c2 = c ** 2;
    const zeta = 0.25 * (1 + (a2 / c2));
    const eta = 0.25 * (1 + (b2 / c2));
    const delta = (0.25 * (b2 - a2)) / c2;
    const mu = (0.25 * (a2 + b2)) / c2;
    points = [
      [0, 0, 0],
      [-mu, mu, (0.5 - delta)],
      [mu, -mu, (0.5 + delta)],
      [(0.5 - delta), (0.5 + delta), -mu],
      [0, 0.5, 0],
      [0.5, 0, 0],
      [0, 0, 0.5],
      [0.25, 0.25, 0.25],
      [-zeta, zeta, zeta],
      [zeta, (1 - zeta), -zeta],
      [eta, -eta, eta],
      [(1 - eta), eta, -eta],
      [0.5, 0.5, -0.5],
    ];
    return points;
  },
  ORCC({ a, b }) {
    let points;
    const zeta = 0.25 * (1 + ((a * a) / (b * b)));
    points = [
      [0, 0, 0],
      [zeta, zeta, 0.5],
      [-zeta, (1 - zeta), 0.5],
      [0, 0.5, 0.5],
      [0, 0.5, 0],
      [-0.5, 0.5, 0.5],
      [zeta, zeta, 0],
      [-zeta, (1 - zeta), 0],
      [-0.5, 0.5, 0],
      [0, 0, 0.5],
    ];
    return points;
  },
  MCL({ b, c, alpha }) {
    let points;
    const cosa = Math.cos((alpha * radians));
    const eta = (1 - ((b * cosa) / c)) / (2 * (Math.sin((alpha * radians)) ** 2));
    const nu = 0.5 - (((eta * c) * cosa) / b);
    points = [
      [0, 0, 0],
      [0.5, 0.5, 0],
      [0, 0.5, 0.5],
      [0.5, 0, 0.5],
      [0.5, 0, -0.5],
      [0.5, 0.5, 0.5],
      [0, eta, (1 - nu)],
      [0, (1 - eta), nu],
      [0, eta, -nu],
      [0.5, eta, (1 - nu)],
      [0.5, (1 - eta), nu],
      [0.5, eta, -nu],
      [0, 0.5, 0],
      [0, 0, 0.5],
      [0, 0, -0.5],
      [0.5, 0, 0],
    ];
    return points;
  },
  MCLC({ a, b, c, alpha, variant }) {
    let points;
    const a2 = a * a;
    const b2 = b * b;
    const cosa = Math.cos((alpha * radians));
    const sina = Math.sin((alpha * radians));
    const sina2 = sina ** 2;
    if (variant === "MCLC1" || variant === "MCLC2") {
      const zeta = (2 - ((b * cosa) / c)) / (4 * sina2);
      const eta = 0.5 + ((((2 * zeta) * c) * cosa) / b);
      const psi = 0.75 - (a2 / (((4 * b2) * sina) * sina));
      const phi = psi + ((((0.75 - psi) * b) * cosa) / c);
      points = [
        [0, 0, 0],
        [0.5, 0, 0],
        [0, -0.5, 0],
        [(1 - zeta), (1 - zeta), (1 - eta)],
        [zeta, zeta, eta],
        [-zeta, -zeta, (1 - eta)],
        [(1 - zeta), -zeta, (1 - eta)],
        [phi, (1 - phi), 0.5],
        [(1 - phi), (phi - 1), 0.5],
        [0.5, 0.5, 0.5],
        [0.5, 0, 0.5],
        [(1 - psi), (psi - 1), 0],
        [psi, (1 - psi), 0],
        [(psi - 1), -psi, 0],
        [0.5, 0.5, 0],
        [-0.5, -0.5, 0],
        [0, 0, 0.5],
      ];
    } else {
      if (variant === "MCLC3" || variant === "MCLC4") {
        const mu = 0.25 * (1 + (b2 / a2));
        const delta = ((b * c) * cosa) / (2 * a2);
        const zeta = (mu - 0.25) + ((1 - ((b * cosa) / c)) / (4 * sina2));
        const eta = 0.5 + ((((2 * zeta) * c) * cosa) / b);
        const phi = (1 + zeta) - (2 * mu);
        const psi = eta - (2 * delta);
        points = [
          [0, 0, 0],
          [(1 - phi), (1 - phi), (1 - psi)],
          [phi, (phi - 1), psi],
          [(1 - phi), -phi, (1 - psi)],
          [zeta, zeta, eta],
          [(1 - zeta), -zeta, (1 - eta)],
          [-zeta, -zeta, (1 - eta)],
          [0.5, -0.5, 0.5],
          [0.5, 0, 0.5],
          [0.5, 0, 0],
          [0, -0.5, 0],
          [0.5, -0.5, 0],
          [mu, mu, delta],
          [(1 - mu), -mu, -delta],
          [-mu, -mu, -delta],
          [mu, (mu - 1), delta],
          [0, 0, 0.5],
        ];
      } else {
        if (variant === "MCLC5") {
          const zeta = 0.25 * ((b2 / a2) + ((1 - ((b * cosa) / c)) / sina2));
          const eta = 0.5 + ((((2 * zeta) * c) * cosa) / b);
          const mu = ((0.5 * eta) + (b2 / (4 * a2))) - (((b * c) * cosa) / (2 * a2));
          const nu = (2 * mu) - zeta;
          const omega = ((((4 * nu) - 1) - ((b2 * sina2) / a2)) * c) / ((2 * b) * cosa);
          const delta = ((((zeta * c) * cosa) / b) + (omega / 2)) - 0.25;
          const rho = 1 - ((zeta * a2) / b2);
          points = [
            [0, 0, 0],
            [nu, nu, omega],
            [(1 - nu), (1 - nu), (1 - omega)],
            [nu, (nu - 1), omega],
            [zeta, zeta, eta],
            [(1 - zeta), -zeta, (1 - eta)],
            [-zeta, -zeta, (1 - eta)],
            [rho, (1 - rho), 0.5],
            [(1 - rho), (rho - 1), 0.5],
            [0.5, 0.5, 0.5],
            [0.5, 0, 0.5],
            [0.5, 0, 0],
            [0, -0.5, 0],
            [0.5, -0.5, 0],
            [mu, mu, delta],
            [(1 - mu), -mu, -delta],
            [-mu, -mu, -delta],
            [mu, (mu - 1), delta],
            [0, 0, 0.5],
          ];
        }
      }
    }
    return points;
  },
  TRI({ variant }) {
    let points;
    if (variant === "TRI1a" || variant === "TRI2a") {
      points = [
        [0, 0, 0],
        [0.5, 0.5, 0],
        [0, 0.5, 0.5],
        [0.5, 0, 0.5],
        [0.5, 0.5, 0.5],
        [0.5, 0, 0],
        [0, 0.5, 0],
        [0, 0, 0.5],
      ];
    } else {
      points = [
        [0, 0, 0],
        [0.5, -0.5, 0],
        [0, 0, 0.5],
        [-0.5, -0.5, 0.5],
        [0, -0.5, 0.5],
        [0, -0.5, 0],
        [0.5, 0, 0],
        [-0.5, 0, 0.5],
      ];
    }
    return points;
  },
};
