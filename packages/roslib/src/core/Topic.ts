/**
 * @fileOverview
 * @author Brandon Alexander - baalexander@gmail.com
 */

import { EventEmitter } from "eventemitter3";
import Service from "./Service.ts";
import type Ros from "./Ros.ts";
import {
  isRosbridgePublishMessage,
  type RosbridgeAdvertiseMessage,
  type RosbridgeMessage,
  type RosbridgeQosProfile,
  type RosbridgeSubscribeMessage,
} from "../types/protocol.ts";
import type { rosapi } from "../types/rosapi.ts";
import { v4 as uuidv4 } from "uuid";

/**
 * Options for {@link Topic}. `qos` is mutually exclusive with the legacy
 * `latch` and `queue_size` options.
 */
export type TopicOptions = {
  /** The topic name, like '/cmd_vel'. */
  name: string;
  /** The message type, like 'std_msgs/String'. */
  messageType: string;
  /** The type of compression to use, like 'png', 'cbor', or 'cbor-raw'. Defaults to 'none'. */
  compression?: string;
  /** The rate (in ms in between messages) at which to throttle the topics. Defaults to 0. */
  throttle_rate?: number;
  /** The queue length at bridge side used when subscribing. Defaults to 0. */
  queue_length?: number;
  /** Enable resubscription and readvertisement on close event. Defaults to true. */
  reconnect_on_close?: boolean;
} & (
  | {
      /** QoS profile used for both advertising and subscribing. Requires rosbridge protocol >= 2.1.0 (ROS 2); older servers ignore it and use their default QoS. */
      qos?: RosbridgeQosProfile;
      latch?: never;
      queue_size?: never;
    }
  | {
      qos?: never;
      /** Latch the topic when publishing. Defaults to false. */
      latch?: boolean;
      /** The queue created at bridge side for re-publishing webtopics. Defaults to 100. */
      queue_size?: number;
    }
);

/**
 * Publish and/or subscribe to a topic in ROS.
 *
 * Emits the following events:
 *  * 'warning' - If there are any warning during the Topic creation.
 *  * 'message' - The message data from rosbridge.
 */
