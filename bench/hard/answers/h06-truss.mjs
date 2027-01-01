export function build(THREE, params) {
  const panels = params.panels ?? 6;
  const L = 1000 * panels;
  const group = new THREE.Group();
  const chordMat = new THREE.MeshStandardMaterial({ color: 0x6b4f2a });
  const postMat = new THREE.MeshStandardMaterial({ color: 0x6b4f2a });
  const diagMat = new THREE.MeshStandardMaterial({ color: 0x9aa4ad, metalness: 0.6, roughness: 0.4 });

  // Bottom chord: 80 x 80, centre line Y = 40
  const bottom = new THREE.Mesh(new THREE.BoxGeometry(L, 80, 80), chordMat);
  bottom.position.set(L / 2, 40, 0);
  group.add(bottom);

  // Top chord: 80 x 80, centre line Y = 1040
  const top = new THREE.Mesh(new THREE.BoxGeometry(L, 80, 80), chordMat);
  top.position.set(L / 2, 1040, 0);
  group.add(top);

  // Verticals: 60 x 60, from Y = 40 to Y = 1040, at every panel point
  for (let i = 0; i <= panels; i++) {
    const v = new THREE.Mesh(new THREE.BoxGeometry(60, 1000, 60), postMat);
    v.position.set(1000 * i, 540, 0);
    group.add(v);
  }

  // Diagonals: round bars of radius 25 in each panel
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < panels; i++) {
    const x0 = 1000 * i, x1 = 1000 * (i + 1);
    let A, B;
    if (i % 2 === 0) {
      A = new THREE.Vector3(x0, 40, 0);
      B = new THREE.Vector3(x1, 1040, 0);
    } else {
      A = new THREE.Vector3(x0, 1040, 0);
      B = new THREE.Vector3(x1, 40, 0);
    }
    const dir = B.clone().sub(A);
    const len = dir.length();
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(25, 25, len, 32), diagMat);
    bar.position.copy(A).add(B).multiplyScalar(0.5);
    bar.quaternion.setFromUnitVectors(up, dir.normalize());
    group.add(bar);
  }
  return group;
}
