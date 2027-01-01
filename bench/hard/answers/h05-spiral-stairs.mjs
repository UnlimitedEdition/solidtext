export function build(THREE, params) {
  const steps = params.steps ?? 16;
  const group = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0x4a5560, metalness: 0.5, roughness: 0.5 });
  const wood = new THREE.MeshStandardMaterial({ color: 0xc19468 });

  // Solid central column, Y = 0 .. 180 * steps + 900
  const H = 180 * steps + 900;
  const column = new THREE.Mesh(new THREE.CylinderGeometry(80, 80, H, 48), steel);
  column.position.set(0, H / 2, 0);
  group.add(column);

  // Treads: box 900 long (radius 0..900), 260 wide, 40 thick
  const treadGeo = new THREE.BoxGeometry(900, 40, 260);
  for (let k = 0; k < steps; k++) {
    const top = 180 * (k + 1);
    const theta = (k * Math.PI) / 8;   // 22.5 degrees per tread, counter-clockwise from above
    const tread = new THREE.Mesh(treadGeo, wood);
    tread.position.set(450 * Math.cos(theta), top - 20, -450 * Math.sin(theta));
    tread.rotation.y = theta;
    group.add(tread);
  }
  return group;
}
