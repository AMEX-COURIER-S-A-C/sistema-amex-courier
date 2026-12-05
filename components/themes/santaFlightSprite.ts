/**
 * Sprites offscreen pre-renderizados una sola vez al montar el lienzo invernal.
 * Cero cálculos vectoriales ni `shadowBlur` durante el bucle de animación 60/120 FPS.
 */

export interface SantaFlightSpriteBundle {
  sprite: HTMLCanvasElement;
  logicalWidth: number;
  logicalHeight: number;
  anchorX: number;
  anchorY: number;
  /** Coordenadas locales (respecto a anchor) de puntos de emisión/luz */
  contrailOrigin: { x: number; y: number };
  wingStrobePoint: { x: number; y: number };
  tailStrobePoint: { x: number; y: number };
  leadNosePoint: { x: number; y: number };
  goldSparkDot: HTMLCanvasElement;
  strobeWhiteDot: HTMLCanvasElement;
  rubyGlowDot: HTMLCanvasElement;
}

export function createGlowDotSprite(
  innerColor: string,
  midColor: string,
  outerColor: string,
  size = 28
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  const r = size / 2;
  const grad = ctx.createRadialGradient(r, r, 0.5, r, r, r);
  grad.addColorStop(0, innerColor);
  grad.addColorStop(0.35, midColor);
  grad.addColorStop(1, outerColor);

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(r, r, r, 0, Math.PI * 2);
  ctx.fill();
  return c;
}

