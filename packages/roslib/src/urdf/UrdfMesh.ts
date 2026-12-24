/**
 * @fileOverview
 * @author Benjamin Pitzer - ben.pitzer@gmail.com
 * @author Russell Toris - rctoris@wpi.edu
 */

import type Vector3 from "../math/Vector3.ts";
import { UrdfAttrs, type UrdfDefaultOptions, UrdfType } from "./UrdfTypes.ts";
import { parseVector3 } from "./UrdfUtils.ts";
import type { Nullable } from "../types/interface-types.ts";

/**
 * A Mesh element in a URDF.
 */
export default class UrdfMesh {
  type: UrdfType;
  scale: Nullable<Vector3> = null;
  filename: Nullable<string>;

  constructor({ xml }: UrdfDefaultOptions) {
    this.type = UrdfType.MESH;
    this.filename = xml.getAttribute(UrdfAttrs.Filename);

    // Check for a scale
    const scale = xml.getAttribute(UrdfAttrs.Scale);
    if (scale) {
      this.scale = parseVector3(scale);
    }
  }
}
