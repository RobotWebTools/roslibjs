import { beforeEach, describe, expect, it, vi } from "vitest";
import Ros from "../src/core/Ros.ts";
import Param from "../src/core/Param.ts";
import {
  isRosbridgeCallServiceMessage,
  type RosbridgeMessage,
} from "../src/types/protocol.ts";

interface ServiceCall {
  service: string;
  args: unknown;
}

/**
 * Answer every `call_service` message sent through `ros` like rosbridge would,
 * with the given response values (or a failure), and record the calls.
 */
function mockRosbridge(
  ros: Ros,
  respond: (call: ServiceCall) => { result: boolean; values: unknown },
): ServiceCall[] {
  const calls: ServiceCall[] = [];
  vi.spyOn(ros, "callOnConnection").mockImplementation(
    (message: RosbridgeMessage) => {
      if (!isRosbridgeCallServiceMessage(message) || !message.id) {
        throw new Error(`Unexpected message: ${JSON.stringify(message)}`);
      }
      const call = { service: message.service, args: message.args };
      calls.push(call);
      const { result, values } = respond(call);
      const id = message.id;
      setTimeout(() => {
        ros.emit(id, {
          op: "service_response",
          id,
          service: message.service,
          result,
          values,
        } as RosbridgeMessage);
      }, 0);
    },
  );
  return calls;
}