function drawReindeer(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  isLeader: boolean
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Halo lunar muy sutil para recortar al reno sobre el cielo nocturno
  const bodyGrad = ctx.createLinearGradient(-22, -16, 22, 14);
  bodyGrad.addColorStop(0, '#3b2416');
  bodyGrad.addColorStop(0.5, '#6b4226');
  bodyGrad.addColorStop(1, '#2a180d');

  ctx.fillStyle = bodyGrad;
  ctx.strokeStyle = 'rgba(245, 183, 49, 0.45)';
  ctx.lineWidth = 0.9;

  // Torso aerodinámico inclinado en galope aéreo
  ctx.beginPath();
  ctx.moveTo(-19, 3);
  ctx.bezierCurveTo(-16, -6, 4, -8, 15, -4);
  ctx.quadraticCurveTo(22, -11, 24, -17); // cuello
  ctx.quadraticCurveTo(27, -18, 32, -15); // hocico
  ctx.quadraticCurveTo(30, -11, 24, -10);
  ctx.quadraticCurveTo(20, -1, 15, 4); // pecho
  ctx.quadraticCurveTo(2, 7, -15, 7);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Patas delanteras extendidas al frente (vuelo)
  ctx.strokeStyle = '#5c361e';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(12, 3);
  ctx.lineTo(22, 10);
  ctx.lineTo(29, 8);
  ctx.moveTo(9, 4);
  ctx.lineTo(17, 13);
  ctx.lineTo(23, 13);
  // Patas traseras impulsando atrás
  ctx.moveTo(-12, 5);
  ctx.lineTo(-22, 12);
  ctx.lineTo(-29, 14);
  ctx.moveTo(-15, 4);
  ctx.lineTo(-26, 9);
  ctx.lineTo(-32, 9);
  ctx.stroke();

  // Colita blanca
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.ellipse(-20, 1.5, 3, 1.8, -0.35, 0, Math.PI * 2);
  ctx.fill();

  // Cornamenta fina dorada/hielo
  ctx.strokeStyle = 'rgba(253, 230, 138, 0.82)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(23, -17);
  ctx.lineTo(19, -26);
  ctx.lineTo(23, -30);
  ctx.moveTo(20, -23);
  ctx.lineTo(15, -25);
  ctx.moveTo(25, -17);
  ctx.lineTo(24, -25);
  ctx.lineTo(28, -28);
  ctx.stroke();

  // Collar festivo rojo con cascabel dorado
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 2.3;
  ctx.beginPath();
  ctx.moveTo(15, -5);
  ctx.lineTo(20, 2);
  ctx.stroke();

  ctx.fillStyle = '#f5b731';
  ctx.beginPath();
  ctx.arc(19.5, 2.5, 1.8, 0, Math.PI * 2);
  ctx.fill();

  // Nariz iluminada del reno guía
  if (isLeader) {
    const noseGlow = ctx.createRadialGradient(32.5, -14.2, 0.5, 32.5, -14.2, 9);
    noseGlow.addColorStop(0, '#ffffff');
    noseGlow.addColorStop(0.28, '#ef4444');
    noseGlow.addColorStop(1, 'rgba(239, 68, 68, 0)');
    ctx.fillStyle = noseGlow;
    ctx.beginPath();
    ctx.arc(32.5, -14.2, 9, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fecaca';
    ctx.beginPath();
    ctx.arc(32.5, -14.2, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawAmexCargoBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  variant: 'kraft' | 'navy',
  withLogo: boolean
): void {
  ctx.save();
  ctx.translate(x, y);

  // Cuerpo frontal de la caja
  const boxGrad = ctx.createLinearGradient(0, 0, 0, h);
  if (variant === 'kraft') {
    boxGrad.addColorStop(0, '#c89b63');
    boxGrad.addColorStop(1, '#8c6239');
  } else {
    boxGrad.addColorStop(0, '#1e293b');
    boxGrad.addColorStop(1, '#0f172a');
  }

  ctx.fillStyle = boxGrad;
  ctx.strokeStyle = variant === 'kraft' ? 'rgba(253, 230, 138, 0.55)' : 'rgba(245, 183, 49, 0.65)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(0, 0, w, h, 2.5);
  ctx.fill();
  ctx.stroke();

  // Solapa superior sutil
  ctx.fillStyle = variant === 'kraft' ? 'rgba(255, 255, 255, 0.16)' : 'rgba(125, 211, 252, 0.12)';
  ctx.fillRect(1, 1, w - 2, 4);

  // Cinta de embalaje dorada
  ctx.fillStyle = 'rgba(245, 183, 49, 0.85)';
  ctx.fillRect(w * 0.44, 0, Math.max(2.5, w * 0.12), h);

  // Etiqueta aérea blanca miniatura
  ctx.fillStyle = 'rgba(248, 250, 252, 0.82)';
  ctx.fillRect(3, 4, Math.min(8, w * 0.28), 4.5);

  if (withLogo) {
    // Placa oscura con sello AMEX dorado de alta legibilidad
    ctx.fillStyle = 'rgba(7, 11, 22, 0.88)';
    ctx.beginPath();
    ctx.roundRect(3, h * 0.38, w - 6, h * 0.44, 2);
    ctx.fill();

    ctx.fillStyle = '#f5b731';
    ctx.font = '800 8.5px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('AMEX', w / 2, h * 0.61);
  }

  ctx.restore();
}

/**
 * Construye el sprite maestro del Trineo-Avión de carga AMEX pilotado por Papá Noel
 * con equipo de renos en vuelo ascendente. Renderizado a escala 2x interna para
 * nitidez impecable en pantallas Retina/4K.
 */
export function createSantaCargoFlightSprite(): SantaFlightSpriteBundle {
  const logicalWidth = 460;
  const logicalHeight = 150;
  const scaleFactor = 2;

  const canvas = document.createElement('canvas');
  canvas.width = logicalWidth * scaleFactor;
  canvas.height = logicalHeight * scaleFactor;

  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(scaleFactor, scaleFactor);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Coordenadas base: trineo-avión en x ~ 80..255, renos en x ~ 300..425
    // 1. Halo ambiental suave detrás del fuselaje
    const ambientGlow = ctx.createRadialGradient(185, 86, 10, 185, 86, 115);
    ambientGlow.addColorStop(0, 'rgba(245, 183, 49, 0.16)');
    ambientGlow.addColorStop(0.55, 'rgba(56, 189, 248, 0.08)');
    ambientGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = ambientGlow;
    ctx.fillRect(40, 10, 290, 130);

    // 2. Aleta vertical de cola (estabilizador de avión) con franja dorada AMEX
    const tailGrad = ctx.createLinearGradient(72, 28, 108, 86);
    tailGrad.addColorStop(0, '#0f172a');
    tailGrad.addColorStop(0.55, '#1e293b');
    tailGrad.addColorStop(1, '#7f1d1d');

    ctx.fillStyle = tailGrad;
    ctx.strokeStyle = 'rgba(245, 183, 49, 0.68)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(86, 84);
    ctx.lineTo(66, 36);
    ctx.quadraticCurveTo(64, 30, 72, 31);
    ctx.lineTo(106, 56);
    ctx.lineTo(116, 82);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Franja aerodinámica dorada en la cola
    ctx.strokeStyle = '#f5b731';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(73, 42);
    ctx.lineTo(96, 60);
    ctx.stroke();

    // 3. Ala posterior/trasera (perspectiva de avión carguero)
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(148, 72);
    ctx.lineTo(114, 52);
    ctx.lineTo(126, 50);
    ctx.lineTo(176, 68);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 4. Pila de cajas de carga AMEX en la bodega abierta trasera
    drawAmexCargoBox(ctx, 106, 57, 26, 22, 'kraft', false);
    drawAmexCargoBox(ctx, 128, 46, 30, 25, 'navy', true);
    drawAmexCargoBox(ctx, 114, 65, 34, 24, 'kraft', true);
    drawAmexCargoBox(ctx, 146, 60, 26, 24, 'navy', false);

    // 5. Papá Noel piloto en cabina
    ctx.save();
    // Bufanda blanca/dorada ondeando hacia atrás
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(192, 61);
    ctx.quadraticCurveTo(178, 56, 168, 63);
    ctx.stroke();
    ctx.strokeStyle = '#f5b731';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(191, 62.5);
    ctx.quadraticCurveTo(178, 58, 169, 64.5);
    ctx.stroke();

    // Abrigo rojo carmesí con ribete blanco
    const coatGrad = ctx.createLinearGradient(184, 58, 206, 86);
    coatGrad.addColorStop(0, '#ef4444');
    coatGrad.addColorStop(1, '#991b1b');
    ctx.fillStyle = coatGrad;
    ctx.beginPath();
    ctx.ellipse(196, 73, 13, 14, -0.1, 0, Math.PI * 2);
    ctx.fill();

    // Brazo sosteniendo las riendas/palanca de vuelo
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(201, 69);
    ctx.lineTo(217, 65);
    ctx.stroke();
    // Guante oscuro
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(219, 65, 3, 0, Math.PI * 2);
    ctx.fill();

    // Cabeza y barba estilizada
    ctx.fillStyle = '#fed7aa';
    ctx.beginPath();
    ctx.arc(198, 55, 6.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(194, 56);
    ctx.quadraticCurveTo(203, 66, 207, 57);
    ctx.quadraticCurveTo(202, 62, 194, 56);
    ctx.fill();

    // Gorro navideño inclinado con el viento + pompón
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.moveTo(192, 52);
    ctx.quadraticCurveTo(197, 41, 181, 44);
    ctx.quadraticCurveTo(191, 49, 204, 51);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.roundRect(191, 49.5, 13.5, 3.4, 1.8);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(180, 44.5, 2.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 6. Fuselaje principal del Trineo-Avión (estética corporativa oscura + carmesí + oro)
    const hullGrad = ctx.createLinearGradient(88, 72, 248, 108);
    hullGrad.addColorStop(0, '#7f1d1d');
    hullGrad.addColorStop(0.45, '#b91c1c');
    hullGrad.addColorStop(0.75, '#0f172a');
    hullGrad.addColorStop(1, '#1e293b');

    ctx.fillStyle = hullGrad;
    ctx.strokeStyle = '#f5b731';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(86, 82);
    ctx.quadraticCurveTo(96, 104, 138, 104);
    ctx.lineTo(222, 103);
    ctx.bezierCurveTo(246, 103, 260, 88, 250, 74); // nariz aerodinámica tipo jet
    ctx.quadraticCurveTo(234, 72, 222, 80); // parabrisas abierto
    ctx.lineTo(182, 82);
    ctx.quadraticCurveTo(174, 86, 166, 82);
    ctx.lineTo(100, 80);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Parabrisas tintado en azul hielo
    ctx.fillStyle = 'rgba(125, 211, 252, 0.45)';
    ctx.beginPath();
    ctx.moveTo(212, 80);
    ctx.quadraticCurveTo(224, 67, 236, 75);
    ctx.lineTo(222, 80);
    ctx.closePath();
    ctx.fill();

    // Franja lateral dorada + micro insignia AMEX en el fuselaje
    ctx.strokeStyle = 'rgba(253, 230, 138, 0.9)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(100, 91);
    ctx.lineTo(244, 89);
    ctx.stroke();

    // 7. Ala principal delantera (delta aerodinámica con luz de punta de ala)
    const wingGrad = ctx.createLinearGradient(148, 86, 206, 114);
    wingGrad.addColorStop(0, '#0f172a');
    wingGrad.addColorStop(0.6, '#1e3a5f');
    wingGrad.addColorStop(1, '#0284c7');

    ctx.fillStyle = wingGrad;
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.65)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(172, 91);
    ctx.lineTo(128, 114);
    ctx.lineTo(146, 115);
    ctx.lineTo(206, 94);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Línea dorada sobre el ala
    ctx.strokeStyle = '#f5b731';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(174, 94);
    ctx.lineTo(138, 112);
    ctx.stroke();

    // 8. Esquí / tren de aterrizaje dorado metálico debajo del trineo-avión
    ctx.strokeStyle = '#f5b731';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(116, 104);
    ctx.lineTo(112, 118);
    ctx.moveTo(206, 103);
    ctx.lineTo(210, 117);
    ctx.moveTo(96, 118);
    ctx.lineTo(234, 117);
    ctx.quadraticCurveTo(254, 117, 260, 104);
    ctx.stroke();

    // 9. Riendas doradas luminosas conectando el trineo-avión con los renos
    ctx.strokeStyle = 'rgba(245, 183, 49, 0.58)';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(219, 65);
    ctx.quadraticCurveTo(270, 74, 314, 65);
    ctx.moveTo(250, 82);
    ctx.quadraticCurveTo(286, 86, 326, 76);
    ctx.moveTo(334, 72);
    ctx.quadraticCurveTo(366, 70, 396, 56);
    ctx.stroke();

    // 10. Equipo de renos en formación ascendente
    drawReindeer(ctx, 328, 74, 0.94, false);
    drawReindeer(ctx, 394, 58, 1.0, true);
  }

  const anchorX = logicalWidth * 0.5;
  const anchorY = logicalHeight * 0.54;

  return {
    sprite: canvas,
    logicalWidth,
    logicalHeight,
    anchorX,
    anchorY,
    contrailOrigin: { x: 86 - anchorX, y: 92 - anchorY },
    wingStrobePoint: { x: 132 - anchorX, y: 113 - anchorY },
    tailStrobePoint: { x: 68 - anchorX, y: 33 - anchorY },
    leadNosePoint: { x: 426 - anchorX, y: 44 - anchorY },
    goldSparkDot: createGlowDotSprite(
      'rgba(255, 251, 235, 0.95)',
      'rgba(245, 183, 49, 0.65)',
      'rgba(245, 183, 49, 0)',
      22
    ),
    strobeWhiteDot: createGlowDotSprite(
      'rgba(255, 255, 255, 1)',
      'rgba(125, 211, 252, 0.72)',
      'rgba(56, 189, 248, 0)',
      26
    ),
    rubyGlowDot: createGlowDotSprite(
      'rgba(255, 241, 242, 0.95)',
      'rgba(239, 68, 68, 0.55)',
      'rgba(239, 68, 68, 0)',
      24
    ),
  };
}

/**
 * Luna creciente invernal pre-renderizada (160x160 lógico a 2x interno).
 * Halo plateado-glacial tenue y media luna tallada con contraste elegante.
 */
export function createCrescentMoonSprite(): {
  sprite: HTMLCanvasElement;
  logicalSize: number;
} {
  const logicalSize = 160;
  const scaleFactor = 2;
  const c = document.createElement('canvas');
  c.width = logicalSize * scaleFactor;
  c.height = logicalSize * scaleFactor;
  const ctx = c.getContext('2d');

  if (ctx) {
    ctx.scale(scaleFactor, scaleFactor);
    const cx = logicalSize / 2;
    const cy = logicalSize / 2;

    // Halo atmosférico invernal suave
    const halo = ctx.createRadialGradient(cx, cy, 14, cx, cy, 74);
    halo.addColorStop(0, 'rgba(224, 242, 254, 0.22)');
    halo.addColorStop(0.4, 'rgba(125, 211, 252, 0.08)');
    halo.addColorStop(0.75, 'rgba(245, 183, 49, 0.03)');
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, 74, 0, Math.PI * 2);
    ctx.fill();

    // Capa aislada para recortar la media luna limpia con destination-out
    const moonLayer = document.createElement('canvas');
    moonLayer.width = logicalSize * scaleFactor;
    moonLayer.height = logicalSize * scaleFactor;
    const mctx = moonLayer.getContext('2d');
    if (mctx) {
      mctx.scale(scaleFactor, scaleFactor);
      const discGrad = mctx.createRadialGradient(cx - 8, cy - 8, 3, cx, cy, 26);
      discGrad.addColorStop(0, '#ffffff');
      discGrad.addColorStop(0.55, '#e0f2fe');
      discGrad.addColorStop(1, '#bae6fd');

      mctx.fillStyle = discGrad;
      mctx.beginPath();
      mctx.arc(cx, cy, 24, 0, Math.PI * 2);
      mctx.fill();

      // Sombra suave que esculpe la luna creciente inclinada
      mctx.globalCompositeOperation = 'destination-out';
      mctx.beginPath();
      mctx.arc(cx - 10, cy - 5, 21.5, 0, Math.PI * 2);
      mctx.fill();
      mctx.globalCompositeOperation = 'source-over';

      ctx.drawImage(moonLayer, 0, 0, logicalSize, logicalSize);
    }
  }

  return { sprite: c, logicalSize };
}

