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
  box(-400, -382, 0, 1800, -150, 150);
  box(382, 400, 0, 1800, -150, 150);
  for (let i = 0; i < params.shelves; i++) {
    const y = i * 1782 / (params.shelves - 1);
    box(-382, 382, y, y + 18, -150, 150);
  }
  return group;
}