describe("Ros rosapi Promise API", () => {
  let ros: Ros;

  beforeEach(() => {
    ros = new Ros();
  });

  const cases: {
    name: string;
    call: (ros: Ros) => Promise<unknown>;
    service: string;
    args: unknown;
    values: unknown;
    expected: unknown;
  }[] = [
    {
      name: "getActionServersAsync",
      call: (ros) => ros.getActionServersAsync(),
      service: "rosapi/action_servers",
      args: {},
      values: { action_servers: ["/fibonacci"] },
      expected: ["/fibonacci"],
    },
    {
      name: "getTopicsAsync",
      call: (ros) => ros.getTopicsAsync(),
      service: "rosapi/topics",
      args: {},
      values: { topics: ["/chatter"], types: ["std_msgs/String"] },
      expected: { topics: ["/chatter"], types: ["std_msgs/String"] },
    },
    {
      name: "getTopicsForTypeAsync",
      call: (ros) => ros.getTopicsForTypeAsync("std_msgs/String"),
      service: "rosapi/topics_for_type",
      args: { type: "std_msgs/String" },
      values: { topics: ["/chatter"] },
      expected: ["/chatter"],
    },
    {
      name: "getServicesAsync",
      call: (ros) => ros.getServicesAsync(),
      service: "rosapi/services",
      args: {},
      values: { services: ["/add_two_ints"] },
      expected: ["/add_two_ints"],
    },
    {
      name: "getServicesForTypeAsync",
      call: (ros) => ros.getServicesForTypeAsync("std_srvs/Trigger"),
      service: "rosapi/services_for_type",
      args: { type: "std_srvs/Trigger" },
      values: { services: ["/trigger"] },
      expected: ["/trigger"],
    },
    {
      name: "getServiceRequestDetailsAsync",
      call: (ros) => ros.getServiceRequestDetailsAsync("std_srvs/SetBool"),
      service: "rosapi/service_request_details",
      args: { type: "std_srvs/SetBool" },
      values: { typedefs: [] },
      expected: { typedefs: [] },
    },
    {
      name: "getServiceResponseDetailsAsync",
      call: (ros) => ros.getServiceResponseDetailsAsync("std_srvs/SetBool"),
      service: "rosapi/service_response_details",
      args: { type: "std_srvs/SetBool" },
      values: { typedefs: [] },
      expected: { typedefs: [] },
    },
    {
      name: "getNodesAsync",
      call: (ros) => ros.getNodesAsync(),
      service: "rosapi/nodes",
      args: {},
      values: { nodes: ["/rosapi"] },
      expected: ["/rosapi"],
    },
    {
      name: "getNodeDetailsAsync",
      call: (ros) => ros.getNodeDetailsAsync("/talker"),
      service: "rosapi/node_details",
      args: { node: "/talker" },
      values: { subscribing: [], publishing: ["/chatter"], services: [] },
      expected: { subscribing: [], publishing: ["/chatter"], services: [] },
    },
    {
      name: "getParamsAsync",
      call: (ros) => ros.getParamsAsync(),
      service: "rosapi/get_param_names",
      args: {},
      values: { names: ["/use_sim_time"] },
      expected: ["/use_sim_time"],
    },
    {
      name: "getTopicTypeAsync",
      call: (ros) => ros.getTopicTypeAsync("/chatter"),
      service: "rosapi/topic_type",
      args: { topic: "/chatter" },
      values: { type: "std_msgs/String" },
      expected: "std_msgs/String",
    },
    {
      name: "getServiceTypeAsync",
      call: (ros) => ros.getServiceTypeAsync("/trigger"),
      service: "rosapi/service_type",
      args: { service: "/trigger" },
      values: { type: "std_srvs/Trigger" },
      expected: "std_srvs/Trigger",
    },
    {
      name: "getMessageDetailsAsync",
      call: (ros) => ros.getMessageDetailsAsync("std_msgs/String"),
      service: "rosapi/message_details",
      args: { type: "std_msgs/String" },
      values: {
        typedefs: [
          {
            type: "std_msgs/String",
            fieldnames: ["data"],
            fieldtypes: ["string"],
            fieldarraylen: [-1],
            examples: [],
            constnames: [],
            constvalues: [],
          },
        ],
      },
      expected: [
        {
          type: "std_msgs/String",
          fieldnames: ["data"],
          fieldtypes: ["string"],
          fieldarraylen: [-1],
          examples: [],
          constnames: [],
          constvalues: [],
        },
      ],
    },
    {
      name: "getTopicsAndRawTypesAsync",
      call: (ros) => ros.getTopicsAndRawTypesAsync(),
      service: "rosapi/topics_and_raw_types",
      args: {},
      values: {
        topics: ["/chatter"],
        types: ["std_msgs/String"],
        typedefs_full_text: ["string data"],
      },
      expected: {
        topics: ["/chatter"],
        types: ["std_msgs/String"],
        typedefs_full_text: ["string data"],
      },
    },
  ];

  it.each(cases)(
    "$name calls $service and resolves with the result",
    async ({ call, service, args, values, expected }) => {
      const calls = mockRosbridge(ros, () => ({ result: true, values }));
      await expect(call(ros)).resolves.toEqual(expected);
      expect(calls).toEqual([{ service, args }]);
    },
  );

  it.each(cases)(
    "$name rejects when the service call fails",
    async ({ call }) => {
      mockRosbridge(ros, () => ({ result: false, values: "rosapi is down" }));
      await expect(call(ros)).rejects.toThrow("rosapi is down");
    },
  );

  it("callback methods still pass the result to the callback", async () => {
    mockRosbridge(ros, () => ({
      result: true,
      values: { type: "std_msgs/String" },
    }));
    const callback = vi.fn();
    const failedCallback = vi.fn();
    ros.getTopicType("/chatter", callback, failedCallback);
    await vi.waitFor(() => {
      expect(callback).toHaveBeenCalledExactlyOnceWith("std_msgs/String");
    });
    expect(failedCallback).not.toHaveBeenCalled();
  });

  it("callback methods still call failedCallback when the call fails", async () => {
    mockRosbridge(ros, () => ({ result: false, values: "rosapi is down" }));
    const callback = vi.fn();
    const failedCallback = vi.fn();
    ros.getNodes(callback, failedCallback);
    await vi.waitFor(() => {
      expect(failedCallback).toHaveBeenCalledExactlyOnceWith(
        new Error("rosapi is down"),
      );
    });
    expect(callback).not.toHaveBeenCalled();
  });
});

