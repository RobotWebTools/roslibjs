/**
 * @fileOverview
 * @author Benjamin Pitzer - ben.pitzer@gmail.com
 * @author Russell Toris - rctoris@wpi.edu
 */

import type Vector3 from "../math/Vector3.ts";
import { UrdfAttrs, UrdfType, type UrdfDefaultOptions } from "./UrdfTypes.ts";
import { parseVector3 } from "./UrdfUtils.ts";
import type { Nullable } from "../types/interface-types.ts";

/**
 * A Box element in a URDF.
 */
export default class UrdfBox {
  type: UrdfType;
  dimension: Nullable<Vector3> = null;

  constructor({ xml }: UrdfDefaultOptions) {
    this.type = UrdfType.BOX;
    this.dimension = parseVector3(xml.getAttribute(UrdfAttrs.Size));
  }
}
