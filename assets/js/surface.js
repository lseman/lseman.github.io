// A sampled loss surface. Draw the farthest cells first to hide occluded edges.
(() => {
  const ctx = document.querySelector("#surface").getContext("2d");
  ctx.scale(2, 2);
  let angle = 0;
  function point(u, v) {
    const x = u * Math.cos(angle) - v * Math.sin(angle);
    const y = u * Math.sin(angle) + v * Math.cos(angle);
    const peak = (a, b, w) => Math.exp(-((x - a) ** 2 + (y - b) ** 2) / w);
    const h =
      198 * peak(0.4, -0.45, 0.17) +
      125 * peak(-0.55, 0.18, 0.15) +
      75 * peak(0.72, 0.62, 0.12) -
      62 * peak(0.04, 0.16, 0.19) +
      22 * Math.sin(4 * x + 2 * y);
    return [315 + 152 * (u - v), 240 + 70 * (u + v) - h, h];
  }
  function draw() {
    ctx.clearRect(0, 0, 630, 420);
    ctx.fillStyle = "#70599499";
    for (let i = 15; i < 630; i += 20)
      for (let j = 15; j < 410; j += 20) ctx.fillRect(i, j, 1.5, 1.5);
    ctx.fillStyle = "#b998ff";
    ctx.font = "16px monospace";
    for (const x of [14, 610])
      for (const y of [21, 405]) ctx.fillText("+", x, y);
    const n = 56;
    const mesh = Array.from({ length: n + 1 }, (_, i) =>
      Array.from({ length: n + 1 }, (_, j) =>
        point((2 * i) / n - 1, (2 * j) / n - 1),
      ),
    );
    // Keep peaks inside the chart as the view rotates.
    const offset = Math.max(0, 18 - Math.min(...mesh.flat().map((p) => p[1])));
    const scale = 390 / (390 + offset);
    ctx.save();
    ctx.translate(0, offset * scale);
    ctx.scale(1, scale);
    ctx.lineWidth = 0.92;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const quad = [
          mesh[i][j],
          mesh[i + 1][j],
          mesh[i + 1][j + 1],
          mesh[i][j + 1],
        ];
        const height = quad[0][2];
        ctx.beginPath();
        for (const [x, y] of quad) ctx.lineTo(x, y);
        ctx.closePath();
        const hue = 251 + height * 0.18 + (12 * i) / n;
        ctx.fillStyle =
          "hsl(" + hue + ",58%," + (13 + Math.max(0, height) * 0.1) + "%)";
        ctx.fill();
        ctx.strokeStyle = "hsl(" + hue + ",100%," + (58 + height * 0.14) + "%)";
        ctx.stroke();
        if (i % 2 === 0 && j % 2 === 0) {
          ctx.fillStyle = "#e8dfff";
          ctx.fillRect(quad[0][0] - 1, quad[0][1] - 1, 2, 2);
        }
      }
    const path = [
      [0.44, -0.44],
      [0.29, -0.36],
      [0.38, -0.23],
      [0.18, -0.2],
      [0.24, -0.08],
      [0.06, -0.04],
      [0.11, 0.09],
      [0, 0.13],
      [-0.04, 0.2],
    ].map(([x, y]) =>
      point(
        x * Math.cos(angle) + y * Math.sin(angle),
        y * Math.cos(angle) - x * Math.sin(angle),
      ),
    );
    ctx.beginPath();
    for (const [x, y] of path) ctx.lineTo(x, y);
    ctx.shadowBlur = 16;
    ctx.shadowColor = "#5bffed";
    ctx.strokeStyle = "#89ffef";
    ctx.lineWidth = 3;
    ctx.stroke();
    for (const [x, y] of path) {
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fillStyle = "#89ffef";
      ctx.fill();
      ctx.strokeStyle = "#18132d";
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    ctx.restore();
  }
  draw();
  document.querySelector("#rotate").addEventListener("click", () => {
    angle = (angle + Math.PI / 2) % (2 * Math.PI);
    document.querySelector(".note").style.display = angle ? "none" : "";
    draw();
  });
})();
