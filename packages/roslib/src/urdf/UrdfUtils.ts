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
 * Parses the vector in an attribute value.
 * @throws If it has less than three numbers, or if one of them is not a number.
 */
export function parseVector3(value: string): Vector3 {
  const [x, y, z] = parseNumbers(value);
  if (x === undefined || y === undefined || z === undefined) {
    throw new Error(`Expected three numbers, but got "${value}"`);
  }
  if (isNaN(x) || isNaN(y) || isNaN(z)) {
    throw new Error(`Expected only numbers, but got "${value}"`);
  }
  return new Vector3({ x, y, z });
}

export function parseUrdfOrigin(originElement: Element): Pose {
  // Check the XYZ
  const xyz = originElement.getAttribute(UrdfAttrs.Xyz);
  const position = xyz ? parseVector3(xyz) : new Vector3();

  // Check the RPY
  const rpy = originElement.getAttribute(UrdfAttrs.Rpy);
  let orientation = new Quaternion();
  if (rpy) {
    // Convert from RPY
    const { x: roll, y: pitch, z: yaw } = parseVector3(rpy);
    const phi = roll / 2.0;
    const the = pitch / 2.0;
    const psi = yaw / 2.0;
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
