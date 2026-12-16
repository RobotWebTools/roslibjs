import { describe, it, expect, vi } from "vitest";
import { EventEmitter } from "eventemitter3";
import * as ROSLIB from "../src/RosLib.ts";

describe("TFClient", function () {
  describe("dispose", function () {
    it("should not subscribe to republished topic if already disposed", function () {
      /*
       * This test makes sure we do not subscribe to the republished topic if the
       * tf client has already been disposed when we get the response (from the setup request)
       * from the server.
       */

      const dummyROS = {
        on: () => {},
        off: () => {},
        callOnConnection: () => {},
      } as unknown as ROSLIB.Ros;

      const tfclient = new ROSLIB.TFClient({ ros: dummyROS });
      tfclient.dispose();

      // Simulated a response from the server after the client is already disposed
      tfclient.processResponse({ topic_name: "/repub_1" });

      expect(tfclient.currentTopic).toBeFalsy();
    });
  });

  describe("updateGoal", function () {
    it("removes the replaced goal from the action client", function () {
      const ros = Object.assign(new EventEmitter(), {
        callOnConnection: vi.fn(),
      }) as unknown as ROSLIB.Ros;
      const tfclient = new ROSLIB.TFClient({ ros });

      for (let i = 0; i < 5; i++) {
        tfclient.updateGoal();
      }

      if (!tfclient.currentGoal) {
        throw new Error("updateGoal did not create a goal");
      }
      expect(Object.keys(tfclient.actionClient.goals)).toEqual([
        tfclient.currentGoal.goalID,
      ]);
    });
  });
});
