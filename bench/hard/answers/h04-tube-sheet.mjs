export function build(THREE, params) {
  const rings = params.rings ?? 3;
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xb0b8c0, metalness: 0.5, roughness: 0.45 });

  // Disc profile in the XY plane of the shape; shape y becomes world -Z after rotation.
  const shape = new THREE.Shape();
  shape.absarc(0, 0, 200, 0, Math.PI * 2, false);

  const addHole = (cx, cy) => {
    const h = new THREE.Path();
    h.absarc(cx, cy, 10, 0, Math.PI * 2, false);
    shape.holes.push(h);
  };

  addHole(0, 0);
  for (let k = 1; k <= rings; k++) {
    const n = 6 * k;
    for (let m = 0; m < n; m++) {
      const a = (2 * Math.PI * m) / n;
      addHole(40 * k * Math.cos(a), 40 * k * Math.sin(a));
    }
  }

  const geo = new THREE.ExtrudeGeometry(shape, { depth: 30, bevelEnabled: false, curveSegments: 48 });
  geo.rotateX(-Math.PI / 2);  // extrusion now runs from Y = 0 to Y = 30
  group.add(new THREE.Mesh(geo, mat));
  return group;
}
