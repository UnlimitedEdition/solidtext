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
  const W = params.width, z = W / 2 - 20;
  const plate = (x0, x1, holeX) => {
    const shape = new THREE.Shape();
    shape.moveTo(x0, -W / 2);
    shape.lineTo(x1, -W / 2);
    shape.lineTo(x1, W / 2);
    shape.lineTo(x0, W / 2);
    for (const y of [-z, z]) shape.holes.push(circle(new THREE.Path(), holeX, y, 4.5));
    return extrude(shape, 8);
  };
  add(plate(0, 100, 70).rotateX(-Math.PI / 2));
  // Outline X becomes world Y and the thickness runs along X.
  add(plate(0, 120, 90).rotateX(Math.PI / 2).rotateZ(Math.PI / 2));
  return group;
}
