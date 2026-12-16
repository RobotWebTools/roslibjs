import { describe, it, expect, vi } from "vitest";
import Action from "../src/core/Action.ts";
import Ros from "../src/core/Ros.ts";
import { GoalStatus } from "../src/core/GoalStatus.ts";

function makeAction(ros: Ros) {
  return new Action<
    { target: number },
    { current: number },
    { result: number }
  >({
    ros,
    name: "/test_action",
    actionType: "test_msgs/TestAction",
  });
}

describe("Action listener cleanup", () => {
  describe("sendGoal", () => {
    it("keeps the listener while feedback arrives and removes it on result", () => {
      const ros = new Ros();
      const action = makeAction(ros);
      const resultCallback = vi.fn();
      const feedbackCallback = vi.fn();

      const id = action.sendGoal(
        { target: 1 },
        resultCallback,
        feedbackCallback,
      );
      if (!id) {
        throw new Error("sendGoal did not return an id");
      }
      expect(ros.listenerCount(id)).toBe(1);

      ros.emit(id, {
        op: "action_feedback",
        id,
        action: action.name,
        values: { current: 1 },
      });
      expect(feedbackCallback).toHaveBeenCalledOnce();
      expect(ros.listenerCount(id)).toBe(1);

      ros.emit(id, {
        op: "action_result",
        id,
        action: action.name,
        values: { result: 2 },
        status: GoalStatus.STATUS_SUCCEEDED,
        result: true,
      });
      expect(resultCallback).toHaveBeenCalledExactlyOnceWith({ result: 2 });
      expect(ros.listenerCount(id)).toBe(0);
    });

    it("removes the listener when the goal fails", () => {
      const ros = new Ros();
      const action = makeAction(ros);
      const failedCallback = vi.fn();

      const id = action.sendGoal(
        { target: 1 },
        vi.fn(),
        undefined,
        failedCallback,
      );
      if (!id) {
        throw new Error("sendGoal did not return an id");
      }

      ros.emit(id, {
        op: "action_result",
        id,
        action: action.name,
        values: "aborted",
        status: GoalStatus.STATUS_ABORTED,
        result: false,
      });
      expect(failedCallback).toHaveBeenCalledOnce();
      expect(ros.listenerCount(id)).toBe(0);
    });

    it("does not leak listeners across many goals", () => {
      const ros = new Ros();
      const action = makeAction(ros);
      const ids: string[] = [];
      for (let i = 0; i < 100; i++) {
        const id = action.sendGoal({ target: i }, vi.fn());
        if (!id) {
          throw new Error("sendGoal did not return an id");
        }
        ids.push(id);
        ros.emit(id, {
          op: "action_result",
          id,
          action: action.name,
          values: { result: i },
          status: GoalStatus.STATUS_SUCCEEDED,
          result: true,
        });
      }

      expect(ros.eventNames().filter((name) => ids.includes(name))).toEqual([]);
    });
  });

  describe("advertise", () => {
    function sendGoalToServer(
      ros: Ros,
      action: ReturnType<typeof makeAction>,
      id: string,
    ) {
      ros.emit(action.name, {
        op: "send_action_goal",
        id,
        action: action.name,
        action_type: action.actionType,
        args: { target: 1 },
      });
    }

    it("removes the goal listener on unadvertise", () => {
      const ros = new Ros();
      const action = makeAction(ros);

      action.advertise(vi.fn(), vi.fn());
      expect(ros.listenerCount(action.name)).toBe(1);

      action.unadvertise();
      expect(ros.listenerCount(action.name)).toBe(0);
    });

    it("does not register duplicate goal listeners when re-advertised", () => {
      const ros = new Ros();
      const action = makeAction(ros);
      const actionCallback = vi.fn();

      action.advertise(actionCallback, vi.fn());
      action.unadvertise();
      action.advertise(actionCallback, vi.fn());
      expect(ros.listenerCount(action.name)).toBe(1);

      sendGoalToServer(ros, action, "goal-1");
      expect(actionCallback).toHaveBeenCalledOnce();
    });

    it.each([
      [
        "setSucceeded",
        (action: ReturnType<typeof makeAction>, id: string) => {
          action.setSucceeded(id, { result: 1 });
        },
      ],
      [
        "setCanceled",
        (action: ReturnType<typeof makeAction>, id: string) => {
          action.setCanceled(id, { result: 1 });
        },
      ],
      [
        "setFailed",
        (action: ReturnType<typeof makeAction>, id: string) => {
          action.setFailed(id);
        },
      ],
    ])("removes the cancel listener after %s", (_name, finish) => {
      const ros = new Ros();
      const action = makeAction(ros);
      const cancelCallback = vi.fn();

      action.advertise(vi.fn(), cancelCallback);
      sendGoalToServer(ros, action, "goal-1");
      expect(ros.listenerCount("goal-1")).toBe(1);

      ros.emit("goal-1", {
        op: "cancel_action_goal",
        id: "goal-1",
        action: action.name,
      });
      expect(cancelCallback).toHaveBeenCalledExactlyOnceWith("goal-1");

      finish(action, "goal-1");
      expect(ros.listenerCount("goal-1")).toBe(0);
    });

    it("removes outstanding cancel listeners on unadvertise", () => {
      const ros = new Ros();
      const action = makeAction(ros);

      action.advertise(vi.fn(), vi.fn());
      sendGoalToServer(ros, action, "goal-1");
      sendGoalToServer(ros, action, "goal-2");
      expect(ros.listenerCount("goal-1")).toBe(1);
      expect(ros.listenerCount("goal-2")).toBe(1);

      action.unadvertise();
      expect(ros.listenerCount("goal-1")).toBe(0);
      expect(ros.listenerCount("goal-2")).toBe(0);
    });
  });
});
