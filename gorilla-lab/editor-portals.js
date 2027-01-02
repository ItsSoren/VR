import * as T from 'three';
import { maxObjectSize, maxPieces, maxWorldHeight, maxWorldReach, makePiece, normalizeSkyZone } from './map-format.js';

export function canPieceBePortal(piece) {
  return Boolean(piece && !piece.water && !piece.terrain && !piece.freeMesh && !piece.flight && !piece.excavation);
}

export function normalizePortalDestination(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const x = Number(raw.x), y = Number(raw.y), z = Number(raw.z);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  const out = {
    x: T.MathUtils.clamp(x, -maxWorldReach, maxWorldReach),
    y: T.MathUtils.clamp(y, -maxWorldHeight, maxWorldHeight),
    z: T.MathUtils.clamp(z, -maxWorldReach, maxWorldReach),
  };
  const yaw = Number(raw.yaw);
  if (Number.isFinite(yaw)) out.yaw = T.MathUtils.clamp(yaw, -360, 360);
  if (typeof raw.message === 'string' && raw.message.trim()) {
    out.message = raw.message.trim().slice(0, 120);
  }
  if (raw.style === 'darkFog' || raw.style === 'black' || raw.style === 'hidden') {
    out.style = raw.style;
  }
  return out;
}

export function suggestPortalPlacement({ target, cameraPosition, worldSize = 240, spawn = { x: 0, y: 0.06, z: 3, yaw: 0 } } = {}) {
  const limit = (worldSize || 240) / 2;
  const snap = v => Math.round(v * 4) / 4;
  const tx = Number.isFinite(target?.x) ? target.x : 0;
  const ty = Number.isFinite(target?.y) ? target.y : 0;
  const tz = Number.isFinite(target?.z) ? target.z : 0;
  let yaw = 0;
  if (cameraPosition) {
    const dx = cameraPosition.x - tx;
    const dz = cameraPosition.z - tz;
    if (dx * dx + dz * dz > 1e-4) {
      yaw = Math.round(T.MathUtils.radToDeg(Math.atan2(dx, dz)));
    }
  }
  return makePiece({
    name: 'Portail',
    x: T.MathUtils.clamp(snap(tx), -limit, limit),
    y: T.MathUtils.clamp(snap(ty + 1.65), -maxWorldHeight, maxWorldHeight),
    z: T.MathUtils.clamp(snap(tz), -limit, limit),
    w: 2.5,
    h: 3.3,
    d: 1.2,
    yaw,
    solid: false,
    sceneryId: 'transit-field',
    color: '#66d9d4',
    teleportTo: normalizePortalDestination({
      x: spawn?.x ?? 0,
      y: spawn?.y ?? 0.06,
      z: spawn?.z ?? 3,
      yaw: spawn?.yaw ?? 0,
    }),
  });
}

export function captureViewToTeleportTo({ target, cameraPosition, currentTeleportTo } = {}) {
  const tx = Number.isFinite(target?.x) ? target.x : 0;
  const ty = Number.isFinite(target?.y) ? target.y : 0;
  const tz = Number.isFinite(target?.z) ? target.z : 0;
  let yaw = currentTeleportTo?.yaw ?? 0;
  if (cameraPosition) {
    const dx = tx - cameraPosition.x;
    const dz = tz - cameraPosition.z;
    if (dx * dx + dz * dz > 1e-4) {
      yaw = Math.round(T.MathUtils.radToDeg(Math.atan2(-dx, -dz)));
    }
  }
  return normalizePortalDestination({
    x: Math.round(tx * 100) / 100,
    y: Math.round(ty * 100) / 100,
    z: Math.round(tz * 100) / 100,
    yaw,
    message: currentTeleportTo?.message,
  });
}

const _tmpEuler = new T.Euler();
const _tmpQuatInv = new T.Quaternion();
const _tmpLocal = new T.Vector3();

export function pointInsidePieceBounds(piece, point) {
  if (!piece || !point) return false;
  _tmpEuler.set(
    T.MathUtils.degToRad(piece.pitch || 0),
    T.MathUtils.degToRad(piece.yaw || 0),
    T.MathUtils.degToRad(piece.roll || 0),
    'YXZ'
  );
  _tmpQuatInv.setFromEuler(_tmpEuler).invert();
  _tmpLocal.set(point.x - piece.x, point.y - piece.y, point.z - piece.z).applyQuaternion(_tmpQuatInv);
  return (
    Math.abs(_tmpLocal.x) <= piece.w * 0.5 + 1e-4 &&
    Math.abs(_tmpLocal.y) <= piece.h * 0.5 + 1e-4 &&
    Math.abs(_tmpLocal.z) <= piece.d * 0.5 + 1e-4
  );
}

