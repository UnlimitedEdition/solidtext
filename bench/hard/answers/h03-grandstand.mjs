export function build(THREE, params) {
  const rows = params.rows ?? 20;
  const group = new THREE.Group();
  const stepMat = new THREE.MeshStandardMaterial({ color: 0x777777 });
  const seatMat = new THREE.MeshStandardMaterial({ color: 0x2f5d8a });

  const panGeo = new THREE.BoxGeometry(420, 40, 400);
  const backGeo = new THREE.BoxGeometry(420, 420, 40);
  const stepW = 25000, stepD = 800;

  for (let r = 0; r < rows; r++) {
    const zf = -800 * r;        // front edge of this step
    const top = 400 * (r + 1);  // top of this step

    const step = new THREE.Mesh(new THREE.BoxGeometry(stepW, top, stepD), stepMat);
    step.position.set(0, top / 2, zf - stepD / 2);
    group.add(step);

    for (let i = 0; i < 50; i++) {
      const x = (i - 24.5) * 500;

      const pan = new THREE.Mesh(panGeo, seatMat);
      pan.position.set(x, top + 430, zf - 350);   // heights 410..450, 150..550 behind front edge
      group.add(pan);

      const back = new THREE.Mesh(backGeo, seatMat);
      back.position.set(x, top + 620, zf - 570);  // heights 410..830, 550..590 behind front edge
      group.add(back);
    }
  }
  return group;
}
