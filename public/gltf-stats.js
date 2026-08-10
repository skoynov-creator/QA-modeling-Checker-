import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

function parseGltf(arrayBuffer) {
  return new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.parse(arrayBuffer, '', resolve, reject);
  });
}

window.matchpointGltfStats = {
  async analyze(arrayBuffer) {
    const gltf = await parseGltf(arrayBuffer);
    const scene = gltf.scene || (gltf.scenes && gltf.scenes[0]);

    const box = new THREE.Box3().setFromObject(scene);
    const size = new THREE.Vector3();
    box.getSize(size);

    let triangles = 0;
    let vertices = 0;
    const materialIds = new Set();
    const textureSizes = new Set();

    scene.traverse((obj) => {
      if (obj.isMesh && obj.geometry) {
        const geo = obj.geometry;
        const posAttr = geo.attributes && geo.attributes.position;
        const posCount = posAttr ? posAttr.count : 0;
        vertices += posCount;
        triangles += geo.index ? geo.index.count / 3 : posCount / 3;

        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => {
          if (!m) return;
          materialIds.add(m.uuid);
          ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap'].forEach((key) => {
            const tex = m[key];
            if (tex && tex.image && tex.image.width) {
              textureSizes.add(`${tex.image.width}x${tex.image.height}`);
            }
          });
        });
      }
    });

    return {
      dimensions: { x: size.x, y: size.y, z: size.z },
      triangles: Math.round(triangles),
      vertices,
      materialCount: materialIds.size,
      textureSizes: Array.from(textureSizes)
    };
  }
};
