export function build(THREE, params) {
  const frames = params.frames ?? 7;
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b });

  const L = Math.hypot(3000, 2000);                 // rafter length, eave to ridge
  const rafterGeo = new THREE.BoxGeometry(L, 160, 60);
  const tieGeo = new THREE.BoxGeometry(6000, 160, 60);

  // Rafter from (3000, 0) to (0, 2000): midpoint (1500, 1000), direction (-3000, 2000)
  const phiRight = Math.atan2(2000, -3000);
  // Mirror rafter from (-3000, 0) to (0, 2000): midpoint (-1500, 1000), direction (3000, 2000)
  const phiLeft = Math.atan2(2000, 3000);

  for (let f = 0; f < frames; f++) {
    const z = 600 * f;

    const r1 = new THREE.Mesh(rafterGeo, mat);
    r1.position.set(1500, 1000, z);
    r1.rotation.z = phiRight;
    group.add(r1);

    const r2 = new THREE.Mesh(rafterGeo, mat);
    r2.position.set(-1500, 1000, z);
    r2.rotation.z = phiLeft;
    group.add(r2);

    const tie = new THREE.Mesh(tieGeo, mat);
    tie.position.set(0, 0, z);
    group.add(tie);
  }

  // Ridge beam: 60 wide (X), 200 high (Y), from Z = -30 to Z = 600*(frames-1) + 30
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(60, 200, 600 * (frames - 1) + 60), mat);
  ridge.position.set(0, 2000, 300 * (frames - 1));
  group.add(ridge);

  return group;
}
