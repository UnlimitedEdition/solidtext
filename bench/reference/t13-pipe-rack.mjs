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
  box(-600, -540, 0, 1000, -30, 30);
  box(540, 600, 0, 1000, -30, 30);
  box(-600, 600, 1000, 1060, -30, 30);
  const shape = circle(new THREE.Shape(), 0, 0, 50);
  shape.holes.push(circle(new THREE.Path(), 0, 0, 42));
  const pipe = extrude(shape, 800);
  for (let i = 0; i < params.pipes; i++)
    add(pipe, (i - (params.pipes - 1) / 2) * 180, 1110, -400);
  return group;
}
