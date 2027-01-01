export function build(THREE, params) {
  const group = new THREE.Group();
  const add = (g, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(g);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  const box = (x0, x1, y0, y1, z0, z1) =>
    add(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const H = params.height;
  box(-750, 750, H - 40, H, -500, 500);
  for (const x of [-720, 720]) for (const z of [-470, 470])
    add(new THREE.BoxGeometry(60, H - 40, 60), x, (H - 40) / 2, z);
  if (H >= 1000) {
    for (const x of [-730, 0, 730]) box(x - 20, x + 20, H, H + 1000, -500, -460);
    box(-750, 750, H + 1000, H + 1040, -500, -460);
  }
  return group;
}