export function findSkyZoneAtPoint(pieces, point) {
  if (!Array.isArray(pieces) || !point) return -1;
  return pieces.findIndex(piece => Boolean(piece?.skyZone) && pointInsidePieceBounds(piece, point));
}

export function buildReturnPortalPiece(sourcePiece, { spawn = { x: 0, y: 0.06, z: 3, yaw: 0 }, worldSize = 240 } = {}) {
  const dest = normalizePortalDestination(sourcePiece?.teleportTo);
  if (!dest) return null;
  const limit = (worldSize || 240) / 2;
  const destYaw = dest.yaw ?? 0;
  const destYawRad = T.MathUtils.degToRad(destYaw);
  const rx = T.MathUtils.clamp(Math.round((dest.x + 3.5 * Math.sin(destYawRad)) * 4) / 4, -limit, limit);
  const ry = T.MathUtils.clamp(Math.round((dest.y + 1.65) * 4) / 4, -maxWorldHeight, maxWorldHeight);
  const rz = T.MathUtils.clamp(Math.round((dest.z + 3.5 * Math.cos(destYawRad)) * 4) / 4, -limit, limit);

  let returnDest;
  if (Math.abs(sourcePiece.pitch ?? 0) > 45) {
    returnDest = {
      x: spawn.x ?? 0,
      y: spawn.y ?? 0.06,
      z: spawn.z ?? 3,
      yaw: spawn.yaw ?? 0,
    };
  } else {
    const srcYaw = sourcePiece.yaw ?? 0;
    const srcYawRad = T.MathUtils.degToRad(srcYaw);
    returnDest = {
      x: T.MathUtils.clamp(Math.round((sourcePiece.x - 3.2 * Math.sin(srcYawRad)) * 100) / 100, -limit, limit),
      y: T.MathUtils.clamp(Math.round((sourcePiece.y - sourcePiece.h * 0.5 + 0.08) * 100) / 100, -maxWorldHeight, maxWorldHeight),
      z: T.MathUtils.clamp(Math.round((sourcePiece.z - 3.2 * Math.cos(srcYawRad)) * 100) / 100, -limit, limit),
      yaw: srcYaw,
    };
  }

  return makePiece({
    name: ('Retour · ' + (sourcePiece.name || 'Portail')).slice(0, 36),
    x: rx,
    y: ry,
    z: rz,
    w: 2.5,
    h: 3.3,
    d: 1.2,
    yaw: destYaw,
    solid: false,
    sceneryId: 'transit-field',
    color: '#8ce6ff',
    teleportTo: normalizePortalDestination(returnDest),
  });
}

export function buildSkyZoneForDestination(sourcePiece, { worldSize = 240 } = {}) {
  const dest = normalizePortalDestination(sourcePiece?.teleportTo);
  if (!dest) return null;
  const limit = (worldSize || 240) / 2;
  const size = Math.min(84, maxObjectSize);
  const label = ('Zone · ' + (sourcePiece?.name || 'Portail')).slice(0, 48);
  return makePiece({
    name: ('Zone ciel · ' + (sourcePiece?.name || 'Portail')).slice(0, 36),
    x: T.MathUtils.clamp(Math.round(dest.x * 4) / 4, -limit, limit),
    y: T.MathUtils.clamp(Math.round((dest.y + 12) * 4) / 4, -maxWorldHeight, maxWorldHeight),
    z: T.MathUtils.clamp(Math.round(dest.z * 4) / 4, -limit, limit),
    w: size,
    h: 64,
    d: size,
    solid: false,
    color: '#4a0305',
    skyZone: normalizeSkyZone({
      label,
      skyColor: '#4a0305',
      fogColor: '#3a0306',
      fogNear: 4,
      fogFar: 46,
      sunPower: 0.16,
      ambientPower: 0.34,
      fadeSeconds: 1.0,
    }),
  });
}

