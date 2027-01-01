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
  box(-L / 2, L / 2, 860, 900, -350, 350);
  const xs = [-L / 2 + 30, L / 2 - 30];
  if (L > 3000) xs.push(0);
  for (const x of xs) for (const z of [-320, 320])
    add(new THREE.BoxGeometry(60, 860, 60), x, 430, z);
  return group;
}
