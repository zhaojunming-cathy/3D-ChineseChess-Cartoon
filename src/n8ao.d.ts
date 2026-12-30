/// <reference types="vite/client" />

declare module 'n8ao' {
  import * as THREE from 'three';
  import { Pass } from 'postprocessing';

  export interface N8AOConfiguration {
    aoRadius: number;
    distanceFalloff: number;
    intensity: number;
    color: THREE.Color;
    aoSamples?: number;
    denoiseSamples?: number;
    denoiseRadius?: number;
    halfRes?: boolean;
  }

  export class N8AOPostPass extends Pass {
    public configuration: N8AOConfiguration;
    constructor(
      scene: THREE.Scene,
      camera: THREE.Camera,
      width?: number,
      height?: number
    );
  }
}