export function drawPortalLinks(context, map, { selected, multiSelection, transform, isPieceVisible }) {
  if (!context || !map?.pieces) return;
  for (let index = 0; index < map.pieces.length; index++) {
    const piece = map.pieces[index];
    if (!isPieceVisible(index)) continue;
    const isSel = index === selected || multiSelection?.has(index);

    if (piece.skyZone && !piece.solid) {
      const [px, pz] = transform(piece.x, piece.z);
      context.save();
      context.translate(px, pz);
      context.fillStyle = piece.skyZone.skyColor || '#8855aa';
      context.font = '600 10px system-ui, sans-serif';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(piece.skyZone.label || 'Ciel', 0, 0);
      context.restore();
    }

    if (!piece.teleportTo) continue;
    const [sx, sz] = transform(piece.x, piece.z);
    const [dx, dz] = transform(piece.teleportTo.x, piece.teleportTo.z);

    // Distinct portal badge at source
    context.save();
    context.translate(sx, sz);
    context.strokeStyle = isSel ? '#fff2b0' : '#66f2ff';
    context.lineWidth = isSel ? 2 : 1.5;
    context.beginPath();
    context.moveTo(0, -6);
    context.lineTo(6, 0);
    context.lineTo(0, 6);
    context.lineTo(-6, 0);
    context.closePath();
    context.fillStyle = isSel ? '#66f2ff' : '#32b8cc';
    context.fill();
    context.stroke();
    context.restore();

    // Dashed link vector + arrow + destination marker
    context.save();
    context.strokeStyle = isSel ? 'rgba(102, 242, 255, 0.95)' : 'rgba(102, 242, 255, 0.34)';
    context.fillStyle = isSel ? '#66f2ff' : 'rgba(102, 242, 255, 0.45)';
    context.lineWidth = isSel ? 2 : 1.2;
    context.setLineDash(isSel ? [6, 4] : [3, 6]);
    context.beginPath();
    context.moveTo(sx, sz);
    context.lineTo(dx, dz);
    context.stroke();
    context.setLineDash([]);

    const dist = Math.hypot(dx - sx, dz - sz);
    if (dist > 8) {
      const angle = Math.atan2(dz - sz, dx - sx);
      const head = isSel ? 8 : 5;
      context.beginPath();
      context.moveTo(dx, dz);
      context.lineTo(dx - head * Math.cos(angle - 0.42), dz - head * Math.sin(angle - 0.42));
      context.lineTo(dx - head * Math.cos(angle + 0.42), dz - head * Math.sin(angle + 0.42));
      context.closePath();
      context.fill();
    }

    // Destination ring (+ yaw orientation tick when selected)
    context.beginPath();
    context.arc(dx, dz, isSel ? 6 : 4, 0, Math.PI * 2);
    context.stroke();
    if (isSel && Number.isFinite(piece.teleportTo.yaw)) {
      const yawRad = T.MathUtils.degToRad(piece.teleportTo.yaw);
      context.beginPath();
      context.moveTo(dx, dz);
      context.lineTo(dx - 12 * Math.sin(yawRad), dz - 12 * Math.cos(yawRad));
      context.stroke();
    }
    context.restore();
  }
}

