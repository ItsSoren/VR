// Movement model based on Another-Axiom's MIT-licensed GorillaLocomotion.
// https://github.com/Another-Axiom/GorillaLocomotion/blob/main/Player.cs
import {palmCenter, palmContactRadius} from './hand-skin.js';
import {extraGroundReach} from './player-pose.js';

const BARE_PALM_SHAPE = Object.freeze({
  vertices: [],
  faces: [],
  normals: [],
  edges: [],
  sphereRadius: palmContactRadius,
  radius: palmContactRadius,
  thickness: palmContactRadius * 2,
});

const HISTORY_SECONDS = .080;
const IDLE_RESET_SECONDS = .045;
const BREAKAWAY_SECONDS = .027;
const FAST_SLAP_SECONDS = .0115;
const MIN_SPEED_DURATION = .002;
const RELEASE_SECONDS = .06;
export const TRACKING_GAP_SECONDS = .12;
const STICK_DISTANCE = .016;
const FLOOR_LIFT_RELEASE = .003;
const FLOOR_SWEEP_MISS_STICK = .006;
const UNSTICK_DISTANCE = .55;
const FLOOR_UNSTICK_DISTANCE = .20;
const REACH_STICK_MARGIN = .12;
const CONTACT_SKIN = .003;
const MAX_CONTACT_SPEED = 40;
const SLIP_CALIBRATION_HZ = 72;

export function updateUnderSurfaceCrouch(offset, plannedY, appliedY, braced, eyeHeight, dt) {
  const limit = Math.min(.34, Math.max(0, eyeHeight + offset - .34));
  const blocked = Math.max(0, Math.min(0, appliedY) - plannedY);
  const next = braced ? offset + Math.min(blocked, dt * 2.3) : offset - dt * .65;
  return Math.max(0, Math.min(limit, next));
}

export class GorillaLocomotion {
  constructor(Vector3, hands, palmContact) {
    this.palmContact = palmContact;
    this.hands = hands.map(hand => {
      hand.anchor = new Vector3();
      hand.locomotionTarget = new Vector3();
      return {
        hand,
        previousPalm: new Vector3(), previousTarget: new Vector3(), offset: new Vector3(),
        palmTarget: new Vector3(), correction: new Vector3(), intent: new Vector3(),
        normal: new Vector3(), localNormal: new Vector3(), localAnchor: new Vector3(),
        inverseRotation: hand.mesh.quaternion.clone(),
        previousRotation: hand.mesh.quaternion.clone(), supportShape: null, supportId: null,
        released: null, releaseSurface: null, releaseTime: 0,
        reachAssist: 0, previousReachAssist: 0, contactReachAssistBase: 0,
        contactFraction: 1, contactWeight: 0, activeSpeed: 0,
        tracked: false, eligible: false, hadContact: false,
      };
    });
    this.history = Array.from({length: 32}, () => ({duration: 0, distance: new Vector3()}));
    this.result = {contacts: 0, launched: false, launchSpeed: 0};
    this.castBoxes = [];
    this.supportBoxes = [null];
    this.flight = new Vector3();
    this.from = new Vector3();
    this.to = new Vector3();
    this.hit = new Vector3();
    this.hitNormal = new Vector3();
    this.correction = new Vector3();
    this.slideTarget = new Vector3();
    this.pushDelta = new Vector3();
    this.residual = new Vector3();
    this.sweepDelta = new Vector3();
    this.downhill = new Vector3();
    this.handMotion = new Vector3();
    this.intent = new Vector3();
    this.planned = new Vector3();
    this.average = new Vector3();
    this.reset();
  }

  reset() {
    this.historyIndex = 0;
    this.clearHistory();
    for (const state of this.hands) {
      state.hand.surface = null;
      state.released = state.releaseSurface = null;
      state.releaseTime = 0;
      state.reachAssist = state.previousReachAssist = state.contactReachAssistBase = 0;
      state.tracked = state.eligible = state.hadContact = false;
    }
    this.dt = this.contacts = 0;
    this.contactFraction = 1;
    this.released = false;
    this.inWater = false;
  }

