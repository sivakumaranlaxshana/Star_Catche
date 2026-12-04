(() => {
  "use strict";

  const arena = document.getElementById("arena");
  const canvas = document.getElementById("playfield");
  const ctx = canvas.getContext("2d");
  const scoreDisplay = document.getElementById("score");
  const bestDisplay = document.getElementById("best-score");
  const shieldStatus = document.getElementById("shield-status");
  const shieldIcons = document.querySelectorAll(".shield");
  const roundOverlay = document.getElementById("round-overlay");
  const roundTitle = document.getElementById("round-title");
  const roundMessage = document.getElementById("round-message");
  const roundButton = document.getElementById("round-button");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  const BEST_SCORE_KEY = "star-catcher.best-score";
  const MAX_SHIELDS = 3;
  const TAU = 2 * Math.PI;
  const directions = new Map([
    ["ArrowLeft", { button: document.getElementById("move-left"), pointers: new Set() }],
    ["ArrowRight", { button: document.getElementById("move-right"), pointers: new Set() }],
  ]);
  const pressedKeys = new Set();
  const objects = [];
  const particles = [];
  const sky = Array.from({ length: 120 }, (_, index) => ({
    x: Math.random(),
    y: Math.random(),
    radius: random(0.45, 1.45),
    phase: random(0, TAU),
    color: ["#e2d7ff", "#b7d6ff", "#f5c7e8"][index % 3],
  }));
  const glints = [
    [0.073, 0.18, 5, "#b7caff"],
    [0.19, 0.48, 4, "#e5b6ff"],
    [0.34, 0.12, 4, "#f7d4ed"],
    [0.62, 0.21, 5, "#ccaaff"],
    [0.78, 0.67, 5, "#cce5ff"],
    [0.92, 0.45, 4, "#ddd4ff"],
    [0.41, 0.82, 4, "#fbe2ff"],
  ];
  const rockOutline = [
    [-0.78, -0.53], [-0.17, -0.97], [0.56, -0.78], [0.95, -0.28],
    [0.82, 0.56], [0.28, 0.94], [-0.45, 0.81], [-0.97, 0.24],
  ];

  let width = 0;
  let height = 0;
  let pixelRatio = 0;
  let rocketX = 0;
  let rocketTilt = 0;
  let hitFlash = 0;
  let mode = "ready";
  let score = 0;
  let bestScore = loadBestScore();
  let shields = MAX_SHIELDS;
  let elapsed = 0;
  let nextStar = 0;
  let nextMeteor = 0;
  let lastFrame = null;

  function random(min, max) {
    return min + Math.random() * (max - min);
  }

  function loadBestScore() {
    try {
      const saved = Number(window.localStorage.getItem(BEST_SCORE_KEY));
      return Number.isSafeInteger(saved) && saved >= 0 ? saved : 0;
    } catch {
      return 0;
    }
  }

  function updateScore() {
    if (score > bestScore) {
      bestScore = Math.max(score, loadBestScore());
      try {
        window.localStorage.setItem(BEST_SCORE_KEY, String(bestScore));
      } catch {
        // Keep the record in memory if the browser blocks storage.
      }
    }

    scoreDisplay.textContent = String(score);
    bestDisplay.textContent = String(bestScore);
  }

  function updateShields() {
    shieldIcons.forEach((icon, index) => icon.classList.toggle("is-lost", index >= shields));
    shieldStatus.textContent = shields + (shields === 1 ? " shield remaining" : " shields remaining");
  }

  function directionHeld(key) {
    return pressedKeys.has(key) || directions.get(key).pointers.size > 0;
  }

  function updateSteeringButtons() {
    for (const [key, { button }] of directions) {
      button.classList.toggle("is-pressed", directionHeld(key));
    }
  }

  function clearSteering() {
    pressedKeys.clear();
    for (const { pointers } of directions.values()) {
      pointers.clear();
    }
    updateSteeringButtons();
  }

  function enableSteering(enabled) {
    for (const { button } of directions.values()) {
      button.disabled = !enabled;
    }
  }

  function clampRocket(x, arenaWidth) {
    const edge = Math.min(24, arenaWidth / 2);
    return Math.min(arenaWidth - edge, Math.max(edge, x));
  }

  function resizeArena() {
    const nextWidth = arena.clientWidth;
    const nextHeight = arena.clientHeight;
    const nextRatio = Math.min(window.devicePixelRatio || 1, 2);
    if (!nextWidth || !nextHeight) return;
    if (nextWidth === width && nextHeight === height && nextRatio === pixelRatio) return;

    if (width && height) {
      rocketX = clampRocket(rocketX * nextWidth / width, nextWidth);
      for (const object of objects) {
        object.x *= nextWidth / width;
        object.y *= nextHeight / height;
      }
      particles.length = 0;
    } else {
      rocketX = nextWidth / 2;
    }

    width = nextWidth;
    height = nextHeight;
    pixelRatio = nextRatio;
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  }

  function startRound() {
    clearSteering();
    objects.length = 0;
    particles.length = 0;
    rocketX = width / 2;
    rocketTilt = 0;
    hitFlash = 0;
    score = 0;
    shields = MAX_SHIELDS;
    elapsed = 0;
    nextStar = 0.24;
    nextMeteor = 1.05;
    lastFrame = null;
    mode = "playing";
    updateScore();
    updateShields();
    roundOverlay.hidden = true;
    enableSteering(true);
    arena.focus({ preventScroll: true });
  }

  function endRound() {
    mode = "over";
    clearSteering();
    roundTitle.textContent = "Game Over";
    roundMessage.textContent = score + (score === 1 ? " star caught." : " stars caught.");
    roundButton.textContent = "Play Again";
    roundOverlay.hidden = false;
    roundButton.focus({ preventScroll: true });
    enableSteering(false);
  }

  function spawn(type, difficulty) {
    const isStar = type === "star";
    const radius = isStar ? random(12, 16) : random(15, 21);
    const edge = Math.min(25, width / 2);
    objects.push({
      type,
      radius,
      x: random(edge, width - edge),
      y: -radius - 2,
      fallRate: (isStar ? random(0.37, 0.48) : random(0.47, 0.59)) + difficulty * 0.19,
      phase: random(0, TAU),
    });
  }

  function hitsRocket(object) {
    const dx = Math.max(Math.abs(object.x - rocketX) - 12, 0);
    const dy = Math.max(Math.abs(object.y - (height - 40)) - 17, 0);
    const radius = object.radius * 0.85;
    return dx * dx + dy * dy <= radius * radius;
  }

  function burst(x, y, color) {
    if (reducedMotion.matches) return;
    for (let index = 0; index < 10; index++) {
      const angle = random(0, TAU);
      const speed = random(35, 116);
      const lifetime = random(0.28, 0.54);
      particles.push({
        x,
        y,
        color,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 26,
        radius: random(1.2, 3.4),
        life: lifetime,
        lifetime,
      });
    }
  }

  function stepRound(dt) {
    elapsed += dt;
    const direction = Number(directionHeld("ArrowRight")) - Number(directionHeld("ArrowLeft"));
    const speed = Math.min(560, Math.max(275, width * 0.72));
    rocketX = clampRocket(rocketX + direction * speed * dt, width);
    rocketTilt += (direction * 0.16 - rocketTilt) * Math.min(1, dt * 12);

    const difficulty = Math.min(elapsed / 50, 1);
    nextStar -= dt;
    nextMeteor -= dt;
    if (nextStar <= 0) {
      spawn("star", difficulty);
      nextStar += random(0.64, 0.94);
    }
    if (nextMeteor <= 0) {
      spawn("meteor", difficulty);
      nextMeteor += random(1.12, 1.55) - difficulty * 0.44;
    }

    for (let index = objects.length - 1; index >= 0; index--) {
      const object = objects[index];
      object.y += object.fallRate * height * dt;
      if (object.y > height + object.radius * 4) {
        objects.splice(index, 1);
        continue;
      }
      if (!hitsRocket(object)) continue;

      objects.splice(index, 1);
      if (object.type === "star") {
        score++;
        updateScore();
        burst(object.x, object.y, "#ffd27c");
      } else {
        shields--;
        hitFlash = 0.34;
        updateShields();
        burst(object.x, object.y, "#ff897c");
        if (shields === 0) {
          endRound();
          break;
        }
      }
    }
  }

  function drawSky(time) {
    const count = Math.min(sky.length, Math.max(40, Math.round(width / 7)));
    for (let index = 0; index < count; index++) {
      const star = sky[index];
      ctx.globalAlpha = 0.52 + Math.sin(time * 1.5 + star.phase) * 0.25;
      ctx.fillStyle = star.color;
      ctx.beginPath();
      ctx.arc(star.x * width, star.y * height, star.radius, 0, TAU);
      ctx.fill();
    }

    glints.forEach(([x, y, radius, color], index) => {
      const centerX = x * width;
      const centerY = y * height;
      ctx.globalAlpha = 0.57 + Math.sin(time * 1.8 + index * 2) * 0.22;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(centerX, centerY - radius);
      ctx.lineTo(centerX + 1.15, centerY - 1.15);
      ctx.lineTo(centerX + radius, centerY);
      ctx.lineTo(centerX + 1.15, centerY + 1.15);
      ctx.lineTo(centerX, centerY + radius);
      ctx.lineTo(centerX - 1.15, centerY + 1.15);
      ctx.lineTo(centerX - radius, centerY);
      ctx.lineTo(centerX - 1.15, centerY - 1.15);
      ctx.closePath();
      ctx.fill();
    });
    ctx.globalAlpha = 1;
  }

  function drawStar(x, y, radius, time, phase) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.sin(time * 2.1 + phase) * 0.26);
    const pulse = 1 + Math.sin(time * 4 + phase) * 0.07;
    ctx.scale(pulse, pulse);
    const gold = ctx.createLinearGradient(0, -radius, 0, radius);
    gold.addColorStop(0, "#fff6c5");
    gold.addColorStop(0.55, "#ffdc71");
    gold.addColorStop(1, "#ffa45c");
    ctx.fillStyle = gold;
    ctx.strokeStyle = "#fff1ad";
    ctx.lineWidth = 1.2;
    ctx.lineJoin = "round";
    ctx.shadowColor = "#ffb75d";
    ctx.shadowBlur = 13;
    ctx.beginPath();
    for (let index = 0; index < 10; index++) {
      const angle = index * Math.PI / 5 - Math.PI / 2;
      const pointRadius = index % 2 === 0 ? radius : radius * 0.48;
      ctx.lineTo(Math.cos(angle) * pointRadius, Math.sin(angle) * pointRadius);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawMeteor(x, y, radius, time, phase) {
    ctx.save();
    ctx.translate(x, y);
    const trailLength = radius * (2.8 + Math.sin(time * 10 + phase) * 0.22);
    const tail = ctx.createLinearGradient(0, -trailLength, 0, radius * 0.5);
    tail.addColorStop(0, "#f7637800");
    tail.addColorStop(0.65, "#f7637873");
    tail.addColorStop(1, "#ffb176");
    ctx.fillStyle = tail;
    ctx.beginPath();
    ctx.moveTo(-radius * 0.83, 3);
    ctx.quadraticCurveTo(-radius * 0.58, -radius * 1.25, radius * 0.48, -trailLength);
    ctx.quadraticCurveTo(radius * 0.31, -radius * 1.34, radius * 0.86, 3);
    ctx.quadraticCurveTo(0, radius * 0.96, -radius * 0.83, 3);
    ctx.fill();

    ctx.rotate(time * 0.85 + phase);
    const rock = ctx.createLinearGradient(-radius, -radius, radius, radius);
    rock.addColorStop(0, "#ee9d89");
    rock.addColorStop(0.5, "#b96272");
    rock.addColorStop(1, "#6c3059");
    ctx.fillStyle = rock;
    ctx.strokeStyle = "#f4a386";
    ctx.lineWidth = 1.4;
    ctx.lineJoin = "round";
    ctx.beginPath();
    for (const [pointX, pointY] of rockOutline) {
      ctx.lineTo(pointX * radius, pointY * radius);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#6a345c";
    ctx.beginPath();
    ctx.ellipse(-radius * 0.27, -radius * 0.24, radius * 0.28, radius * 0.2, -0.4, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(radius * 0.29, radius * 0.34, radius * 0.2, radius * 0.15, -0.4, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function drawRocket(time) {
    const hover = mode === "ready" ? Math.sin(time * 2.5) * 2.4 : 0;
    const flameTip = 32 + Math.sin(time * 29) * 3.5;
    ctx.save();
    ctx.translate(rocketX, height - 40 + hover);
    ctx.rotate(reducedMotion.matches ? 0 : rocketTilt);

    if (hitFlash > 0) {
      ctx.strokeStyle = "#ff8b83";
      ctx.globalAlpha = hitFlash / 0.34 * 0.72;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 22 + (0.34 - hitFlash) * 48, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    const flame = ctx.createLinearGradient(0, 14, 0, flameTip);
    flame.addColorStop(0, "#fff0c2");
    flame.addColorStop(0.4, "#83efff");
    flame.addColorStop(1, "#6d8bff00");
    ctx.fillStyle = flame;
    ctx.beginPath();
    ctx.moveTo(-6, 14);
    ctx.quadraticCurveTo(-8, 25, 0, flameTip);
    ctx.quadraticCurveTo(8, 25, 6, 14);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#f48e83";
    ctx.beginPath();
    ctx.moveTo(-9, -2);
    ctx.quadraticCurveTo(-20, 3, -19, 17);
    ctx.lineTo(-8, 12);
    ctx.lineTo(8, 12);
    ctx.lineTo(19, 17);
    ctx.quadraticCurveTo(20, 3, 9, -2);
    ctx.closePath();
    ctx.fill();

    const hull = ctx.createLinearGradient(-14, 0, 14, 2);
    hull.addColorStop(0, "#a4a8ec");
    hull.addColorStop(0.42, "#f9f3ff");
    hull.addColorStop(0.72, "#ded7ff");
    hull.addColorStop(1, "#9c97d5");
    ctx.fillStyle = hull;
    ctx.beginPath();
    ctx.moveTo(0, -25);
    ctx.bezierCurveTo(12, -18, 16, -2, 10, 13);
    ctx.quadraticCurveTo(0, 19, -10, 13);
    ctx.bezierCurveTo(-16, -2, -12, -18, 0, -25);
    ctx.fill();

    ctx.fillStyle = "#ffd092";
    ctx.beginPath();
    ctx.moveTo(0, -25);
    ctx.quadraticCurveTo(5, -22, 9, -14);
    ctx.quadraticCurveTo(0, -11, -9, -14);
    ctx.quadraticCurveTo(-5, -22, 0, -25);
    ctx.fill();

    ctx.fillStyle = "#3e3c77";
    ctx.beginPath();
    ctx.arc(0, -4, 7, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#7fe8eb";
    ctx.beginPath();
    ctx.arc(0, -4, 4.6, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#efffff";
    ctx.beginPath();
    ctx.arc(-1.5, -5.5, 1.5, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function drawParticles(dt) {
    for (let index = particles.length - 1; index >= 0; index--) {
      const particle = particles[index];
      particle.life -= dt;
      if (particle.life <= 0) {
        particles.splice(index, 1);
        continue;
      }
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += 100 * dt;
      ctx.globalAlpha = particle.life / particle.lifetime;
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.radius, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function frame(now) {
    const dt = lastFrame === null ? 0 : Math.min((now - lastFrame) / 1000, 0.04);
    const artTime = reducedMotion.matches ? 0 : now / 1000;
    lastFrame = now;
    hitFlash = Math.max(0, hitFlash - dt);
    if (mode === "playing") stepRound(dt);

    ctx.clearRect(0, 0, width, height);
    drawSky(artTime);
    if (mode === "ready") {
      drawStar(width * 0.19, height * 0.28, 15, artTime, 0);
      drawStar(width * 0.78, height * 0.73, 10, artTime, 1.7);
      drawMeteor(width * 0.24, height * 0.74, 16, artTime, 2.5);
    }
    for (const { type, x, y, radius, phase } of objects) {
      if (type === "star") {
        drawStar(x, y, radius, artTime, phase);
      } else {
        drawMeteor(x, y, radius, artTime, phase);
      }
    }
    drawParticles(dt);
    drawRocket(artTime);
    requestAnimationFrame(frame);
  }

  for (const { button, pointers } of directions.values()) {
    button.addEventListener("pointerdown", (event) => {
      if (mode !== "playing" || event.button !== 0) return;
      button.setPointerCapture(event.pointerId);
      pointers.add(event.pointerId);
      updateSteeringButtons();
    });

    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      button.addEventListener(type, (event) => {
        pointers.delete(event.pointerId);
        updateSteeringButtons();
      });
    }
  }

  window.addEventListener("keydown", (event) => {
    if (mode !== "playing" || !directions.has(event.key)) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    pressedKeys.add(event.key);
    updateSteeringButtons();
  });
  window.addEventListener("keyup", (event) => {
    if (pressedKeys.delete(event.key)) updateSteeringButtons();
  });
  window.addEventListener("blur", clearSteering);
  document.addEventListener("visibilitychange", () => {
    clearSteering();
    lastFrame = null;
  });
  window.addEventListener("resize", resizeArena);
  new ResizeObserver(resizeArena).observe(arena);
  roundButton.addEventListener("click", startRound);

  resizeArena();
  updateScore();
  requestAnimationFrame(frame);
})();
