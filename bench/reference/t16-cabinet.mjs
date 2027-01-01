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
  const h = params.width / 2;
  box(-h, -h + 18, 0, 720, -250, 250);
  box(h - 18, h, 0, 720, -250, 250);
  box(-h + 18, h - 18, 0, 18, -250, 250);
  box(-h + 18, h - 18, 702, 720, -250, 250);
  box(-h + 18, h - 18, 18, 702, -250, -244);
  if (params.width >= 500) box(-h, h, 0, 720, 250, 268);
  return group;
}
