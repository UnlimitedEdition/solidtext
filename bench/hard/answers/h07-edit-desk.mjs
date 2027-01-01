export function build(THREE, params) {
  const width = params.width ?? 1200;
  const desk = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0xc19468 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x3b4750 });

  // Top: 40 mm thick, Y = 700 .. 740, with a cable hole of radius 30 at X = width/2 - 150, Z = -250.
  // Shape y maps to world -Z after rotateX(-PI/2), so the hole uses shape y = 250.
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, -350);
  shape.lineTo(width / 2, -350);
  shape.lineTo(width / 2, 350);
  shape.lineTo(-width / 2, 350);
  shape.closePath();
  const cableHole = new THREE.Path();
  cableHole.absarc(width / 2 - 150, 250, 30, 0, Math.PI * 2, false);
  shape.holes.push(cableHole);
  const topGeo = new THREE.ExtrudeGeometry(shape, { depth: 40, bevelEnabled: false, curveSegments: 48 });
  topGeo.rotateX(-Math.PI / 2);
  const top = new THREE.Mesh(topGeo, wood);
  top.position.set(0, 700, 0);
  desk.add(top);

  // Legs: 60 x 700 x 60, touching the top at Y = 700
  const legGeo = new THREE.BoxGeometry(60, 700, 60);
  const legPos = [];
  for (const i of [-1, 1]) {
    for (const j of [-1, 1]) {
      legPos.push([i * (width / 2 - 70), j * 320]);
    }
  }
  if (width >= 1500) {
    for (const j of [-1, 1]) legPos.push([0, j * 320]);
  }
  for (const [x, z] of legPos) {
    const leg = new THREE.Mesh(legGeo, steel);
    leg.position.set(x, 350, z);
    desk.add(leg);
  }

  // Lower shelf: 20 mm thick, Y = 180 .. 200
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(width - 80, 20, 600), wood);
  shelf.position.set(0, 190, 0);
  desk.add(shelf);

  return desk;
}
