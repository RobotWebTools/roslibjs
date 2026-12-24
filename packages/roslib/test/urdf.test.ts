import { describe, it, expect } from "vitest";
import * as ROSLIB from "../src/RosLib.ts";

import { DOMParser } from "@xmldom/xmldom";
import {
  UrdfBox,
  UrdfCylinder,
  type UrdfMesh,
  UrdfSphere,
} from "../src/RosLib.ts";

const sample_urdf = function () {
  return (
    '<robot name="test_robot">' +
    '  <link name="link1">' + // test well-behaved versions of the basic shapes
    "    <visual>" +
    "      <geometry>" +
    '        <sphere radius="1" />' +
    "      </geometry>" +
    "    </visual>" +
    "  </link>" +
    '  <link name="link2">' +
    "    <visual>" +
    "      <geometry>" +
    '        <box size="0.5 0.5 0.5" />' +
    "      </geometry>" +
    "    </visual>" +
    "  </link>" +
    '  <link name="link3">' +
    "    <visual>" +
    "      <geometry>" +
    '        <cylinder radius="0.2" length="2" />' +
    "      </geometry>" +
    "    </visual>" +
    "  </link>" +
    '  <link name="link4">' + // and an extra one with a material
    "    <visual>" +
    "      <geometry>" +
    '        <box size="1 1 1" />' +
    "      </geometry>" +
    '      <material name="red">' +
    '        <color rgba="1 0 0 1" />' +
    "      </material>" +
    "    </visual>" +
    "  </link>" +
    '  <link name="link5">' + // link with referenced material and multiple visuals
    "    <visual>" +
    "      <geometry>" +
    '        <box size="1 1 1" />' +
    "      </geometry>" +
    '      <material name="blue" />' +
    "    </visual>" +
    "    <visual>" +
    "      <geometry>" +
    '        <box size="2 2 2" />' +
    "      </geometry>" +
    '      <material name="blue" />' +
    "    </visual>" +
    "  </link>" +
    '  <joint name="joint1" type="continuous">' +
    '    <parent link="link1"/>' +
    '    <child link="link2"/>' +
    "  </joint>" +
    '  <joint name="joint2" type="continuous">' +
    '    <parent link="link1"/>' +
    '    <child link="link3"/>' +
    "  </joint>" +
    '  <joint name="joint3" type="continuous">' +
    '    <parent link="link3"/>' +
    '    <child link="link4"/>' +
    "  </joint>" +
    '  <material name="blue">' +
    '    <color rgba="0 0 1 1" />' +
    "  </material>" +
    "</robot>"
  );
};

