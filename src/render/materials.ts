import * as THREE from 'three';
import { PAL } from './palette';

/**
 * The diorama's shared materials. Every material that can be sliced takes the Tier Slicer's clipping planes.
 * A2 patches `world` (and `prop`) with the procedural triplanar atlas; callers don't change.
 */
export interface Materials {
  /** Merged terrain + buildings: vertex colours, both sides (the slicer opens the boxes). */
  world: THREE.MeshLambertMaterial;
  /** Vertex-coloured props that the slicer cuts (ladders, lamp posts, decor). */
  prop: THREE.MeshLambertMaterial;
  /** Vertex-coloured props below the diorama that the slicer never cuts (the asfalto). */
  propFree: THREE.MeshLambertMaterial;
  windows: THREE.MeshBasicMaterial;
  tank: THREE.MeshLambertMaterial;
  tankLid: THREE.MeshLambertMaterial;
  tire: THREE.MeshLambertMaterial;
  wire: THREE.LineBasicMaterial;
  rebar: THREE.LineBasicMaterial;
  clipping: THREE.Plane[];
}

export function makeMaterials(clipping: THREE.Plane[]): Materials {
  return {
    world: new THREE.MeshLambertMaterial({ vertexColors: true, clippingPlanes: clipping, side: THREE.DoubleSide }),
    prop: new THREE.MeshLambertMaterial({ vertexColors: true, clippingPlanes: clipping }),
    propFree: new THREE.MeshLambertMaterial({ vertexColors: true }),
    windows: new THREE.MeshBasicMaterial({ clippingPlanes: clipping, toneMapped: false }),
    tank: new THREE.MeshLambertMaterial({ color: PAL.tank, clippingPlanes: clipping }),
    tankLid: new THREE.MeshLambertMaterial({ color: '#1f4f7c', clippingPlanes: clipping }),
    tire: new THREE.MeshLambertMaterial({ color: '#141414', clippingPlanes: clipping }),
    wire: new THREE.LineBasicMaterial({ color: PAL.wire, clippingPlanes: clipping }),
    rebar: new THREE.LineBasicMaterial({ color: PAL.rebar, clippingPlanes: clipping }),
    clipping,
  };
}
