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
  const circle = (path, x, y, r) => { path.absarc(x, y, r, 0, Math.PI * 2, false); return path; };
  const extrude = (shape, depth) =>
    new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 32 });
  const ring = (outer, inner, depth) => {
    const shape = circle(new THREE.Shape(), 0, 0, outer);
    shape.holes.push(circle(new THREE.Path(), 0, 0, inner));
    add(extrude(shape, depth), 0, 0, -depth / 2);
  };
  ring(300, 270, 40);
  ring(50, 15, 60);
  for (let i = 0; i < params.spokes - 1; i++) {
    const a = i * Math.PI * 2 / params.spokes;
    rod(10, 240, 160 * Math.cos(a), 160 * Math.sin(a), 0).rotation.z = a - Math.PI / 2;
  }
  return group;
}