describe("URDF", function () {
  describe("parsing", function () {
    it("should load simple xml", function () {
      // http://wiki.ros.org/urdf/Tutorials/Create%20your%20own%20urdf%20file
      const urdfModel = new ROSLIB.UrdfModel({
        string: sample_urdf(),
      });

      expect(urdfModel.name).to.equal("test_robot");
    });

    it("should correctly construct visual elements", function () {
      const urdfModel = new ROSLIB.UrdfModel({
        string: sample_urdf(),
      });

      // Check all the visual elements
      expect(urdfModel.links["link1"]?.visuals.length).to.equal(1);
      if (
        !(urdfModel.links["link1"]?.visuals[0]?.geometry instanceof UrdfSphere)
      ) {
        throw new Error("Expected geometry to be an instance of UrdfSphere");
      }
      expect(urdfModel.links["link1"].visuals[0].geometry.radius).to.equal(1.0);
      if (
        !(urdfModel.links["link2"]?.visuals[0]?.geometry instanceof UrdfBox)
      ) {
        throw new Error("Expected geometry to be an instance of UrdfBox");
      }
      expect(
        urdfModel.links["link2"].visuals[0].geometry.dimension?.x,
      ).to.equal(0.5);
      expect(
        urdfModel.links["link2"].visuals[0].geometry.dimension?.y,
      ).to.equal(0.5);
      expect(
        urdfModel.links["link2"].visuals[0].geometry.dimension?.z,
      ).to.equal(0.5);
      if (
        !(
          urdfModel.links["link3"]?.visuals[0]?.geometry instanceof UrdfCylinder
        )
      ) {
        throw new Error("Expected geometry to be an instance of UrdfCylinder");
      }
      expect(urdfModel.links["link3"].visuals[0].geometry.length).to.equal(2.0);
      expect(urdfModel.links["link3"].visuals[0].geometry.radius).to.equal(0.2);

      expect(urdfModel.links["link4"]?.visuals.length).to.equal(1);
      expect(urdfModel.links["link4"]?.visuals[0]?.material?.name).to.equal(
        "red",
      );
      expect(urdfModel.links["link4"]?.visuals[0]?.material?.color?.r).to.equal(
        1.0,
      );
      expect(urdfModel.links["link4"]?.visuals[0]?.material?.color?.g).to.equal(
        0,
      );
      expect(urdfModel.links["link4"]?.visuals[0]?.material?.color?.b).to.equal(
        0,
      );
      expect(urdfModel.links["link4"]?.visuals[0]?.material?.color?.a).to.equal(
        1.0,
      );

      expect(urdfModel.links["link5"]?.visuals.length).to.equal(2);
      expect(urdfModel.links["link5"]?.visuals[0]?.material?.name).to.equal(
        "blue",
      );
      expect(urdfModel.links["link5"]?.visuals[0]?.material?.color?.r).to.equal(
        0.0,
      );
      expect(urdfModel.links["link5"]?.visuals[0]?.material?.color?.g).to.equal(
        0.0,
      );
      expect(urdfModel.links["link5"]?.visuals[0]?.material?.color?.b).to.equal(
        1.0,
      );
      expect(urdfModel.links["link5"]?.visuals[0]?.material?.color?.a).to.equal(
        1.0,
      );
    });

    it("should accept extra whitespace between and around numbers", function () {
      const { links, joints } = new ROSLIB.UrdfModel({
        string: `
          <robot name="test_robot">
            <link name="link1">
              <visual>
                <origin xyz="1  2  3" rpy=" 0 0 3.141592653589793 " />
                <geometry><box size="0.1  0.2  0.3" /></geometry>
                <material name="red"><color rgba="1.0  0.5  0.25  0.75" /></material>
              </visual>
              <visual>
                <geometry><mesh filename="a.stl" scale=" 4 5 6" /></geometry>
              </visual>
            </link>
            <joint name="joint1" type="continuous">
              <origin xyz="1
                           2
                           3" />
              <axis xyz="0 0  1 " />
            </joint>
          </robot>`,
      });

      const [box, mesh] = links["link1"]?.visuals ?? [];
      expect(box?.origin?.position).toMatchObject({ x: 1, y: 2, z: 3 });
      expect(box?.origin?.orientation.z).toBeCloseTo(1);
      expect((box?.geometry as UrdfBox).dimension).toMatchObject({
        x: 0.1,
        y: 0.2,
        z: 0.3,
      });
      expect(box?.material?.color).toMatchObject({
        r: 1,
        g: 0.5,
        b: 0.25,
        a: 0.75,
      });
      expect((mesh?.geometry as UrdfMesh).scale).toMatchObject({
        x: 4,
        y: 5,
        z: 6,
      });

      const joint = joints["joint1"];
      expect(joint?.origin.position).toMatchObject({ x: 1, y: 2, z: 3 });
      expect(joint?.axis).toMatchObject({ x: 0, y: 0, z: 1 });
    });

    const parseVisual = (content: string) =>
      new ROSLIB.UrdfModel({
        string: `
          <robot name="test_robot">
            <link name="link1"><visual>${content}</visual></link>
          </robot>`,
      }).links["link1"]?.visuals[0];

    it("should accept absent vectors", function () {
      const box = parseVisual("<origin /><geometry><box /></geometry>");
      expect(box?.origin).toEqual(new ROSLIB.Pose());
      expect((box?.geometry as UrdfBox).dimension).toBeNull();

      const mesh = parseVisual("<geometry><mesh /></geometry>");
      expect((mesh?.geometry as UrdfMesh).scale).toBeNull();
    });

    it.each([
      ["1 2", "Expected three numbers"],
      ["1 2 abc", "Expected only numbers"],
    ])("should throw on the malformed vector %j", function (value, message) {
      for (const content of [
        `<origin xyz="${value}" />`,
        `<origin rpy="${value}" />`,
        `<geometry><box size="${value}" /></geometry>`,
        `<geometry><mesh scale="${value}" /></geometry>`,
      ]) {
        expect(() => parseVisual(content)).toThrow(message);
      }
    });

    it("is ignorant to the xml node", function () {
      const parser = new DOMParser();
      const xml = parser.parseFromString(sample_urdf(), "text/xml");
      const robotXml = xml.documentElement;
      expect(robotXml?.getAttribute("name")).to.equal("test_robot");
    });
  });
});
