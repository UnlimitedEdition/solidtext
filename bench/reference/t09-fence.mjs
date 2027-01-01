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
  const run = 1500 * (params.posts - 1);
  for (let i = 0; i < params.posts; i++) box(i * 1500 - 40, i * 1500 + 40, 0, 1200, -40, 40);
  for (const y of [300, 900]) box(0, run, y - 50, y + 50, 40, 80);
  return group;
}
