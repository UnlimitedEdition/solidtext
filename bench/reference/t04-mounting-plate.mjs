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
  const circle = (path, x, y, r) => { path.absarc(x, y, r, 0, Math.PI * 2, false); return path; };
  const extrude = (shape, depth) =>
    new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 32 });
  const W = params.width;
  const shape = new THREE.Shape();
  shape.moveTo(-W / 2, -60);
  shape.lineTo(W / 2, -60);
  shape.lineTo(W / 2, 60);
  shape.lineTo(-W / 2, 60);
  for (const x of [-1, 1]) for (const y of [-45, 45])
    shape.holes.push(circle(new THREE.Path(), x * (W / 2 - 15), y, 5));
  add(extrude(shape, 8).rotateX(-Math.PI / 2));
  return group;
}
