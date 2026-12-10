// Movement model based on Another-Axiom's MIT-licensed GorillaLocomotion.
// https://github.com/Another-Axiom/GorillaLocomotion/blob/main/Player.cs
import {palmCenter} from './hand-skin.js';
import {extraGroundReach} from './player-pose.js';

const HISTORY_SECONDS = .065;
const IDLE_RESET_SECONDS = .028;
const BREAKAWAY_SECONDS = .027;
const FAST_SLAP_SECONDS = .013;
const MIN_SPEED_DURATION = .002;
const RELEASE_SECONDS = .08;
export const TRACKING_GAP_SECONDS = .12;
const STICK_DISTANCE = .035;
const UNSTICK_DISTANCE = .55;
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
        normal: new Vector3(), localNormal: new Vector3(), localAnchor: new Vector3(),
        inverseRotation: hand.mesh.quaternion.clone(),
        previousRotation: hand.mesh.quaternion.clone(), supportShape: null, supportId: null,
        released: null, releaseSurface: null, releaseTime: 0,
        reachAssist: 0, previousReachAssist: 0,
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
      state.reachAssist = state.previousReachAssist = 0;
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
    if (state.releaseTime > 0 && boxes.includes(state.releaseSurface) &&
        (this.handMotion.subVectors(to, from).dot(state.normal) >= 0 ||
         this.flight.dot(state.normal) > 0)) {
      this.castBoxes.length = 0;
      for (const box of boxes) if (box !== state.releaseSurface) this.castBoxes.push(box);
      boxes = this.castBoxes;
    }
    return this.cast(state, from, to, boxes);
  }

  cast(state, from, to, boxes, rotate = true) {
    const {hand, supportShape, previousRotation} = state;
    const rotation = supportShape ? hand.supportRotation : hand.mesh.quaternion;
    return this.palmContact(from, to, rotation, boxes, this.hit, this.hitNormal, supportShape ?? undefined,
      rotate && supportShape && state.tracked ? previousRotation : rotation);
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
        state.reachAssist = state.previousReachAssist = 0;
        state.supportShape = shape;
        state.supportId = id;
      }
      const previous = hand.surface;
      state.released = null;
      hand.surface = null;
      hand.groundContact = false;
      state.releaseTime = Math.max(0, state.releaseTime - dt);
      state.eligible = hand.valid && ((!hand.held && !hand.remoteHeld) || hand.hasSupport) && settings.movement !== false;
      if (!state.eligible) {
        if (state.tracked && (state.hadContact || previous || state.releaseSurface)) this.clearHistory();
        state.releaseSurface = null;
        state.releaseTime = 0;
      }
      if (!hand.valid) continue;
      const target = hand.locomotionTarget.subVectors(hand.target, head);
      let reachAssist = 0, statureReach = 0, handReach = reach;
      if (state.eligible && !hand.held && !hand.remoteHeld) {
        // Map the lowered controller to the longer virtual arm while keeping horizontal reach intact.
        const lower = Math.min(1, Math.max(0, (-target.y - .39) / .33));
        const lowered = lower * lower * (3 - 2 * lower);
        // Extend the lowest part of the reach without accelerating an ordinary downstroke.
        const nearFloor = Math.min(1, Math.max(0, (-target.y - .65) / .11));
        statureReach = extraGroundReach(settings.size, nearFloor * nearFloor * (3 - 2 * nearFloor));
        reachAssist = lowered * (.02 + (settings.arms ?? 5) * .016) + statureReach;
        handReach += statureReach;
        target.y -= reachAssist;
      }
      state.reachAssist = reachAssist;
      if (handReach > maxReach) maxReach = handReach;
      target.clampLength(0, handReach).add(head);
      if (hand.hasSupport) offset.copy(hand.supportOffset);
      else offset.copy(palmCenter).applyQuaternion(hand.mesh.quaternion);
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
      let handContactFraction = 1;
      if (!priorActive && surface && state.tracked) {
        const sweep = this.sweepDelta.subVectors(this.to, this.from);
        const sweepLenSq = sweep.lengthSq();
        if (sweepLenSq > 1e-10) {
          const pre = this.correction.subVectors(this.hit, this.from).dot(sweep) / sweepLenSq;
          handContactFraction = Math.min(1, Math.max(0, 1 - pre));
        }
      }
      let keptPriorAnchor = false;
      if (priorActive) {
        const difference = this.correction.subVectors(target, hand.anchor);
        const liftDistance = difference.dot(normal);
        const tangentialSq = Math.max(0, difference.lengthSq() - liftDistance * liftDistance);
        const overstretched = tangentialSq > UNSTICK_DISTANCE ** 2;
        const nearAnchor = liftDistance <= STICK_DISTANCE && !overstretched &&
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
      // Ordinary inclines keep a planted palm. Near-vertical contacts can still
      // slide slowly with low grip; ice keeps its own low adhesion at any angle.
      const wall = Math.max(0, 1 - Math.abs(normal.y) / .28);
      const slip = Math.min(.97, Math.max(0, 1 - grip + wall * .24 + (slideSetting - 3) * .035));
      const correction = this.correction.subVectors(hand.anchor, target);
      correction.addScaledVector(normal, -correction.dot(normal));
      const reachAssistDelta = state.tracked ? Math.max(0, reachAssist - state.previousReachAssist) : 0;
      if (slip <= 0) {
        this.slideTarget.set(0, 0, 0);
      } else {
        const residualDecay = slip >= 1 ? 1 : 1 - Math.exp(SLIP_CALIBRATION_HZ * Math.log(1 - slip) * dt);
        if (keptPriorAnchor && state.tracked) {
          // Separate this frame's incremental tangential push (dimensionless traction ratio)
          // from carried-over tangential lag (continuous exponential decay over dt).
          const pushDelta = this.pushDelta.subVectors(state.previousTarget, target);
          if (reachAssistDelta > 0 && pushDelta.y > 0) pushDelta.y = Math.max(0, pushDelta.y - reachAssistDelta);
          pushDelta.addScaledVector(normal, -pushDelta.dot(normal));
          const residual = this.residual.subVectors(correction, pushDelta);
          this.slideTarget.copy(residual).multiplyScalar(-residualDecay).addScaledVector(pushDelta, -slip);
        } else {
          this.slideTarget.copy(correction).multiplyScalar(-slip);
        }
      }
      if (priorActive && !this.inWater) {
        this.downhill.set(0, -1, 0).addScaledVector(normal, normal.y);
        this.slideTarget.addScaledVector(this.downhill, gravity * dt * .11 * slip * Math.max(wall, Math.max(0, 1 - 2 * grip)));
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
      // Existing anchors support the palm when pressed, but lifting off does not pull the body toward the surface.
      if (priorActive && correction.dot(normal) < 0) correction.addScaledVector(normal, -correction.dot(normal));
      movement.add(correction);
      const body = surface.objectBody;
      if (body) {
        const inverse = state.inverseRotation.copy(body.mesh.quaternion).invert();
        state.localAnchor.copy(hand.anchor).add(offset).sub(body.mesh.position).applyQuaternion(inverse);
        state.localNormal.copy(normal).applyQuaternion(inverse);
      }
      hand.surface = surface;
      hand.groundContact = normal.y > .55;
      this.contacts++;
      if (handContactFraction > this.contactFraction) this.contactFraction = handContactFraction;
      if (state.tracked) {
        const intent = this.handMotion.subVectors(state.previousTarget, target);
        // Remove artificial downward extension added by reachAssist this frame while keeping real hand push intact.
        if (reachAssistDelta > 0 && intent.y > 0) intent.y = Math.max(0, intent.y - reachAssistDelta);
        const push = intent.dot(normal);
        intent.multiplyScalar(1 - slip).addScaledVector(normal, Math.max(0, push) - push * (1 - slip));
        this.intent.add(intent);
      }
    }
    if (this.contacts) {
      const stepDt = this.inputDt > 0 ? this.inputDt : dt;
      const maxStep = Math.min(maxReach, Math.max(0, stepDt * MAX_CONTACT_SPEED));
      movement.multiplyScalar(1 / this.contacts).clampLength(0, maxStep);
      this.intent.multiplyScalar(1 / this.contacts);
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
      previousTarget.copy(hand.locomotionTarget).add(appliedMove);
      previousPalm.copy(previousTarget).add(offset);
      // The next controller pose includes the new virtual crouch offset.
      previousTarget.y -= viewOffsetDelta;
      if (hand.surface) {
        previousPalm.copy(hand.anchor).add(offset);
        hasContact = true;
        if (state.normal.y < -.55) underSurface = true;
        else otherSupport = true;
      }
    }

    if ((underSurface && !otherSupport) || (!contacts && !this.released)) {
      this.clearHistory();
      return result;
    }

    const appliedLen = appliedMove.length();
    const moving = Boolean(contacts && appliedLen > 1e-6 &&
      this.intent.dot(appliedMove) > 0 && this.planned.dot(appliedMove) > 0);
    let currentSpeed = 0;
    let currentOutwardSpeed = 0;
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
          currentOutwardSpeed = Math.max(currentOutwardSpeed, sample.distance.dot(normal) / speedDuration);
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
        if (hand.surface || released) {
          const inward = this.average.dot(normal);
          if (inward < 0) this.average.addScaledVector(normal, -inward);
        }
      }
    }
    if (this.average.y < 0 && underSurface) this.average.y = 0;

    const jump = this.settings.jump ?? 5;
    const weight = this.settings.weight ?? 5;
    const speed = this.average.length();
    const releaseMinSpeed = 1.0 + .03 * weight;
    const breakawaySpeed = 2.2 + .04 * weight;
    const fastSlapSpeed = 4.2 + .06 * weight;
    const minOutwardBreakaway = 1.0 + .04 * weight;
    const canLaunch = releasedAll
      ? speed >= releaseMinSpeed
      : currentOutwardSpeed >= minOutwardBreakaway && (
          (this.pushDuration >= FAST_SLAP_SECONDS && speed >= fastSlapSpeed && currentSpeed >= fastSlapSpeed * .75) ||
          (this.pushDuration >= BREAKAWAY_SECONDS && speed >= breakawaySpeed && currentSpeed >= breakawaySpeed * .75)
        );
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
      if (!surface) continue;
      state.releaseSurface = surface;
      state.releaseTime = RELEASE_SECONDS;
      // Keep the last safe palm position until the next sweep.
      state.hand.surface = null;
    }
    this.clearHistory();
    result.launched = true;
    result.launchSpeed = velocity.length();
    return result;
  }
}
