export function build(THREE, params) {
  const rise = params.rise ?? 900;
  const R = 120;            // centre-line bend radius
  const ro = 30, ri = 27;   // outer and inner radius
  const M = 32;             // segments around the pipe
  const N = 16;             // segments per bend

  // Centre-line stations: position and unit tangent
  const st = [];
  const add = (x, y, z, tx, ty, tz) => {
    st.push({ p: new THREE.Vector3(x, y, z), t: new THREE.Vector3(tx, ty, tz).normalize() });
  };
  add(0, 0, 0, 0, 1, 0);
  // first bend: corner (0, rise, 0), arc centre (120, rise-120, 0), phi from pi to pi/2
  for (let i = 0; i <= N; i++) {
    const phi = Math.PI - (i * Math.PI / 2) / N;
    add(R + R * Math.cos(phi), rise - R + R * Math.sin(phi), 0, Math.sin(phi), -Math.cos(phi), 0);
  }
  // straight run to the second bend
  add(1200 - R, rise, 0, 1, 0, 0);
  // second bend: corner (1200, rise, 0), arc centre (1080, rise, 120), psi from -pi/2 to 0
  for (let i = 1; i <= N; i++) {
    const psi = -Math.PI / 2 + (i * Math.PI / 2) / N;
    add(1200 - R + R * Math.cos(psi), rise, R + R * Math.sin(psi), -Math.sin(psi), 0, Math.cos(psi));
  }
  add(1200, rise, 800, 0, 0, 1);

  // Parallel-transport frames
  const K = st.length;
  const fr = [];
  let Nv = new THREE.Vector3(1, 0, 0);
  for (let k = 0; k < K; k++) {
    const T = st[k].t;
    Nv = Nv.clone().addScaledVector(T, -Nv.dot(T)).normalize();
    const B = new THREE.Vector3().crossVectors(T, Nv);
    fr.push({ p: st[k].p, N: Nv.clone(), B });
  }

  const pos = [];
  const ring = (k, r, j) => {
    const a = (2 * Math.PI * j) / M;
    const c = Math.cos(a) * r, s = Math.sin(a) * r;
    const f = fr[k];
    return [
      f.p.x + c * f.N.x + s * f.B.x,
      f.p.y + c * f.N.y + s * f.B.y,
      f.p.z + c * f.N.z + s * f.B.z,
    ];
  };
  for (let k = 0; k < K; k++) for (let j = 0; j < M; j++) pos.push(...ring(k, ro, j));
  for (let k = 0; k < K; k++) for (let j = 0; j < M; j++) pos.push(...ring(k, ri, j));

  const O = (k, j) => k * M + (j % M);
  const I = (k, j) => K * M + k * M + (j % M);
  const idx = [];
  for (let k = 0; k < K - 1; k++) {
    for (let j = 0; j < M; j++) {
      // outer wall
      idx.push(O(k, j), O(k + 1, j + 1), O(k + 1, j));
      idx.push(O(k, j), O(k, j + 1), O(k + 1, j + 1));
      // inner bore wall (faces the axis)
      idx.push(I(k, j), I(k + 1, j), I(k + 1, j + 1));
      idx.push(I(k, j), I(k + 1, j + 1), I(k, j + 1));
    }
  }
  const e = K - 1;
  for (let j = 0; j < M; j++) {
    // end cap at the far end (+T)
    idx.push(O(e, j), I(e, j + 1), I(e, j));
    idx.push(O(e, j), O(e, j + 1), I(e, j + 1));
    // start cap at the origin (-T)
    idx.push(O(0, j), I(0, j), I(0, j + 1));
    idx.push(O(0, j), I(0, j + 1), O(0, j + 1));
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: 0x9aa4ad, metalness: 0.6, roughness: 0.4, side: THREE.DoubleSide });
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geo, mat));
  return group;
}