  clearHistory() {
    this.pushDuration = 0;
    this.idleDuration = 0;
    for (const sample of this.history) sample.duration = 0;
  }

  sweep(state, from, to) {
    let boxes = this.boxes;
    let ignoreContact = null;
    const motionAlong = this.handMotion.subVectors(to, from).dot(state.normal);
    if (state.releaseTime > 0 && boxes.includes(state.releaseSurface) &&
        (motionAlong >= 0 || (this.flight.dot(state.normal) > 0 && motionAlong > -.12))) {
      const surface = state.releaseSurface;
      if (surface.triMesh || surface.heightfield) {
        ignoreContact = (box, normal) => box === surface && normal.dot(state.normal) > .7;
      } else {
        this.castBoxes.length = 0;
        for (const box of boxes) if (box !== surface) this.castBoxes.push(box);
        boxes = this.castBoxes;
      }
    }
    return this.cast(state, from, to, boxes, true, ignoreContact);
  }

  cast(state, from, to, boxes, rotate = true, ignoreContact = null) {
    const {hand, supportShape, previousRotation} = state;
    const rotation = supportShape ? hand.supportRotation : hand.mesh.quaternion;
    const shape = supportShape ?? BARE_PALM_SHAPE;
    return this.palmContact(from, to, rotation, boxes, this.hit, this.hitNormal, shape,
      rotate && supportShape && state.tracked ? previousRotation : rotation, ignoreContact);
  }

