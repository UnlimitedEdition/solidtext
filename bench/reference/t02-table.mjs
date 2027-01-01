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
  const L = params.length;
  box(-L / 2, L / 2, 720, 750, -350, 350);
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    add(new THREE.BoxGeometry(50, 720, 50), sx * (L / 2 - 65), 360, sz * 285);
  return group;
}
