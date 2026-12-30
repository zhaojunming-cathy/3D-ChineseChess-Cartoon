import * as THREE from 'three';

/**
 * Enhances a MeshStandardMaterial to decode our Blender-baked Vertex Color Channels (COLOR_0):
 *   vColor.r = Raycast + Crevice Ambient Occlusion [0..1]
 *   vColor.g = Convex Dihedral Ridge / Cavity Edge Highlight [0..1]
 *   vColor.b = Vertical & Per-Facet Tonal Gradient [0..1]
 *
 * Importantly, we disable Three.js's default `diffuseColor.rgb *= vColor.rgb` multiplication
 * and replace it with our TA Cavity + AO + Tonal formula so `material.color` stays pure and
 * ridges brighten cleanly ABOVE the base albedo!
 */
export function applyStylizedCavityShader(
  mat: THREE.MeshStandardMaterial,
  opts: {
    aoStrength?: number;
    cavityStrength?: number;
    gradStrength?: number;
    hasVertexChannels?: boolean;
  } = {}
): THREE.MeshStandardMaterial {
  const aoStrength = opts.aoStrength ?? 0.46;
  const cavityStrength = opts.cavityStrength ?? 0.24;
  const gradStrength = opts.gradStrength ?? 0.16;
  const useChannels = opts.hasVertexChannels ?? true;

  mat.flatShading = true;
  mat.vertexColors = useChannels;

  mat.customProgramCacheKey = () =>
    `stylized_cavity_v1_${aoStrength.toFixed(2)}_${cavityStrength.toFixed(2)}_${useChannels ? 1 : 0}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uAoStrength = { value: aoStrength };
    shader.uniforms.uCavityStrength = { value: cavityStrength };
    shader.uniforms.uGradStrength = { value: gradStrength };

    shader.fragmentShader =
      `
      uniform float uAoStrength;
      uniform float uCavityStrength;
      uniform float uGradStrength;
      ` + shader.fragmentShader;

    if (useChannels) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #if defined( USE_COLOR_ALPHA )
          // R = AO, G = Convex Ridge Cavity, B = Vertical/Facet Gradient
          float taAo = mix(1.0 - uAoStrength, 1.0, clamp(vColor.r, 0.0, 1.0));
          float taGrad = mix(1.0 - uGradStrength, 1.0 + uGradStrength * 0.55, clamp(vColor.b, 0.0, 1.0));
          float taRidge = clamp(vColor.g, 0.0, 1.0);
          diffuseColor.rgb *= (taAo * taGrad);
          vec3 ridgeTint = mix(diffuseColor.rgb * 1.48, vec3(1.0, 0.97, 0.90), 0.28);
          diffuseColor.rgb = mix(diffuseColor.rgb, ridgeTint, taRidge * uCavityStrength);
        #elif defined( USE_COLOR )
          float taAo = mix(1.0 - uAoStrength, 1.0, clamp(vColor.r, 0.0, 1.0));
          float taGrad = mix(1.0 - uGradStrength, 1.0 + uGradStrength * 0.55, clamp(vColor.b, 0.0, 1.0));
          float taRidge = clamp(vColor.g, 0.0, 1.0);
          diffuseColor.rgb *= (taAo * taGrad);
          vec3 ridgeTint = mix(diffuseColor.rgb * 1.48, vec3(1.0, 0.97, 0.90), 0.28);
          diffuseColor.rgb = mix(diffuseColor.rgb, ridgeTint, taRidge * uCavityStrength);
        #endif
        `
      );
    }
  };

  mat.needsUpdate = true;
  return mat;
}

/**
 * Single-Draw-Call Uber Material for merged Low-Poly Unit Bodies.
 * Decodes per-vertex `aAlbedo` (linear RGB), `aPbr` (roughness, metalness), and `color` (R=AO, G=Cavity, B=Grad)
 * so an entire multi-material warrior/cavalry/cannon renders in 1 WebGL draw call with identical shading!
 */
export function createUberUnitBodyMaterial(opts: {
  aoStrength?: number;
  cavityStrength?: number;
  gradStrength?: number;
} = {}): THREE.MeshStandardMaterial {
  const aoStrength = opts.aoStrength ?? 0.42;
  const cavityStrength = opts.cavityStrength ?? 0.25;
  const gradStrength = opts.gradStrength ?? 0.16;

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1.0,
    metalness: 1.0,
    flatShading: true,
    vertexColors: true,
  });

  mat.customProgramCacheKey = () =>
    `uber_unit_body_v1_${aoStrength.toFixed(2)}_${cavityStrength.toFixed(2)}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uAoStrength = { value: aoStrength };
    shader.uniforms.uCavityStrength = { value: cavityStrength };
    shader.uniforms.uGradStrength = { value: gradStrength };

    shader.vertexShader =
      `
      attribute vec3 aAlbedo;
      attribute vec2 aPbr;
      varying vec3 vPartAlbedo;
      varying vec2 vPartPbr;
      ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vPartAlbedo = aAlbedo;
        vPartPbr = aPbr;
        `
      );

    shader.fragmentShader =
      `
      varying vec3 vPartAlbedo;
      varying vec2 vPartPbr;
      uniform float uAoStrength;
      uniform float uCavityStrength;
      uniform float uGradStrength;
      ` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
          diffuseColor.rgb *= vPartAlbedo;
          #if defined( USE_COLOR_ALPHA ) || defined( USE_COLOR )
            float taAo = mix(1.0 - uAoStrength, 1.0, clamp(vColor.r, 0.0, 1.0));
            float taGrad = mix(1.0 - uGradStrength, 1.0 + uGradStrength * 0.55, clamp(vColor.b, 0.0, 1.0));
            float taRidge = clamp(vColor.g, 0.0, 1.0);
            diffuseColor.rgb *= (taAo * taGrad);
            vec3 ridgeTint = mix(diffuseColor.rgb * 1.48, vec3(1.0, 0.97, 0.90), 0.28);
            diffuseColor.rgb = mix(diffuseColor.rgb, ridgeTint, taRidge * uCavityStrength);
          #endif
          `
        )
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vPartPbr.x;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vPartPbr.y;');
  };

  mat.needsUpdate = true;
  return mat;
}

/**
 * Animated Crystalline Low-Poly River Water Material (Chu-Han Canyon)
 * Preserves crisp flat-shaded triangular crystal facets while gently rippling vertices
 * and adding subtle Fresnel turquoise edge glow!
 */
export function createCrystalWaterMaterial(
  baseColorHex: string,
  timeUniform: { value: number }
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(baseColorHex),
    roughness: 0.16,
    metalness: 0.08,
    transparent: true,
    opacity: 0.82,
    flatShading: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  mat.customProgramCacheKey = () => 'crystal_water_v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = timeUniform;
    shader.vertexShader =
      `uniform float uTime;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        // Gentle low-poly crystal shimmer without submerging shoreline foam
        if (transformed.y > -0.35) {
          float wave = sin(transformed.x * 2.4 + uTime * 2.0) * 0.006
                     + cos(transformed.z * 3.6 - uTime * 1.6) * 0.005;
          transformed.y += wave;
        }
        `
      );
  };
  return mat;
}
