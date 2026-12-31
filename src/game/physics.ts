import type {
  PhysicsConfig,
  PlayerEventType,
  PlayerInputFrame,
  PlayerState,
  Rect,
  SolidSurface,
} from './types';

/**
 * Pure, DOM-free physics & movement solver.
 * Handles snappy acceleration, air control, variable jump height,
 * coyote time, jump buffering, corner correction, omnidirectional dashing,
 * and AABB collision resolution with swept substepping.
 */

export function moveToward(current: number, target: number, maxDelta: number): number {
  if (current < target) {
    return Math.min(current + maxDelta, target);
  }
  if (current > target) {
    return Math.max(current - maxDelta, target);
  }
  return target;
}

export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Shortest-arc exponential angle smoothing so aiming never spins 350° across ±π.
 */
export function dampAngle(current: number, target: number, rate: number, dt: number): number {
  const diff = normalizeAngle(target - current);
  const t = 1 - Math.exp(-rate * dt);
  return normalizeAngle(current + diff * t);
}

export function damp(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/**
 * Resolves the omnidirectional dash unit vector:
 *  1. If any WASD / Arrow movement key is held, dash strictly in that direction.
 *  2. Otherwise, dash toward the mouse cursor in world coordinates.
 *  3. Fallback to horizontal facing direction if mouse sits exactly on player center.
 */
export function computeDashDirection(
  playerCenterX: number,
  playerCenterY: number,
  moveX: number,
  moveY: number,
  mouseWorldX: number,
  mouseWorldY: number,
  facing: 1 | -1
): { x: number; y: number } {
  if (moveX !== 0 || moveY !== 0) {
    const len = Math.hypot(moveX, moveY);
    return { x: moveX / len, y: moveY / len };
  }

  const dx = mouseWorldX - playerCenterX;
  const dy = mouseWorldY - playerCenterY;
  const dist = Math.hypot(dx, dy);
  if (dist > 4) {
    return { x: dx / dist, y: dy / dist };
  }

  return { x: facing, y: 0 };
}

/**
 * Checks whether an AABB shifted down by 1px touches any walkable solid surface.
 */
export function checkGrounded(rect: Rect, solids: readonly SolidSurface[]): boolean {
  const probe: Rect = {
    x: rect.x + 1,
    y: rect.y + rect.h,
    w: rect.w - 2,
    h: 1.5,
  };
  for (let i = 0; i < solids.length; i++) {
    const s = solids[i];
    if (s.kind === 'ceiling') continue;
    if (rectsOverlap(probe, s)) {
      return true;
    }
  }
  return false;
}

/**
 * Checks left/right vertical wall contact (walls, cover blocks, or thick solids)
 * for smooth wall-slide friction and wall-jumping.
 */
export function detectWallContact(rect: Rect, solids: readonly SolidSurface[]): -1 | 0 | 1 {
  const probeLeft: Rect = { x: rect.x - 2.2, y: rect.y + 4, w: 2.2, h: rect.h - 8 };
  const probeRight: Rect = { x: rect.x + rect.w, y: rect.y + 4, w: 2.2, h: rect.h - 8 };

  for (let i = 0; i < solids.length; i++) {
    const s = solids[i];
    if (s.kind === 'ceiling' || s.kind === 'floor') continue;
    // Skip thin floating platforms so ledge edges never feel sticky
    if (s.kind === 'platform' && s.h < 28) continue;
    if (rectsOverlap(probeRight, s)) return 1;
    if (rectsOverlap(probeLeft, s)) return -1;
  }
  return 0;
}

/**
 * Spring-damped weapon weight solver:
 *  - `weaponAngle` tracks `aimAngle` with crisp rotational lag on fast mouse flicks.
 *  - `weaponKickPos` kicks backward along the barrel axis and springs cleanly back to rest.
 */
export function updateWeaponSpring(player: PlayerState, dt: number): void {
  if (dt <= 0) return;

  const curAngle = player.weaponAngle ?? player.aimAngle;
  let angVel = player.weaponAngVel ?? 0;
  const angleErr = normalizeAngle(player.aimAngle - curAngle);
  const angStiffness = 540;
  const angDamping = 26;
  angVel += (angleErr * angStiffness - angVel * angDamping) * dt;
  // Clamp wild oscillation on extreme frame spikes
  angVel = Math.max(-28, Math.min(28, angVel));
  player.weaponAngVel = angVel;
  player.weaponAngle = normalizeAngle(curAngle + angVel * dt);

  let kickPos = player.weaponKickPos ?? 0;
  let kickVel = player.weaponKickVel ?? 0;
  const kickStiffness = 420;
  const kickDamping = 24;
  kickVel += (-kickPos * kickStiffness - kickVel * kickDamping) * dt;
  kickPos += kickVel * dt;
  if (Math.abs(kickPos) < 0.02 && Math.abs(kickVel) < 0.5) {
    kickPos = 0;
    kickVel = 0;
  }
  player.weaponKickPos = Math.max(-3, Math.min(18, kickPos));
  player.weaponKickVel = kickVel;
}

/**
 * Applies a crisp backward recoil impulse to the spring-damped weapon barrel.
 */
export function kickWeaponSpring(player: PlayerState, strength: number): void {
  player.weaponKickVel = (player.weaponKickVel ?? 0) + strength * 135;
  player.weaponKickPos = Math.min(14, (player.weaponKickPos ?? 0) + strength * 3.2);
}

/**
 * Moves the player horizontally and resolves collisions against solids.
 */
function resolveHorizontal(
  player: PlayerState,
  dx: number,
  solids: readonly SolidSurface[],
  events: PlayerEventType[]
): void {
  player.x += dx;
  player.onWall = 0;

  for (let i = 0; i < solids.length; i++) {
    const s = solids[i];
    if (!rectsOverlap(player, s)) continue;

    if (dx > 0) {
      if (player.vx > 180) {
        events.push({
          type: 'wall_bump',
          x: s.x,
          y: player.y + player.h * 0.5,
          side: 1,
          impactSpeed: player.vx,
        });
      }
      player.x = s.x - player.w;
      player.vx = 0;
      player.onWall = 1;
    } else if (dx < 0) {
      if (player.vx < -180) {
        events.push({
          type: 'wall_bump',
          x: s.x + s.w,
          y: player.y + player.h * 0.5,
          side: -1,
          impactSpeed: Math.abs(player.vx),
        });
      }
      player.x = s.x + s.w;
      player.vx = 0;
      player.onWall = -1;
    }
  }
}

/**
 * Attempts Celeste-style horizontal corner correction when rising and barely clipping
 * the edge of a solid underside. Returns true if nudged cleanly past the obstacle.
 */
function tryHeadCornerCorrection(
  player: PlayerState,
  obstacle: SolidSurface,
  maxNudge: number,
  solids: readonly SolidSurface[]
): boolean {
  if (maxNudge <= 0 || obstacle.kind === 'ceiling') return false;

  const overlapLeft = player.x + player.w - obstacle.x;
  const overlapRight = obstacle.x + obstacle.w - player.x;

  // Barely clipped the left corner of the platform underside
  if (overlapLeft > 0 && overlapLeft <= maxNudge) {
    const candidate: Rect = {
      x: obstacle.x - player.w - 0.1,
      y: player.y,
      w: player.w,
      h: player.h,
    };
    const blocked = solids.some((s) => s !== obstacle && rectsOverlap(candidate, s));
    if (!blocked) {
      player.x = candidate.x;
      return true;
    }
  }

  // Barely clipped the right corner of the platform underside
  if (overlapRight > 0 && overlapRight <= maxNudge) {
    const candidate: Rect = {
      x: obstacle.x + obstacle.w + 0.1,
      y: player.y,
      w: player.w,
      h: player.h,
    };
    const blocked = solids.some((s) => s !== obstacle && rectsOverlap(candidate, s));
    if (!blocked) {
      player.x = candidate.x;
      return true;
    }
  }

  return false;
}

/**
 * Moves the player vertically and resolves floor/ceiling collisions with corner correction.
 */
function resolveVertical(
  player: PlayerState,
  dy: number,
  solids: readonly SolidSurface[],
  config: PhysicsConfig,
  wasGrounded: boolean,
  events: PlayerEventType[]
): void {
  player.y += dy;

  for (let i = 0; i < solids.length; i++) {
    const s = solids[i];
    if (!rectsOverlap(player, s)) continue;

    if (dy > 0) {
      const impact = player.vy;
      player.y = s.y - player.h;
      player.vy = 0;
      player.grounded = true;
      player.isJumping = false;
      if (!wasGrounded && impact > 90) {
        events.push({
          type: 'land',
          x: player.x + player.w * 0.5,
          y: player.y + player.h,
          impactSpeed: impact,
        });
      }
    } else if (dy < 0) {
      // Only apply corner correction when moving upward (not dashing straight down)
      if (tryHeadCornerCorrection(player, s, config.cornerCorrectionPx, solids)) {
        continue;
      }
      player.y = s.y + s.h;
      player.vy = 0;
    }
  }
}

/**
 * Advances the player simulation by one clamped timestep `dt`.
 * Returns discrete gameplay events (jump, land, dash, step, etc.) so audio,
 * particles, and camera shake stay completely decoupled from physics math.
 */
export function stepPlayerPhysics(
  player: PlayerState,
  input: PlayerInputFrame,
  solids: readonly SolidSurface[],
  config: PhysicsConfig,
  dt: number,
  gravityScale = 1,
  speedMult = 1,
  modifiers?: { airControlMult?: number; wallJumpBoost?: number; spiderGrip?: boolean }
): PlayerEventType[] {
  const airControlMult = modifiers?.airControlMult ?? 1;
  const wallJumpBoost = modifiers?.wallJumpBoost ?? 1;
  const spiderGrip = Boolean(modifiers?.spiderGrip);
  const events: PlayerEventType[] = [];
  if (dt <= 0) return events;

  const wasGrounded = player.grounded;
  const prevDashCooldown = player.dashCooldownTimer;
  const wallJumpLock = Math.max(0, (player.wallJumpLockTimer ?? 0) - dt);
  player.wallJumpLockTimer = wallJumpLock;

  // 1. Tick timers
  if (player.grounded) {
    player.coyoteTimer = config.coyoteTime;
    player.wallCoyoteTimer = 0;
    player.lastWallDir = 0;
    player.airJumpsLeft = player.airJumpsMax ?? 0;
  } else {
    player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
    player.wallCoyoteTimer = Math.max(0, (player.wallCoyoteTimer ?? 0) - dt);
  }

  // Refresh wall contact coyote window when airborne
  const preWallContact = !player.grounded ? detectWallContact(player, solids) : 0;
  if (preWallContact !== 0) {
    player.lastWallDir = preWallContact;
    player.wallCoyoteTimer = config.wallCoyoteTime;
  }

  if (input.jumpPressed) {
    player.jumpBufferTimer = config.jumpBufferTime;
  } else {
    player.jumpBufferTimer = Math.max(0, player.jumpBufferTimer - dt);
  }

  if (input.dashPressed) {
    player.dashBufferTimer = config.dashBufferTime;
  } else {
    player.dashBufferTimer = Math.max(0, player.dashBufferTimer - dt);
  }

  const maxDashes = Math.max(1, player.dashChargesMax ?? 1);
  if (typeof player.dashCharges !== 'number') {
    player.dashCharges = player.dashCooldownTimer <= 0 ? maxDashes : 0;
  }
  if (player.dashCooldownTimer > 0) {
    player.dashCooldownTimer = Math.max(0, player.dashCooldownTimer - dt);
    if (prevDashCooldown > 0 && player.dashCooldownTimer === 0) {
      player.dashCharges = Math.min(maxDashes, player.dashCharges + 1);
      if (player.dashCharges < maxDashes) {
        // Keep recharging next charge
        player.dashCooldownTimer = config.dashCooldown;
      } else {
        player.dashRechargeFlash = 1;
        events.push({
          type: 'dash_ready',
          x: player.x + player.w * 0.5,
          y: player.y + player.h * 0.5,
        });
      }
    }
  }

  // 2. Update facing & target aim angle
  if (input.moveX !== 0 && player.dashTimer <= 0 && wallJumpLock <= 0) {
    player.facing = input.moveX > 0 ? 1 : -1;
  }
  const cx = player.x + player.w * 0.5;
  const cy = player.y + player.h * 0.44;
  if (input.hasMouseMoved) {
    player.targetAimAngle = Math.atan2(input.mouseWorld.y - cy, input.mouseWorld.x - cx);
  } else if (input.moveX !== 0 || input.moveY !== 0) {
    player.targetAimAngle = Math.atan2(input.moveY, input.moveX);
  } else {
    player.targetAimAngle = player.facing === 1 ? 0 : Math.PI;
  }
  player.aimAngle = dampAngle(player.aimAngle, player.targetAimAngle, config.aimSmoothRate, dt);

  // 3. Trigger buffered Dash (if charge available and not currently dashing)
  if (player.dashBufferTimer > 0 && player.dashCharges > 0 && player.dashTimer <= 0) {
    const dir = computeDashDirection(
      cx,
      cy,
      input.moveX,
      input.moveY,
      input.mouseWorld.x,
      input.mouseWorld.y,
      player.facing
    );
    player.dashDirX = dir.x;
    player.dashDirY = dir.y;
    player.dashTimer = config.dashDuration;
    player.dashCharges = Math.max(0, player.dashCharges - 1);
    if (player.dashCooldownTimer <= 0) {
      player.dashCooldownTimer = config.dashCooldown;
    }
    player.dashBufferTimer = 0;
    player.ghostSpawnTimer = 0;
    player.vx = dir.x * config.dashSpeed;
    player.vy = dir.y * config.dashSpeed;
    player.isJumping = false;
    player.coyoteTimer = 0;
    if (Math.abs(dir.x) > 0.1) {
      player.facing = dir.x > 0 ? 1 : -1;
    }

    // Crisp kinetic stretch aligned with dash axis
    if (Math.abs(dir.x) >= Math.abs(dir.y)) {
      player.scaleX = 1.32;
      player.scaleY = 0.74;
    } else {
      player.scaleX = 0.74;
      player.scaleY = 1.32;
    }
    player.aimRecoilKick = 1;

    events.push({
      type: 'dash',
      x: cx,
      y: player.y + player.h * 0.5,
      dirX: dir.x,
      dirY: dir.y,
    });
  }

  // 4. Execute either Dash motion or standard platformer motion
  player.wallSliding = false;
  player.wallSlideDir = 0;
  player.isBraking = false;

  if (player.dashTimer > 0) {
    // Suspend gravity during dash
    player.vx = player.dashDirX * config.dashSpeed;
    player.vy = player.dashDirY * config.dashSpeed;
    player.dashTimer -= dt;

    // Allow dash-jump cancel when grounded or inside coyote window for slick tech
    if (player.jumpBufferTimer > 0 && (player.grounded || player.coyoteTimer > 0)) {
      player.dashTimer = 0;
      player.jumpBufferTimer = 0;
      player.coyoteTimer = 0;
      player.vy = -config.jumpVelocity;
      player.vx = Math.sign(player.dashDirX || player.facing) * config.maxRunSpeed * 1.35;
      player.grounded = false;
      player.isJumping = true;
      player.scaleX = 0.8;
      player.scaleY = 1.24;
      events.push({
        type: 'jump',
        x: player.x + player.w * 0.5,
        y: player.y + player.h,
        fromCoyote: false,
      });
    } else if (player.dashTimer <= 0) {
      player.dashTimer = 0;
      // Preserve smooth exit momentum at the end of the dash
      player.vx *= config.dashEndMomentumX;
      if (player.vy < 0) {
        player.vy *= config.dashEndMomentumYUp;
      } else {
        player.vy = Math.min(player.vy, config.dashEndMaxFallY);
      }
      events.push({
        type: 'dash_end',
        x: player.x + player.w * 0.5,
        y: player.y + player.h * 0.5,
      });
    }
  } else {
    // Standard horizontal acceleration / momentum-conserving air drag / turn-around snap
    const atApex =
      !player.grounded && Math.abs(player.vy) < config.apexVelocityThreshold && input.jumpHeld;
    const maxSpeed = config.maxRunSpeed * speedMult * (atApex ? config.apexSpeedBoost : 1);
    const effectiveMoveX = wallJumpLock > 0 ? 0 : input.moveX;
    const targetVx = effectiveMoveX * maxSpeed;

    const reversing =
      effectiveMoveX !== 0 && Math.sign(player.vx) !== 0 && Math.sign(player.vx) !== effectiveMoveX;
    player.isBraking =
      (effectiveMoveX === 0 && Math.abs(player.vx) > 95) ||
      (reversing && Math.abs(player.vx) > 95);

    if (!player.grounded && Math.abs(player.vx) > maxSpeed && !reversing) {
      // Conserve high-speed momentum (dash, jump pad, knockback, recoil boost) via smooth exponential air drag
      const dragged = player.vx * Math.exp(-config.airDrag * dt);
      if (effectiveMoveX === 0) {
        player.vx = dragged;
      } else if (Math.sign(player.vx) === effectiveMoveX) {
        // Gentle blend toward max run speed while holding same direction
        player.vx = Math.abs(dragged) < maxSpeed ? effectiveMoveX * maxSpeed : dragged;
      } else {
        player.vx = dragged;
      }
    } else if (wallJumpLock > 0) {
      // Preserve crisp outward wall-kick arc during brief lock window
      player.vx *= Math.exp(-config.airDrag * 0.65 * dt);
    } else {
      let accel: number;
      if (effectiveMoveX === 0) {
        accel = player.grounded ? config.groundDecel : config.airDecel;
      } else if (player.grounded && reversing) {
        accel = config.groundTurnAccel;
      } else {
        accel = player.grounded ? config.groundAccel : config.airAccel * airControlMult;
      }
      player.vx = moveToward(player.vx, targetVx, accel * dt);
    }

    // Buffered + Coyote Ground Jump
    const wallCoyoteDir = (player.wallCoyoteTimer ?? 0) > 0 ? (player.lastWallDir ?? 0) : 0;
    if (player.jumpBufferTimer > 0 && (player.grounded || player.coyoteTimer > 0)) {
      const fromCoyote = !player.grounded && player.coyoteTimer > 0;
      player.vy = -config.jumpVelocity;
      player.grounded = false;
      player.isJumping = true;
      player.coyoteTimer = 0;
      player.jumpBufferTimer = 0;
      player.scaleX = 0.8;
      player.scaleY = 1.24;

      events.push({
        type: 'jump',
        x: player.x + player.w * 0.5,
        y: player.y + player.h,
        fromCoyote,
      });
    } else if (player.jumpBufferTimer > 0 && !player.grounded && wallCoyoteDir !== 0) {
      // Crisp Angled Wall-Jump Kick (boosted by Overclocked Legs / instant launch with Spider Grip)
      const kickMult = spiderGrip ? Math.max(1.12, wallJumpBoost) : wallJumpBoost;
      player.vx = -wallCoyoteDir * config.wallJumpVelX * kickMult;
      player.vy = -config.wallJumpVelY * (spiderGrip ? 1.06 : Math.min(1.15, 0.5 + 0.5 * wallJumpBoost));
      player.facing = (-wallCoyoteDir) as 1 | -1;
      player.wallJumpLockTimer = spiderGrip ? config.wallJumpLockTime * 0.45 : config.wallJumpLockTime;
      player.wallCoyoteTimer = 0;
      player.lastWallDir = 0;
      player.jumpBufferTimer = 0;
      player.isJumping = true;
      player.scaleX = 0.76;
      player.scaleY = 1.28;
      player.tiltAngle = -wallCoyoteDir * 0.22;

      events.push({
        type: 'wall_jump',
        x: wallCoyoteDir === 1 ? player.x + player.w : player.x,
        y: player.y + player.h * 0.55,
        side: wallCoyoteDir,
      });
    } else if (player.jumpBufferTimer > 0 && !player.grounded && (player.airJumpsLeft ?? 0) > 0) {
      // Trickster extra mid-air jump
      player.airJumpsLeft -= 1;
      player.vy = -config.jumpVelocity * 0.94;
      player.jumpBufferTimer = 0;
      player.isJumping = true;
      player.scaleX = 0.78;
      player.scaleY = 1.26;
      events.push({
        type: 'air_jump',
        x: player.x + player.w * 0.5,
        y: player.y + player.h,
      });
    }

    // Variable jump height cut when jump is released early while ascending
    if (
      input.jumpReleased &&
      player.isJumping &&
      player.vy < config.jumpCutMinVelocity
    ) {
      player.vy *= config.jumpCutMultiplier;
      player.isJumping = false;
    }

    // Asymmetric gravity with apex hang + wall-slide friction
    if (!player.grounded) {
      let g = (player.vy < 0 ? config.gravityRise : config.gravityFall) * gravityScale;
      if (atApex) {
        g *= config.apexGravityMultiplier;
      }
      const maxFall = gravityScale < 1 ? config.maxFallSpeed * 0.65 : config.maxFallSpeed;
      player.vy = Math.min(player.vy + g * dt, maxFall);

      const wallContact = detectWallContact(player, solids);
      const pressingIntoWall = wallContact !== 0 && input.moveX === wallContact;
      if (wallContact !== 0 && pressingIntoWall && player.vy > 0 && wallJumpLock <= 0) {
        player.wallSliding = true;
        player.wallSlideDir = wallContact;
        player.lastWallDir = wallContact;
        player.wallCoyoteTimer = config.wallCoyoteTime;
        if (spiderGrip) {
          player.vy = 0;
        } else {
          player.vy = moveToward(player.vy, config.wallSlideMaxSpeed, config.wallSlideFriction * dt);
          if (player.vy > config.wallSlideMaxSpeed) {
            player.vy = config.wallSlideMaxSpeed;
          }
        }
        player.wallSlideSparkTimer = (player.wallSlideSparkTimer ?? 0) - dt;
        if (player.wallSlideSparkTimer <= 0) {
          player.wallSlideSparkTimer = 0.068;
          events.push({
            type: 'wall_slide',
            x: wallContact === 1 ? player.x + player.w : player.x,
            y: player.y + player.h * 0.35 + Math.random() * 14,
            side: wallContact,
          });
        }
      } else {
        player.wallSlideSparkTimer = 0.02;
      }
    }
  }

  // 5. Substep collision resolution so high-speed dashes never tunnel
  const moveXDist = player.vx * dt;
  const moveYDist = player.vy * dt;
  const maxDisp = Math.max(Math.abs(moveXDist), Math.abs(moveYDist));
  const substeps = Math.max(1, Math.ceil(maxDisp / 8));
  const subDx = moveXDist / substeps;
  const subDy = moveYDist / substeps;

  let landedThisFrame = false;
  for (let s = 0; s < substeps; s++) {
    resolveHorizontal(player, subDx, solids, events);
    const prevGround = player.grounded;
    player.grounded = false;
    resolveVertical(player, subDy, solids, config, prevGround || wasGrounded, events);
    if (player.grounded) {
      landedThisFrame = true;
    }
  }

  // Confirm resting contact even when vy === 0
  if (!landedThisFrame && player.vy >= 0 && player.dashTimer <= 0) {
    player.grounded = checkGrounded(player, solids);
  }

  if (player.grounded && player.vy >= 0) {
    player.isJumping = false;
  }

  // 6. Squash & stretch recovery + dynamic body lean (incl. hard-brake tilt) + weapon spring
  player.scaleX = damp(player.scaleX, 1, 18, dt);
  player.scaleY = damp(player.scaleY, 1, 18, dt);
  player.aimRecoilKick = damp(player.aimRecoilKick, 0, 14, dt);
  player.dashRechargeFlash = Math.max(0, player.dashRechargeFlash - dt * 3.2);

  let targetTilt: number;
  if (player.dashTimer > 0) {
    targetTilt = player.dashDirX * 0.2;
  } else if (player.wallSliding && player.wallSlideDir) {
    // Lean slightly into the wall while sliding down
    targetTilt = player.wallSlideDir * 0.14;
  } else if (player.isBraking) {
    // Lean sharply backward when braking or reversing hard
    targetTilt = -Math.sign(player.vx) * Math.min(0.22, (Math.abs(player.vx) / config.maxRunSpeed) * 0.19);
  } else {
    targetTilt = Math.max(
      -0.24,
      Math.min(0.24, (player.vx / config.maxRunSpeed) * (player.grounded ? 0.13 : 0.17))
    );
  }
  player.tiltAngle = damp(player.tiltAngle, targetTilt, 16, dt);
  updateWeaponSpring(player, dt);

  player.breathPhase += dt * 3.1;

  if (player.grounded && Math.abs(player.vx) > 45 && player.dashTimer <= 0) {
    player.walkDistance += Math.abs(player.vx) * dt;
    if (player.walkDistance >= 46) {
      player.walkDistance -= 46;
      events.push({
        type: 'step',
        x: player.x + player.w * 0.5,
        y: player.y + player.h,
        facing: player.facing,
      });
    }
  } else {
    player.walkDistance = 28; // Quick first step when starting to run
  }

  return events;
}