export default class Topic<T = unknown> extends EventEmitter<{
  message: [T];
  warning: [string];
  unsubscribe: undefined;
  unadvertise: undefined;
}> {
  isAdvertised = false;
  ros: Ros;
  name: string;
  messageType: string;
  compression: string;
  throttle_rate: number;
  latch: boolean;
  queue_size: number;
  queue_length: number;
  qos?: RosbridgeQosProfile;
  reconnect_on_close: boolean;
  #subscribeCloseListener: (() => void) | null = null;
  #advertiseCloseListener: (() => void) | null = null;
  subscribeId: string | null = null;
  advertiseId?: string;
  /**
   * @param options - Topic configuration.
   */
  constructor({
    ros,
    name,
    messageType,
    compression = "none",
    throttle_rate = 0,
    latch = false,
    queue_size = 100,
    queue_length = 0,
    qos,
    reconnect_on_close = true,
  }: TopicOptions & { ros: Ros }) {
    super();

    this.ros = ros;
    this.name = name;
    this.messageType = messageType;
    this.compression = compression;
    this.throttle_rate = throttle_rate;
    this.latch = latch;
    this.queue_size = queue_size;
    this.queue_length = queue_length;
    this.qos = qos;
    this.reconnect_on_close = reconnect_on_close;

    // Check for valid compression types
    if (
      this.compression &&
      this.compression !== "png" &&
      this.compression !== "cbor" &&
      this.compression !== "cbor-raw" &&
      this.compression !== "none"
    ) {
      this.emit(
        "warning",
        `${
          this.compression
        } compression is not supported. No compression will be used.`,
      );
      this.compression = "none";
    }

    // Check if throttle rate is negative
    if (this.throttle_rate < 0) {
      this.emit(
        "warning",
        `${this.throttle_rate.toString()} is not allowed. Set to 0`,
      );
      this.throttle_rate = 0;
    }
  }

  #resendOnClose(
    message: RosbridgeSubscribeMessage | RosbridgeAdvertiseMessage,
  ) {
    let waitingForReconnect = false;
    const listener = () => {
      if (!waitingForReconnect) {
        waitingForReconnect = true;
        this.ros.callOnConnection(message);
        this.ros.once("connection", () => {
          waitingForReconnect = false;
        });
      }
    };
    this.ros.on("close", listener);
    return listener;
  }

  #messageCallback = (data: RosbridgeMessage) => {
    if (isRosbridgePublishMessage<T>(data)) {
      this.emit("message", data.msg);
    } else {
      throw new Error(
        `Unexpected message on topic channel: ${JSON.stringify(data)}`,
      );
    }
  };
  /**
   * Every time a message is published for the given topic, the callback
   * will be called with the message object.
   *
   * @param callback - Function with the following params:
   */
  subscribe(callback: (message: T) => void) {
    this.on("message", callback);

    if (this.subscribeId) {
      return;
    }
    this.ros.on(this.name, this.#messageCallback);
    this.subscribeId = `subscribe:${this.name}:${uuidv4()}`;

    const message: RosbridgeSubscribeMessage = {
      op: "subscribe",
      id: this.subscribeId,
      type: this.messageType,
      topic: this.name,
      compression: this.compression,
      throttle_rate: this.throttle_rate,
      queue_length: this.queue_length,
      qos: this.qos,
    };
    this.ros.callOnConnection(message);
    if (this.reconnect_on_close) {
      this.#subscribeCloseListener = this.#resendOnClose(message);
    }
  }
  /**
   * Unregister as a subscriber for the topic. Unsubscribing will stop
   * and remove all subscribe callbacks. To remove a callback, you must
   * explicitly pass the callback function in.
   *
   * @param [callback] - The callback to unregister, if
   *     provided and other listeners are registered the topic won't
   *     unsubscribe, just stop emitting to the passed listener. If not
   *     provided, all subscribe callbacks are removed.
   */
  unsubscribe(callback?: Parameters<EventEmitter["off"]>[1]) {
    if (callback) {
      this.off("message", callback);
      // If there is any other callbacks still subscribed don't unsubscribe
      if (this.listeners("message").length) {
        return;
      }
    } else {
      // Without a callback, remove every subscribe callback so that
      // re-subscribing this Topic does not revive stale listeners.
      // Only "message" listeners are removed, so "unsubscribe" and
      // "warning" listeners registered by the client are kept.
      this.removeAllListeners("message");
    }
    if (!this.subscribeId) {
      return;
    }
    this.ros.off(this.name, this.#messageCallback);
    if (this.#subscribeCloseListener) {
      this.ros.off("close", this.#subscribeCloseListener);
      this.#subscribeCloseListener = null;
    }
    this.emit("unsubscribe");
    this.ros.callOnConnection({
      op: "unsubscribe",
      id: this.subscribeId,
      topic: this.name,
    });
    this.subscribeId = null;
  }
  /**
   * Register as a publisher for the topic.
   */
  advertise() {
    if (this.isAdvertised) {
      return;
    }
    this.advertiseId = `advertise:${this.name}:${uuidv4()}`;
    const message: RosbridgeAdvertiseMessage = {
      op: "advertise",
      id: this.advertiseId,
      type: this.messageType,
      topic: this.name,
      ...(this.qos
        ? { qos: this.qos }
        : // Without a QoS profile, fall back to the legacy fields for
          // compatibility with rosbridge servers that predate QoS support.
          // eslint-disable-next-line @typescript-eslint/no-deprecated
          { latch: this.latch, queue_size: this.queue_size }),
    };
    this.ros.callOnConnection(message);
    this.isAdvertised = true;

    if (this.reconnect_on_close) {
      this.#advertiseCloseListener = this.#resendOnClose(message);
    } else {
      const listener = () => {
        this.#advertiseCloseListener = null;
        this.isAdvertised = false;
      };
      this.#advertiseCloseListener = listener;
      this.ros.once("close", listener);
    }
  }
  /**
   * Unregister as a publisher for the topic.
   */
  unadvertise() {
    if (!this.isAdvertised) {
      return;
    }
    if (this.#advertiseCloseListener) {
      this.ros.off("close", this.#advertiseCloseListener);
      this.#advertiseCloseListener = null;
    }
    this.emit("unadvertise");
    this.ros.callOnConnection({
      op: "unadvertise",
      id: this.advertiseId,
      topic: this.name,
    });
    this.isAdvertised = false;
  }
  /**
   * Publish the message.
   *
   * @param message - The message to publish.
   */
  publish(message: T) {
    if (!this.isAdvertised) {
      this.advertise();
    }

    this.ros.callOnConnection({
      op: "publish",
      id: `publish:${this.name}:${uuidv4()}`,
      topic: this.name,
      msg: message,
    });
  }

  /**
   * Retrieves list of publishers for this topic.
   *
   * @param callback - Function with the following params:
   *   * publishers - The list of publishers.
   * @param [failedCallback] - The callback function when the service call failed.
   */
  getPublishers(
    callback: (publishers: string[]) => void,
    failedCallback: (error: string) => void = console.error,
  ) {
    const publishersClient = new Service<
      rosapi.PublishersRequest,
      rosapi.PublishersResponse
    >({
      ros: this.ros,
      name: "/rosapi/publishers",
      serviceType: "rosapi/Publishers",
    });

    const request = {
      topic: this.name,
    };
    publishersClient.callService(
      request,
      function (result) {
        callback(result.publishers);
      },
      function (message) {
        failedCallback(message);
      },
    );
  }
}
