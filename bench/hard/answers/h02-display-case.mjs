export function build(THREE, params) {
  const shelves = params.shelves ?? 3;
  const group = new THREE.Group();
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x333333 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xbfe6ff, transparent: true, opacity: 0.25, roughness: 0.05,
  });

  const box = (mat, x0, x1, y0, y1, z0, z1) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    group.add(m);
    return m;
  };

  // solid base and top panel, full width and depth
  box(frameMat, -500, 500, 0, 100, -200, 200);
  box(frameMat, -500, 500, 1760, 1800, -200, 200);

  // four 30 x 30 corner posts, flush with the outer corners
  for (const x of [-485, 485]) {
    for (const z of [-185, 185]) {
      box(frameMat, x - 15, x + 15, 100, 1760, z - 15, z + 15);
    }
  }

  // glass back and both sides, between the posts
  box(glassMat, -470, 470, 100, 1760, -200, -194);
  box(glassMat, -500, -494, 100, 1760, -170, 170);
  box(glassMat, 494, 500, 100, 1760, -170, 170);

  // glass shelves, 8 mm thick, evenly spaced
  for (let k = 1; k <= shelves; k++) {
    const yc = 100 + (1660 * k) / (shelves + 1);
    box(glassMat, -494, 494, yc - 4, yc + 4, -194, 190);
  }
  return group;
}
