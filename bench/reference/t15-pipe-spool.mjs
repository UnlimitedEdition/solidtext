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
  const H = params.length;
  const ring = (outer, depth, bolts) => {
    const shape = circle(new THREE.Shape(), 0, 0, outer);
    shape.holes.push(circle(new THREE.Path(), 0, 0, 51));
    for (let i = 0; i < bolts; i++)
      shape.holes.push(circle(new THREE.Path(), 90 * Math.cos(i * Math.PI / 4), 90 * Math.sin(i * Math.PI / 4), 9));
    return extrude(shape, depth).rotateX(-Math.PI / 2);
  };
  const flange = ring(110, 18, 8);
  add(flange);
  add(flange, 0, H - 18, 0);
  add(ring(57, H - 36, 0), 0, 18, 0);
  return group;
}
