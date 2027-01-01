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
  for (let i = 0; i <= params.bays; i++) {
    const z = i * 4000;
    box(-4000, -3800, 0, 3000, z - 100, z + 100);
    box(3800, 4000, 0, 3000, z - 100, z + 100);
    box(-4000, 4000, 3000, 3300, z - 100, z + 100);
  }
  for (const x of [-3900, 3900]) box(x - 50, x + 50, 3300, 3400, 0, params.bays * 4000);
  return group;
}
