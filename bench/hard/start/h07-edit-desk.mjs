export function build(THREE, params) {
  const width = params.width ?? 1200;
  const desk = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0xc19468 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x3b4750 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(width, 30, 700), wood);
  top.position.set(0, 725, 0);
  desk.add(top);
  for (const i of [-1, 1]) {
    for (const j of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(60, 710, 60), steel);
      leg.position.set(i * (width / 2 - 70), 355, j * 320);
      desk.add(leg);
    }
  }
  return desk;
}
