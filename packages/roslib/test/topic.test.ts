import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { EventEmitter } from "eventemitter3";
import Topic from "../src/core/Topic.ts";
import type Ros from "../src/core/Ros.ts";
import type {
  RosbridgeMessage,
  RosbridgeQosProfile,
} from "../src/types/protocol.ts";

const qos: RosbridgeQosProfile = {
  history: "keep_last",
  depth: 5,
  reliability: "best_effort",
  durability: "transient_local",
  deadline: { secs: 1, nsecs: 500000000 },
  lifespan: "infinite",
};

describe("Topic", () => {
  let mockRos: Ros & EventEmitter;
  let callOnConnection: ReturnType<
    typeof vi.fn<(msg: RosbridgeMessage) => void>
  >;

  /** All messages sent to the server with the given op, as they go over the wire */
  function sent(op: string): Record<string, unknown>[] {
    return callOnConnection.mock.calls
      .map(
        ([msg]) => JSON.parse(JSON.stringify(msg)) as Record<string, unknown>,
      )
      .filter((msg) => msg["op"] === op);
  }

  beforeEach(() => {
    callOnConnection = vi.fn<(msg: RosbridgeMessage) => void>();
    mockRos = Object.assign(new EventEmitter(), {
      callOnConnection,
    }) as unknown as Ros & EventEmitter;
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  function makeTopic(
    options: { qos?: RosbridgeQosProfile; reconnect_on_close?: boolean } = {},
  ) {
    return new Topic({
      ros: mockRos,
      name: "/chatter",
      messageType: "std_msgs/msg/String",
      ...options,
    });
  }

  it("sends the qos profile when advertising", () => {
    makeTopic({ qos }).advertise();

    const [advertise] = sent("advertise");
    expect(advertise).toMatchObject({
      topic: "/chatter",
      type: "std_msgs/msg/String",
      qos,
    });
  });

  it("does not send the legacy latch/queue_size fields alongside qos", () => {
    makeTopic({ qos }).advertise();

    const [advertise] = sent("advertise");
    expect(advertise).not.toHaveProperty("latch");
    expect(advertise).not.toHaveProperty("queue_size");
  });

  it("sends the qos profile when subscribing", () => {
    makeTopic({ qos }).subscribe(() => undefined);

    const [subscribe] = sent("subscribe");
    expect(subscribe).toMatchObject({
      topic: "/chatter",
      type: "std_msgs/msg/String",
      qos,
    });
  });

  it("advertises with qos before the first publish", () => {
    const topic = makeTopic({ qos });
    topic.publish({ data: "hello" });
    topic.publish({ data: "again" });

    expect(sent("advertise")).toHaveLength(1);
    expect(sent("advertise")[0]).toMatchObject({ qos });
    expect(sent("publish")).toHaveLength(2);
    // QoS belongs to the advertisement; the publish messages don't repeat it
    for (const publish of sent("publish")) {
      expect(publish).not.toHaveProperty("qos");
    }
  });

  it("passes an empty profile through to request full system-default QoS", () => {
    makeTopic({ qos: {} }).advertise();

    expect(sent("advertise")[0]).toHaveProperty("qos", {});
  });

  it("omits the qos field when no profile is given", () => {
    const topic = makeTopic();
    topic.advertise();
    topic.subscribe(() => undefined);

    expect(sent("advertise")[0]).not.toHaveProperty("qos");
    expect(sent("subscribe")[0]).not.toHaveProperty("qos");
    // Old servers still get the legacy fields
    expect(sent("advertise")[0]).toMatchObject({
      latch: false,
      queue_size: 100,
    });
  });

  it("re-sends the qos profile when re-advertising after reconnect", () => {
    makeTopic({ qos }).advertise();

    mockRos.emit("close");

    expect(sent("advertise")).toHaveLength(2);
    expect(sent("advertise")[1]).toMatchObject({ qos });
  });

  it("re-sends the qos profile when re-subscribing after reconnect", () => {
    makeTopic({ qos }).subscribe(() => undefined);

    mockRos.emit("close");

    expect(sent("subscribe")).toHaveLength(2);
    expect(sent("subscribe")[1]).toMatchObject({ qos });
  });

  it("removes all message listeners when unsubscribing without a callback", () => {
    const topic = makeTopic();
    const first = vi.fn();
    const second = vi.fn();
    topic.subscribe(first);
    topic.subscribe(second);

    topic.unsubscribe();

    expect(topic.listeners("message")).toHaveLength(0);
    expect(sent("unsubscribe")).toHaveLength(1);

    // Re-subscribing the same Topic must not revive the old callbacks
    const third = vi.fn();
    topic.subscribe(third);
    mockRos.emit("/chatter", {
      op: "publish",
      topic: "/chatter",
      msg: { data: "hello" },
    });
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    expect(third).toHaveBeenCalledTimes(1);
    expect(third).toHaveBeenCalledWith({ data: "hello" });
  });

  it("keeps other listeners when unsubscribing a single callback", () => {
    const topic = makeTopic();
    const first = vi.fn();
    const second = vi.fn();
    topic.subscribe(first);
    topic.subscribe(second);

    topic.unsubscribe(first);

    expect(topic.listeners("message")).toEqual([second]);
    // Still subscribed at the rosbridge level for the remaining listener
    expect(sent("unsubscribe")).toHaveLength(0);
  });

  it("still emits 'unsubscribe' when unsubscribing without a callback", () => {
    const topic = makeTopic();
    const onUnsubscribe = vi.fn();
    topic.on("unsubscribe", onUnsubscribe);
    topic.subscribe(() => undefined);

    topic.unsubscribe();

    expect(onUnsubscribe).toHaveBeenCalledTimes(1);
  });

  describe("close listeners", () => {
    it("removes the reconnect listener on unsubscribe", () => {
      const topic = makeTopic();
      topic.subscribe(() => undefined);
      expect(mockRos.listenerCount("close")).toBe(1);

      topic.unsubscribe();
      expect(mockRos.listenerCount("close")).toBe(0);
    });

    it("removes the reconnect listener on unadvertise", () => {
      const topic = makeTopic();
      topic.advertise();
      expect(mockRos.listenerCount("close")).toBe(1);

      topic.unadvertise();
      expect(mockRos.listenerCount("close")).toBe(0);
    });

    it("keeps re-advertising after unsubscribing a topic that also publishes", () => {
      const topic = makeTopic();
      topic.subscribe(() => undefined);
      topic.advertise();
      expect(mockRos.listenerCount("close")).toBe(2);

      topic.unsubscribe();
      expect(mockRos.listenerCount("close")).toBe(1);

      mockRos.emit("close");
      expect(sent("subscribe")).toHaveLength(1);
      expect(sent("advertise")).toHaveLength(2);
    });

    it("keeps re-subscribing after unadvertising a topic that also subscribes", () => {
      const topic = makeTopic();
      topic.subscribe(() => undefined);
      topic.advertise();

      topic.unadvertise();
      expect(mockRos.listenerCount("close")).toBe(1);

      mockRos.emit("close");
      expect(sent("subscribe")).toHaveLength(2);
      expect(sent("advertise")).toHaveLength(1);
    });

    it("does not accumulate close listeners across advertise cycles without reconnect_on_close", () => {
      const topic = makeTopic({ reconnect_on_close: false });
      for (let i = 0; i < 10; i++) {
        topic.advertise();
        topic.unadvertise();
      }
      expect(mockRos.listenerCount("close")).toBe(0);

      topic.advertise();
      mockRos.emit("close");
      expect(topic.isAdvertised).toBe(false);
      expect(mockRos.listenerCount("close")).toBe(0);

      topic.advertise();
      expect(topic.isAdvertised).toBe(true);
      expect(mockRos.listenerCount("close")).toBe(1);
    });
  });
});
