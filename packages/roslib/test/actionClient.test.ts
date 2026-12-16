import { describe, it, expect, vi } from "vitest";
import { EventEmitter } from "eventemitter3";
import ActionClient from "../src/actionlib/ActionClient.ts";
import Goal from "../src/actionlib/Goal.ts";
import type Ros from "../src/core/Ros.ts";

function makeRos() {
  return Object.assign(new EventEmitter(), {
    callOnConnection: vi.fn(),
  }) as unknown as Ros & EventEmitter;
}

function status(id: string, statusCode: number) {
  return {
    goal_id: { stamp: { secs: 0, nsecs: 0 }, id },
    status: statusCode,
    text: "",
  };
}

describe("ActionClient goal tracking", () => {
  it("stops routing messages to a goal once its result arrives", () => {
    const ros = makeRos();
    const client = new ActionClient<
      { order: number },
      { sequence: number[] },
      { sequence: number[] }
    >({
      ros,
      serverName: "/fibonacci",
      actionName: "actionlib_tutorials/FibonacciAction",
    });
    const goal = new Goal({ actionClient: client, goalMessage: { order: 3 } });
    const onStatus = vi.fn();
    const onResult = vi.fn();
    goal.on("status", onStatus);
    goal.on("result", onResult);

    ros.emit("/fibonacci/result", {
      op: "publish",
      topic: "/fibonacci/result",
      msg: { status: status(goal.goalID, 3), result: { sequence: [0, 1, 1] } },
    });
    expect(onResult).toHaveBeenCalledExactlyOnceWith({ sequence: [0, 1, 1] });
    expect(onStatus).toHaveBeenCalledOnce();

    ros.emit("/fibonacci/status", {
      op: "publish",
      topic: "/fibonacci/status",
      msg: {
        header: { seq: 0, stamp: { secs: 0, nsecs: 0 }, frame_id: "" },
        status_list: [status(goal.goalID, 3)],
      },
    });
    ros.emit("/fibonacci/result", {
      op: "publish",
      topic: "/fibonacci/result",
      msg: { status: status(goal.goalID, 3), result: { sequence: [0, 1, 1] } },
    });
    expect(onStatus).toHaveBeenCalledOnce();
    expect(onResult).toHaveBeenCalledOnce();
  });
});
