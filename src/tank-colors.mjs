export const BABY_BODY_COLOR = '#ed84ac';
export const BABY_GUN_COLOR = '#ffb3d0';

// Las grabaciones antiguas de Baby ya guardaban su color.
export function isBabyLaika(tank) {
  return tank.ai && tank.color === BABY_BODY_COLOR;
}
