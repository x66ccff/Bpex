import * as THREE from 'three';

// Lighting / atmosphere — warm late-afternoon desert (Kings-Canyon-like)
export const SUN_DIR = new THREE.Vector3(-0.52, 0.56, -0.64).normalize();
export const SUN_COLOR = new THREE.Color(1.0, 0.89, 0.72);
export const SUN_INTENSITY = 4.6;
export const SKY = {
  zenith: new THREE.Color(0.045, 0.27, 0.55),
  horizon: new THREE.Color(0.72, 0.72, 0.70),
  ground: new THREE.Color(0.36, 0.24, 0.15),
};
export const FOG = {
  color: 0x9dbbd6, // crisp Kings Canyon warm desert haze
  sunColor: 0xffce96,
  density: 0.0028,
  falloff: 0.011,
  base: -5,
  max: 0.92,
};
export const WORLD = {
  half: 190, // playable radius-ish (square half extent)
  wall: 205, // canyon wall start radius
};
