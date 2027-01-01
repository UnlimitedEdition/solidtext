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
  const rod = (r, h, x, y, z) => add(new THREE.CylinderGeometry(r, r, h, 64), x, y, z);
  const H = params.height;
  rod(180, 40, 0, H - 20, 0);
  for (const x of [-100, 100]) for (const z of [-100, 100]) rod(20, H - 40, x, (H - 40) / 2, z);
  return group;
}