  move({head, dt, inputDt = dt, gravity, settings, boxes, velocity, movement, reach, inWater = false}) {
    this.dt = dt;
    this.inputDt = inputDt;
    this.settings = settings;
    this.boxes = boxes;
    this.inWater = Boolean(inWater);
    this.contacts = 0;
    this.contactFraction = 0;
    this.released = false;
    this.intent.set(0, 0, 0);
    movement.set(0, 0, 0);
    // Exact midpoint/Verlet kinematic displacement so jump apex and reach are identical at any frame rate.
    this.flight.copy(velocity);
    if (!this.inWater) this.flight.y -= .5 * gravity * dt;
    this.flight.multiplyScalar(dt);

    let maxReach = reach;
    for (const state of this.hands) {
      const {hand, normal, offset} = state;
      const shape = hand.hasSupport ? hand.supportShape ?? null : null;
      const id = hand.hasSupport ? hand.held ?? (hand.remoteHeld || null) : null;
      if (state.supportShape !== shape || state.supportId !== id) {
        if (state.hadContact) this.clearHistory();
        state.tracked = state.hadContact = false;
        state.releaseSurface = hand.surface = null;
        state.releaseTime = 0;
        state.reachAssist = state.previousReachAssist = state.contactReachAssistBase = 0;
        state.supportShape = shape;
        state.supportId = id;
      }
      const previous = hand.surface;
      state.released = null;
      hand.surface = null;
      hand.groundContact = false;
      state.releaseTime = Math.max(0, state.releaseTime - dt);
      const lightTool = Boolean(hand.held?.toolHold);
      state.eligible = hand.valid && ((!hand.held && !hand.remoteHeld) || hand.hasSupport || lightTool) && settings.movement !== false;
      if (!state.eligible) {
        if (state.tracked && (state.hadContact || previous || state.releaseSurface)) this.clearHistory();
        state.releaseSurface = null;
        state.releaseTime = 0;
      }
      if (!hand.valid) continue;
      if (hand.hasSupport) offset.copy(hand.supportOffset);
      else if (hand.gripPosition) offset.copy(palmCenter).applyQuaternion(hand.mesh.quaternion);
      else offset.set(0, 0, 0);
      const target = hand.locomotionTarget;
      const palmTarget = state.palmTarget;
      if (!hand.hasSupport && hand.gripPosition) {
        // Compute reach & clamp in wrist-decoupled palm-center space so wrist rotation never shifts contact.
        palmTarget.subVectors(hand.target, head).add(offset);
      } else {
        palmTarget.subVectors(hand.target, head);
      }
      let reachAssist = 0, statureReach = 0, handReach = reach;
      if (state.eligible && ((!hand.held && !hand.remoteHeld) || lightTool)) {
        const rawPalmY = palmTarget.y;
        // Map the lowered controller to the longer virtual arm while keeping horizontal reach intact.
        const lower = Math.min(1, Math.max(0, (-palmTarget.y - .39) / .33));
        const lowered = lower * lower * (3 - 2 * lower);
        // Extend the lowest part of the reach without accelerating an ordinary downstroke.
        const nearFloor = Math.min(1, Math.max(0, (-palmTarget.y - .65) / .11));
        statureReach = extraGroundReach(settings.size, nearFloor * nearFloor * (3 - 2 * nearFloor));
        reachAssist = lowered * (.02 + (settings.arms ?? 5) * .016) + statureReach;
        handReach += statureReach;
        palmTarget.y -= reachAssist;
        palmTarget.clampLength(0, handReach);
        reachAssist = Math.max(0, Math.min(reachAssist, rawPalmY - palmTarget.y));
      } else {
        palmTarget.clampLength(0, handReach);
      }
      state.reachAssist = reachAssist;
      if (handReach > maxReach) maxReach = handReach;
      palmTarget.add(head);
      if (!hand.hasSupport && hand.gripPosition) {
        target.copy(palmTarget).sub(offset);
      } else {
        target.copy(palmTarget);
        if (hand.hasSupport) palmTarget.add(offset);
      }
      if (!state.eligible) continue;

      const priorActive = previous && boxes.includes(previous) && !previous.objectBody?.owner;
      const object = priorActive && previous.objectBody;
      if (object) {
        state.previousPalm.copy(state.localAnchor).applyQuaternion(object.mesh.quaternion).add(object.mesh.position);
        normal.copy(state.localNormal).applyQuaternion(object.mesh.quaternion);
      }
      if (priorActive) hand.anchor.copy(state.previousPalm).sub(offset);

      this.from.copy(target).add(offset);
      if (state.tracked) this.from.copy(state.previousPalm);
      else this.from.y += statureReach;
      this.to.copy(target).add(offset);
      if (!priorActive) this.to.add(this.flight);
      let surface = this.sweep(state, this.from, this.to);
      const contactReachAssist = state.tracked
        ? reachAssist - (priorActive ? state.contactReachAssistBase : state.previousReachAssist)
        : 0;
      let handContactFraction = 1;
      if (!priorActive && surface && state.tracked) {
        const sweep = this.sweepDelta.subVectors(this.to, this.from);
        if (contactReachAssist !== 0) sweep.y += contactReachAssist;
        const sweepLenSq = sweep.lengthSq();
        if (sweepLenSq > 1e-10) {
          const pre = this.correction.subVectors(this.hit, this.from).dot(sweep) / sweepLenSq;
          handContactFraction = Math.min(1, Math.max(0, 1 - pre));
        }
      }
      let keptPriorAnchor = false;
      if (priorActive) {
        const difference = this.correction.subVectors(target, hand.anchor);
        if (contactReachAssist !== 0) difference.y += contactReachAssist;
        const liftDistance = difference.dot(normal);
        const tangentialSq = Math.max(0, difference.lengthSq() - liftDistance * liftDistance);
        const onFloor = normal.y > .55;
        const unstickDistance = onFloor ? FLOOR_UNSTICK_DISTANCE : UNSTICK_DISTANCE;
        const overstretched = tangentialSq > unstickDistance ** 2;
        // On floors (true Gorilla Tag 2-pass feel), lifting the palm upward past FLOOR_LIFT_RELEASE
        // detaches immediately on Frame 1 instead of staying magnetically glued to the grass.
        const liftingOffFloor = !surface && onFloor && !state.supportShape && liftDistance > FLOOR_LIFT_RELEASE;
        const maxStickLift = (!surface && onFloor && !state.supportShape && tangentialSq > .015 ** 2)
          ? FLOOR_SWEEP_MISS_STICK : STICK_DISTANCE;
        const nearAnchor = !liftingOffFloor && liftDistance <= maxStickLift && !overstretched &&
          hand.anchor.distanceToSquared(head) <= (handReach + REACH_STICK_MARGIN) ** 2;
        if (nearAnchor && (!surface || (!state.supportShape && surface === previous && this.hitNormal.dot(normal) > .7))) {
          surface = previous;
          this.hit.copy(hand.anchor).add(offset);
          this.hitNormal.copy(normal);
          keptPriorAnchor = true;
        } else if (surface === previous && !nearAnchor) {
          if (liftDistance > STICK_DISTANCE) {
            surface = null;
          } else {
            // Anchor fell out of reach or overstretched tangentially: re-probe at target to avoid snapping back.
            surface = this.cast(state, this.to, this.to, this.boxes, false);
            if (surface) handContactFraction = 1;
          }
        }
        if (!surface && state.tracked) {
          state.released = previous;
          this.released = true;
        }
      }
      if (!surface) continue;

      hand.anchor.copy(this.hit).sub(offset);
      normal.copy(this.hitNormal);
      const friction = surface.friction ?? .8;
      const gripSetting = settings.grip ?? 6;
      const slideSetting = settings.slide ?? 3;
      const grip = Math.min(1, Math.max(0, friction * (gripSetting <= 5 ? .75 + gripSetting * .18 : 1.65 + (gripSetting - 5) * .09)));
      // High-friction vertical walls grip cleanly for wall-running and pinch climbing;
      // sliding occurs on low-friction/ice surfaces or when slideSetting > 3.
      const wall = Math.max(0, 1 - Math.abs(normal.y) / .28);
      const slip = Math.min(.97, Math.max(0, 1 - grip + (slideSetting - 3) * .035));
      const correction = this.correction.subVectors(hand.anchor, target);
      if (contactReachAssist !== 0) correction.y -= contactReachAssist;
      correction.addScaledVector(normal, -correction.dot(normal));
      const reachAssistDelta = state.tracked ? Math.max(0, reachAssist - state.previousReachAssist) : 0;
      const motionTarget = state.supportShape ? target : palmTarget;
      const stepDt = this.inputDt > 0 ? this.inputDt : dt;
      const pushDelta = this.pushDelta.set(0, 0, 0);
      if (state.tracked) {
        pushDelta.subVectors(state.previousTarget, motionTarget);
        if (reachAssistDelta > 0 && pushDelta.y > 0) pushDelta.y = Math.max(0, pushDelta.y - reachAssistDelta);
      }
      const tangentialPush = this.handMotion.copy(pushDelta).addScaledVector(normal, -pushDelta.dot(normal));
      const pushSpeed = stepDt > 1e-6 ? tangentialPush.length() / stepDt : 0;
      if (slip <= 0) {
        this.slideTarget.set(0, 0, 0);
      } else {
        const residualDecay = slip >= 1 ? 1 : 1 - Math.exp(SLIP_CALIBRATION_HZ * Math.log(1 - slip) * dt);
        if (keptPriorAnchor && state.tracked) {
          // Separate this frame's incremental tangential push (dimensionless traction ratio)
          // from carried-over tangential lag (continuous exponential decay over dt).
          const residual = this.residual.subVectors(correction, tangentialPush);
          this.slideTarget.copy(residual).multiplyScalar(-residualDecay).addScaledVector(tangentialPush, -slip);
        } else {
          this.slideTarget.copy(correction).multiplyScalar(-slip);
        }
      }
      if (priorActive && !this.inWater) {
        this.downhill.set(0, -1, 0).addScaledVector(normal, normal.y);
        // Resting idly on a vertical wall drifts gently downward; active wall-runs/climbs grip cleanly.
        const idleWallDrift = pushSpeed < .12 ? wall * .15 : 0;
        const slideFactor = Math.max(slip * Math.max(wall, Math.max(0, 1 - 2 * grip)), idleWallDrift);
        if (slideFactor > 0) {
          this.slideTarget.addScaledVector(this.downhill, gravity * dt * .11 * slideFactor);
        }
      }
      if (this.slideTarget.lengthSq() > 1e-12) {
        // Sweep along the contact plane before probing for support at the new point.
        this.from.copy(hand.anchor).add(offset).addScaledVector(normal, CONTACT_SKIN);
        this.to.copy(this.from).add(this.slideTarget);
        if (this.sweep(state, this.from, this.to)) this.to.copy(this.hit);
        this.from.copy(this.to);
        this.to.addScaledVector(normal, -CONTACT_SKIN * 2.5);
        this.supportBoxes[0] = surface;
        const support = this.cast(state, this.from, this.to, this.supportBoxes, false);
        if (support) {
          hand.anchor.copy(this.hit).sub(offset);
          normal.copy(this.hitNormal);
        } else if (slip > .5) {
          if (priorActive && state.tracked) {
            state.released = previous;
            this.released = true;
          }
          continue;
        }
      }
      correction.subVectors(hand.anchor, target);
      if (contactReachAssist !== 0) correction.y -= contactReachAssist;
      // Existing anchors support the palm when pressed, but lifting off does not pull the body toward the surface.
      if (priorActive && correction.dot(normal) < 0) correction.addScaledVector(normal, -correction.dot(normal));
      state.correction.copy(correction);
      if (!priorActive) state.contactReachAssistBase = state.tracked ? state.previousReachAssist : reachAssist;
      const body = surface.objectBody;
      if (body) {
        const inverse = state.inverseRotation.copy(body.mesh.quaternion).invert();
        state.localAnchor.copy(hand.anchor).add(offset).sub(body.mesh.position).applyQuaternion(inverse);
        state.localNormal.copy(normal).applyQuaternion(inverse);
      }
      hand.surface = surface;
      hand.groundContact = normal.y > .55;
      this.contacts++;
      state.contactFraction = handContactFraction;
      if (state.tracked) {
        const intent = state.intent.subVectors(state.previousTarget, motionTarget);
        // Remove artificial downward extension added by reachAssist this frame while keeping real hand push intact.
        if (reachAssistDelta > 0 && intent.y > 0) intent.y = Math.max(0, intent.y - reachAssistDelta);
        const push = intent.dot(normal);
        intent.multiplyScalar(1 - slip).addScaledVector(normal, Math.max(0, push) - push * (1 - slip));
        state.activeSpeed = stepDt > 1e-6 ? intent.length() / stepDt : 0;
      } else {
        state.intent.set(0, 0, 0);
        state.activeSpeed = stepDt > 1e-6 ? correction.length() / stepDt : 0;
      }
    }
    if (this.contacts) {
      const stepDt = this.inputDt > 0 ? this.inputDt : dt;
      const maxStep = Math.min(maxReach, Math.max(0, stepDt * MAX_CONTACT_SPEED));
      let totalWeight = 0;
      let weightedFraction = 0;
      for (const state of this.hands) {
        if (!state.hand.surface) {
          state.contactWeight = 0;
          continue;
        }
        const w = this.contacts === 1 ? 1 : (state.activeSpeed * state.activeSpeed + .04);
        state.contactWeight = w;
        totalWeight += w;
        movement.addScaledVector(state.correction, w);
        this.intent.addScaledVector(state.intent, w);
        weightedFraction += state.contactFraction * w;
      }
      const invWeight = totalWeight > 0 ? 1 / totalWeight : 1 / this.contacts;
      movement.multiplyScalar(invWeight).clampLength(0, maxStep);
      this.intent.multiplyScalar(invWeight);
      this.contactFraction = Math.min(1, Math.max(0, weightedFraction * invWeight));
      velocity.set(0, 0, 0);
    } else {
      movement.copy(this.flight);
      if (!this.inWater) velocity.y -= gravity * dt;
    }
    this.planned.copy(movement);
  }

