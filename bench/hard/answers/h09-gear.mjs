export function build(THREE, params) {
  const teeth = params.teeth ?? 24;
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x8a949c, metalness: 0.7, roughness: 0.35 });

  // Gear body: disc of radius 100 with a central bore (15) and six lightening holes (14) at radius 60.
  const shape = new THREE.Shape();
  shape.absarc(0, 0, 100, 0, Math.PI * 2, false);
  const bore = new THREE.Path();
  bore.absarc(0, 0, 15, 0, Math.PI * 2, false);
  shape.holes.push(bore);
  for (let m = 0; m < 6; m++) {
    const a = (2 * Math.PI * m) / 6;
    const hole = new THREE.Path();
    hole.absarc(60 * Math.cos(a), 60 * Math.sin(a), 14, 0, Math.PI * 2, false);
    shape.holes.push(hole);
  }
  const bodyGeo = new THREE.ExtrudeGeometry(shape, { depth: 20, bevelEnabled: false, curveSegments: 48 });
  bodyGeo.rotateX(-Math.PI / 2);   // Y = 0 .. 20
  group.add(new THREE.Mesh(bodyGeo, mat));

  // Teeth: 17 mm radial block (radius 95 .. 112), 8 mm wide, 20 mm thick
  const toothGeo = new THREE.BoxGeometry(17, 20, 8);
  for (let k = 0; k < teeth; k++) {
    const a = (2 * Math.PI * k) / teeth;
    const tooth = new THREE.Mesh(toothGeo, mat);
    tooth.position.set(103.5 * Math.cos(a), 10, -103.5 * Math.sin(a));
    tooth.rotation.y = a;
    group.add(tooth);
  }
  return group;
}
