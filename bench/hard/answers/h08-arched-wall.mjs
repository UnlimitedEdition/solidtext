export function build(THREE, params) {
  const openings = params.openings ?? 2;
  const W = 1000 * openings;   // half of the total wall width
  const H = 3000;              // wall height
  const T = 200;               // wall thickness

  // Wall profile in the XY plane, with one arched doorway notch per bay cut from the floor.
  const shape = new THREE.Shape();
  shape.moveTo(-W, 0);
  for (let b = 0; b < openings; b++) {
    const xc = -W + 1000 + 2000 * b;   // bay centre
    const xl = xc - 500, xr = xc + 500; // doorway sides
    shape.lineTo(xl, 0);
    shape.lineTo(xl, 1500);
    for (let t = 1; t <= 48; t++) {
      const a = Math.PI * (1 - t / 48);  // half circle of radius 500 centred at Y = 1500
      shape.lineTo(xc + 500 * Math.cos(a), 1500 + 500 * Math.sin(a));
    }
    shape.lineTo(xr, 0);
  }
  shape.lineTo(W, 0);
  shape.lineTo(W, H);
  shape.lineTo(-W, H);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false, curveSegments: 12 });
  geo.translate(0, 0, -T / 2);   // centre the 200 mm thickness on Z = 0

  const mat = new THREE.MeshStandardMaterial({ color: 0xd8d2c4 });
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geo, mat));
  return group;
}
