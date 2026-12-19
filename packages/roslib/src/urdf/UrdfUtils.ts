/********** Utility Methods for parsing Joint **********/
import type { Element, Node } from "@xmldom/xmldom";
import Pose from "../math/Pose.ts";
import Quaternion from "../math/Quaternion.ts";
import Vector3 from "../math/Vector3.ts";
import { UrdfAttrs } from "./UrdfTypes.ts";
import type { Nullable } from "../types/interface-types.ts";

/**
 * Parses the numbers in an attribute value. Like in urdfdom, they can have any
 * amount of whitespace between and around them.
 */
export function parseNumbers(value: Nullable<string>): number[] {
  return value?.match(/\S+/g)?.map(parseFloat) ?? [];
}

/**
 * Parses the vector in an attribute value, null if it has less than three numbers.
 */
export function parseVector3(value: Nullable<string>): Nullable<Vector3> {
  const [x, y, z] = parseNumbers(value);
  if (x === undefined || y === undefined || z === undefined) {
    return null;
  }
  return new Vector3({ x, y, z });
}

export function parseUrdfOrigin(originElement: Element): Pose {
  // Check the XYZ
  const position =
    parseVector3(originElement.getAttribute(UrdfAttrs.Xyz)) ?? new Vector3();

  // Check the RPY
  const rpy = parseVector3(originElement.getAttribute(UrdfAttrs.Rpy));
  let orientation = new Quaternion();
  if (rpy) {
    // Convert from RPY
    const phi = rpy.x / 2.0;
    const the = rpy.y / 2.0;
    const psi = rpy.z / 2.0;
    const x =
      Math.sin(phi) * Math.cos(the) * Math.cos(psi) -
      Math.cos(phi) * Math.sin(the) * Math.sin(psi);
    const y =
      Math.cos(phi) * Math.sin(the) * Math.cos(psi) +
      Math.sin(phi) * Math.cos(the) * Math.sin(psi);
    const z =
      Math.cos(phi) * Math.cos(the) * Math.sin(psi) -
      Math.sin(phi) * Math.sin(the) * Math.cos(psi);
    const w =
      Math.cos(phi) * Math.cos(the) * Math.cos(psi) +
      Math.sin(phi) * Math.sin(the) * Math.sin(psi);

    orientation = new Quaternion({
      x: x,
      y: y,
      z: z,
      w: w,
    });
    orientation.normalize();
  }

  return new Pose({
    position: position,
    orientation: orientation,
  });
}

export function isElement(node: Node): node is Element {
  // Node.ELEMENT_TYPE = 1
  return node.nodeType === 1;
}