export function createPortalEditor({
  doc = globalThis.document,
  getMap,
  getPiece,
  getCamera,
  getControls,
  addPiece,
  choose,
  remember,
  parseMap,
  setMap,
  sync,
  notice,
  focusDestination,
  setInspectorTab,
}) {
  const $ = id => doc.getElementById(id);
  const coordIds = ['portal-x', 'portal-y', 'portal-z', 'portal-yaw', 'portal-message', 'portal-style'];

  function applyPortalFromUI() {
    const piece = getPiece();
    if (!canPieceBePortal(piece)) return;
    const enabled = Boolean($('portal-enabled')?.checked);
    remember();
    if (!enabled) {
      delete piece.teleportTo;
    } else {
      const map = getMap();
      const numOr = (id, fallback) => {
        const v = $(id)?.valueAsNumber;
        return Number.isFinite(v) ? v : fallback;
      };
      const base = piece.teleportTo ?? map.spawn ?? { x: 0, y: 0.06, z: 3, yaw: 0 };
      const next = normalizePortalDestination({
        x: numOr('portal-x', base.x ?? 0),
        y: numOr('portal-y', base.y ?? 0.06),
        z: numOr('portal-z', base.z ?? 3),
        yaw: $('portal-yaw')?.value.trim() === '' ? undefined : numOr('portal-yaw', 0),
        message: $('portal-message')?.value ?? '',
        style: $('portal-style')?.value ?? 'energy',
      });
      if (next) piece.teleportTo = next;
    }
    setMap(parseMap(getMap()));
    sync();
  }

  function applyVisualFromUI() {
    const piece = getPiece();
    if (!canPieceBePortal(piece) || piece.model || piece.lamp) return;
    remember();
    if ($('portal-visual')?.checked) {
      piece.sceneryId = 'transit-field';
      piece.solid = false;
    } else if (piece.sceneryId === 'transit-field') {
      delete piece.sceneryId;
    }
    setMap(parseMap(getMap()));
    sync();
  }

  $('portal-enabled')?.addEventListener('change', () => {
    applyPortalFromUI();
    const piece = getPiece();
    if (piece?.teleportTo && $('portal-controls')) $('portal-controls').open = true;
  });

  for (const id of coordIds) {
    $(id)?.addEventListener('change', applyPortalFromUI);
  }

  $('portal-visual')?.addEventListener('change', applyVisualFromUI);

  $('portal-capture-view')?.addEventListener('click', () => {
    const piece = getPiece();
    if (!canPieceBePortal(piece)) return;
    const camera = getCamera();
    const controls = getControls();
    const next = captureViewToTeleportTo({
      target: controls?.target,
      cameraPosition: camera?.position,
      currentTeleportTo: piece.teleportTo,
    });
    if (!next) return;
    remember();
    piece.teleportTo = next;
    setMap(parseMap(getMap()));
    sync();
    if ($('portal-controls')) $('portal-controls').open = true;
    notice(`Destination capturée : X ${next.x} · Y ${next.y} · Z ${next.z} · ${next.yaw ?? 0}°.`);
  });

  $('portal-focus-dest')?.addEventListener('click', () => {
    const dest = getPiece()?.teleportTo;
    if (!dest) return notice('Active d’abord la téléportation sur cette pièce.');
    focusDestination(dest);
    notice(`Vue centrée sur la destination (${dest.x.toFixed(1)}, ${dest.y.toFixed(1)}, ${dest.z.toFixed(1)}).`);
  });

  $('portal-create-return')?.addEventListener('click', () => {
    const piece = getPiece();
    const map = getMap();
    if (!piece?.teleportTo) return notice('Configure d’abord la destination du portail.');
    if (map.pieces.length >= maxPieces) return notice('Limite de pièces atteinte.');
    const ret = buildReturnPortalPiece(piece, { spawn: map.spawn, worldSize: map.worldSize });
    if (!ret) return;
    addPiece(ret);
    setInspectorTab?.('object');
    if ($('portal-controls')) $('portal-controls').open = true;
    notice(`Portail de retour « ${ret.name} » créé à la destination.`);
  });

  $('portal-ensure-skyzone')?.addEventListener('click', () => {
    const piece = getPiece();
    const map = getMap();
    if (!piece?.teleportTo) return notice('Configure d’abord la destination du portail.');
    const existingIndex = findSkyZoneAtPoint(map.pieces, piece.teleportTo);
    if (existingIndex >= 0) {
      choose(existingIndex);
      setInspectorTab?.('object');
      if ($('sky-zone-controls')) $('sky-zone-controls').open = true;
      notice(`Zone de ciel existante sélectionnée : « ${map.pieces[existingIndex].name} ».`);
      return;
    }
    if (map.pieces.length >= maxPieces) return notice('Limite de pièces atteinte.');
    const zonePiece = buildSkyZoneForDestination(piece, { worldSize: map.worldSize });
    if (!zonePiece) return;
    addPiece(zonePiece);
    setInspectorTab?.('object');
    if ($('sky-zone-controls')) $('sky-zone-controls').open = true;
    notice(`Zone de ciel locale « ${zonePiece.name} » créée autour de la destination.`);
  });

  function createPortalAtCamera() {
    const map = getMap();
    if (map.pieces.length >= maxPieces) {
      notice('Limite de pièces atteinte.');
      return;
    }
    const piece = suggestPortalPlacement({
      target: getControls()?.target,
      cameraPosition: getCamera()?.position,
      worldSize: map.worldSize,
      spawn: map.spawn,
    });
    addPiece(piece);
    setInspectorTab?.('object');
    if ($('portal-controls')) $('portal-controls').open = true;
    notice('Portail intra-map créé. Configure sa destination dans l’inspecteur.');
  }

  function refresh() {
    const piece = getPiece();
    const details = $('portal-controls');
    if (!details) return;
    const eligible = canPieceBePortal(piece);
    details.hidden = !piece;
    const enabledEl = $('portal-enabled');
    if (enabledEl) enabledEl.disabled = !eligible;
    const tp = piece?.teleportTo ?? null;
    if (enabledEl) enabledEl.checked = Boolean(tp);
    if ($('portal-x')) $('portal-x').value = tp ? tp.x : '';
    if ($('portal-y')) $('portal-y').value = tp ? tp.y : '';
    if ($('portal-z')) $('portal-z').value = tp ? tp.z : '';
    if ($('portal-yaw')) $('portal-yaw').value = tp && Number.isFinite(tp.yaw) ? tp.yaw : '';
    if ($('portal-message')) $('portal-message').value = tp?.message ?? '';
    if ($('portal-style')) $('portal-style').value = tp?.style ?? 'energy';
    for (const id of coordIds) {
      if ($(id)) $(id).disabled = !eligible || !tp;
    }
    const visualEl = $('portal-visual');
    if (visualEl) {
      visualEl.disabled = !eligible || Boolean(piece?.model || piece?.lamp);
      visualEl.checked = Boolean(piece && piece.sceneryId === 'transit-field' && !piece.solid);
    }
    if ($('portal-capture-view')) $('portal-capture-view').disabled = !eligible;
    if ($('portal-focus-dest')) $('portal-focus-dest').disabled = !eligible || !tp;
    if ($('portal-create-return')) $('portal-create-return').disabled = !eligible || !tp;
    if ($('portal-ensure-skyzone')) $('portal-ensure-skyzone').disabled = !eligible || !tp;
    if (tp) details.open = true;
  }

  return { refresh, createPortalAtCamera };
}