describe("Param Promise API", () => {
  let ros: Ros;
  let param: Param<{ max_vel_x: number }>;

  beforeEach(() => {
    ros = new Ros();
    param = new Param({ ros, name: "/controller" });
  });

  it("getAsync resolves with the parsed value", async () => {
    const calls = mockRosbridge(ros, () => ({
      result: true,
      values: { value: '{"max_vel_x": 0.5}' },
    }));
    await expect(param.getAsync()).resolves.toEqual({ max_vel_x: 0.5 });
    expect(calls).toEqual([
      { service: "rosapi/get_param", args: { name: "/controller" } },
    ]);
  });

  it("getAsync resolves with a successful ROS 2 Jazzy response", async () => {
    mockRosbridge(ros, () => ({
      result: true,
      values: { value: '{"max_vel_x": 0.5}', successful: true, reason: "" },
    }));
    await expect(param.getAsync()).resolves.toEqual({ max_vel_x: 0.5 });
  });

  it("getAsync rejects with the reason when retrieval is unsuccessful", async () => {
    mockRosbridge(ros, () => ({
      result: true,
      values: { value: "", successful: false, reason: "Parameter not set" },
    }));
    await expect(param.getAsync()).rejects.toThrow("Parameter not set");
  });

  it("getAsync rejects when the service call fails", async () => {
    mockRosbridge(ros, () => ({ result: false, values: "rosapi is down" }));
    await expect(param.getAsync()).rejects.toThrow("rosapi is down");
  });

  it("setAsync sends the value as JSON", async () => {
    const calls = mockRosbridge(ros, () => ({ result: true, values: {} }));
    await expect(param.setAsync({ max_vel_x: 1.5 })).resolves.toEqual({});
    expect(calls).toEqual([
      {
        service: "rosapi/set_param",
        args: { name: "/controller", value: '{"max_vel_x":1.5}' },
      },
    ]);
  });

  it("setAsync rejects with the reason when setting is unsuccessful", async () => {
    mockRosbridge(ros, () => ({
      result: true,
      values: { successful: false, reason: "Read-only parameter" },
    }));
    await expect(param.setAsync({ max_vel_x: 1.5 })).rejects.toThrow(
      "Read-only parameter",
    );
  });

  it("deleteAsync deletes the param", async () => {
    const calls = mockRosbridge(ros, () => ({
      result: true,
      values: { successful: true },
    }));
    await expect(param.deleteAsync()).resolves.toEqual({ successful: true });
    expect(calls).toEqual([
      { service: "rosapi/delete_param", args: { name: "/controller" } },
    ]);
  });

  it("deleteAsync rejects with the reason when deletion is unsuccessful", async () => {
    mockRosbridge(ros, () => ({
      result: true,
      values: { successful: false, reason: "Parameter not set" },
    }));
    await expect(param.deleteAsync()).rejects.toThrow("Parameter not set");
  });

  it("callback methods still pass the result to the callback", async () => {
    mockRosbridge(ros, () => ({
      result: true,
      values: { value: '{"max_vel_x": 0.5}' },
    }));
    const callback = vi.fn();
    const failedCallback = vi.fn();
    param.get(callback, failedCallback);
    await vi.waitFor(() => {
      expect(callback).toHaveBeenCalledExactlyOnceWith({ max_vel_x: 0.5 });
    });
    expect(failedCallback).not.toHaveBeenCalled();
  });

  it("set works without a callback", async () => {
    const calls = mockRosbridge(ros, () => ({ result: true, values: {} }));
    param.set({ max_vel_x: 1.5 });
    await vi.waitFor(() => {
      expect(calls).toHaveLength(1);
    });
  });

  it("callback methods call failedCallback when the operation is unsuccessful", async () => {
    mockRosbridge(ros, () => ({
      result: true,
      values: { successful: false, reason: "Parameter not set" },
    }));
    const callback = vi.fn();
    const failedCallback = vi.fn();
    param.delete(callback, failedCallback);
    await vi.waitFor(() => {
      expect(failedCallback).toHaveBeenCalledExactlyOnceWith(
        new Error("Parameter not set"),
      );
    });
    expect(callback).not.toHaveBeenCalled();
  });
});
