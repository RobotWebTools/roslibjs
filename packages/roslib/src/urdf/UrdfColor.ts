/**
 * @fileOverview
 * @author Benjamin Pitzer - ben.pitzer@gmail.com
 * @author Russell Toris - rctoris@wpi.edu
 */

import { UrdfAttrs, type UrdfDefaultOptions } from "./UrdfTypes.ts";
import { parseNumbers } from "./UrdfUtils.ts";

/**
 * A Color element in a URDF.
 */
export default class UrdfColor {
  /**
   * Color Red, [0, 1]
   */
  r = 0.0;
  /**
   * Color Green, [0, 1]
   */
  g = 0.0;
  /**
   * Color Blue, [0, 1]
   */
  b = 0.0;
  /**
   * Alpha/Opacity, [0, 1]
   */
  a = 1.0;

  constructor({ xml }: UrdfDefaultOptions) {
    // Parse the xml string
    const [r, g, b, a] = parseNumbers(xml.getAttribute(UrdfAttrs.Rgba));
    if (
      r === undefined ||
      g === undefined ||
      b === undefined ||
      a === undefined
    ) {
      return;
    }

    this.r = r;
    this.g = g;
    this.b = b;
    this.a = a;
  }
}