  finish(appliedMove, velocity, viewOffsetDelta = 0) {
    const {result, dt, contacts, history} = this;
    result.contacts = contacts;
    result.launched = false;
    result.launchSpeed = 0;
    if (dt <= 0) return result;

    let hasContact = false, underSurface = false, otherSupport = false;
    for (const state of this.hands) {
      const {hand, previousPalm, previousTarget, offset} = state;
      state.tracked = state.eligible;
      state.hadContact = Boolean(hand.surface);
      if (!hand.valid) continue;
      state.previousReachAssist = state.reachAssist;
      if (state.supportShape) state.previousRotation.copy(hand.supportRotation);
      previousTarget.copy(state.supportShape ? hand.locomotionTarget : state.palmTarget).add(appliedMove);
      previousPalm.copy(hand.locomotionTarget).add(appliedMove).add(offset);
      // The next controller pose includes the new virtual crouch offset.
      previousTarget.y -= viewOffsetDelta;
      if (hand.surface) {
        previousPalm.copy(hand.anchor).add(offset);
        hasContact = true;
        if (state.normal.y < -.55) underSurface = true;
        else otherSupport = true;
      } else if (state.eligible && this.boxes?.length) {
        // Pass-2 hand placement: ensure a released/free palm never ends up embedded inside
        // forest heightfields or curved boyau triMesh geometry after body motion.
        const pass2Hit = this.cast(state, previousPalm, previousPalm, this.boxes, false);
        if (pass2Hit) {
          previousPalm.copy(this.hit);
          hand.anchor.copy(previousPalm).sub(offset);
        }
      }
    }

    if ((underSurface && !otherSupport) || (!contacts && !this.released)) {
      this.clearHistory();
      return result;
    }

    const appliedLen = appliedMove.length();
    const moving = Boolean(contacts && appliedLen > 1e-6 &&
      this.intent.dot(appliedMove) > 1e-9 * appliedLen && this.planned.dot(appliedMove) > 1e-9 * appliedLen);
    let currentSpeed = 0;
    let currentOutwardSpeed = 0;
    let currentTangentialSpeed = 0;
    let hasWallContact = false;
    let wallOutwardOk = false;
    const sampleDuration = this.inputDt * this.contactFraction;
    if (moving && sampleDuration > 1e-6) {
      this.idleDuration = 0;
      this.pushDuration += sampleDuration;
      const sample = history[this.historyIndex];
      // Window length tracks real controller contact time, even during debug slow motion.
      sample.duration = sampleDuration;
      const aligned = (this.intent.dot(appliedMove) / appliedLen) * this.contactFraction;
      sample.distance.copy(appliedMove).clampLength(0, Math.min(aligned, this.planned.length()));
      const speedDuration = Math.max(sampleDuration, MIN_SPEED_DURATION);
      currentSpeed = sample.distance.length() / speedDuration;
      for (const {hand, normal} of this.hands) {
        if (hand.surface) {
          const outward = sample.distance.dot(normal) / speedDuration;
          const tangentialSq = Math.max(0, currentSpeed * currentSpeed - outward * outward);
          currentOutwardSpeed = Math.max(currentOutwardSpeed, outward);
          currentTangentialSpeed = Math.max(currentTangentialSpeed, Math.sqrt(tangentialSq));
          if (Math.abs(normal.y) < .45) {
            hasWallContact = true;
            if (outward >= -.15) wallOutwardOk = true;
          }
        }
      }
      this.historyIndex = (this.historyIndex + 1) % history.length;
    } else if (contacts) {
      this.idleDuration += this.inputDt;
      if (this.idleDuration > IDLE_RESET_SECONDS) this.clearHistory();
    }

    let remaining = HISTORY_SECONDS;
    let coveredDuration = 0;
    this.average.set(0, 0, 0);
    for (let i = 1; i <= history.length && remaining > 0; i++) {
      const entry = history[(this.historyIndex - i + history.length) % history.length];
      if (!entry.duration) break;
      const duration = Math.min(remaining, entry.duration);
      this.average.addScaledVector(entry.distance, duration / entry.duration);
      coveredDuration += duration;
      remaining -= duration;
    }
    if (coveredDuration <= 0) {
      if (this.released && !hasContact) this.clearHistory();
      return result;
    }
    this.average.multiplyScalar(1 / Math.max(coveredDuration, MIN_SPEED_DURATION));

    if (this.settings.movement === false) return result;
    const releasedAll = this.released && !hasContact;
    if (!releasedAll && !moving) return result;

    // A launch cannot point back into the surfaces that produced it.
    for (let pass = 0; pass < 2; pass++) {
      for (const {hand, normal, released} of this.hands) {
        if (hasContact ? hand.surface : released) {
          const inward = this.average.dot(normal);
          if (inward < 0) this.average.addScaledVector(normal, -inward);
        }
      }
    }
    if (this.average.y < 0 && underSurface) this.average.y = 0;

    let isPinching = false;
    if (contacts >= 2) {
      let firstNormal = null, firstWeight = 0;
      for (const state of this.hands) {
        if (!state.hand.surface) continue;
        if (!firstNormal) {
          firstNormal = state.normal;
          firstWeight = state.contactWeight;
        } else if (firstNormal.dot(state.normal) < -.3 &&
                   Math.min(firstWeight, state.contactWeight) > .25 * Math.max(firstWeight, state.contactWeight)) {
          isPinching = true;
        }
      }
    }

    const jump = this.settings.jump ?? 5;
    const weight = this.settings.weight ?? 5;
    const speed = this.average.length();
    const releaseMinSpeed = .42 + .02 * weight;
    const breakawaySpeed = 2.2 + .04 * weight;
    const wallBreakawaySpeed = 3.2 + .04 * weight;
    const fastSlapSpeed = 4.2 + .06 * weight;
    const minOutwardBreakaway = 1.0 + .04 * weight;
    const horizontalFloorStroke = !hasWallContact &&
      currentTangentialSpeed > currentOutwardSpeed * 3.5 && currentOutwardSpeed < 1.6 &&
      speed < fastSlapSpeed;
    const isWallRunLaunch = hasWallContact && wallOutwardOk && !isPinching && (
      (this.pushDuration >= FAST_SLAP_SECONDS && speed >= fastSlapSpeed && currentSpeed >= fastSlapSpeed * .75) ||
      (this.pushDuration >= BREAKAWAY_SECONDS && speed >= wallBreakawaySpeed && currentSpeed >= wallBreakawaySpeed * .75)
    );
    const canLaunch = releasedAll
      ? speed >= releaseMinSpeed
      : isWallRunLaunch || (!horizontalFloorStroke && currentOutwardSpeed >= minOutwardBreakaway && (
          (this.pushDuration >= FAST_SLAP_SECONDS && speed >= fastSlapSpeed && currentSpeed >= fastSlapSpeed * .75) ||
          (this.pushDuration >= BREAKAWAY_SECONDS && speed >= breakawaySpeed && currentSpeed >= breakawaySpeed * .75)
        ));
    if (!canLaunch) {
      if (releasedAll) this.clearHistory();
      return result;
    }

    // True GorillaLocomotion proportional launch: ~1.20x at default (jump=5, weight=5),
    // bounded cleanly by maxJumpSpeed (~7.2 m/s at default).
    const weightScale = .85 + .03 * weight;
    const jumpMultiplier = (.95 + .05 * jump) / weightScale;
    const maxJumpSpeed = (5.2 + .40 * jump) / weightScale;
    velocity.copy(this.average).multiplyScalar(jumpMultiplier).clampLength(0, maxJumpSpeed);
    for (const state of this.hands) {
      const surface = state.hand.surface ?? state.released;
      if (surface) {
        state.releaseSurface = surface;
        state.releaseTime = RELEASE_SECONDS;
        // Keep the last safe palm position until the next sweep.
        state.hand.surface = null;
      } else {
        // Clear any stale release cooldown on the non-launching hand so wall-to-wall catches work immediately.
        state.releaseSurface = null;
        state.releaseTime = 0;
      }
    }
    this.clearHistory();
    result.launched = true;
    result.launchSpeed = velocity.length();
    return result;
  }
}
