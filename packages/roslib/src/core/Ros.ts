/**
 * @fileOverview
 * @author Brandon Alexander - baalexander@gmail.com
 */

import type {
  RosbridgeMessage,
  RosbridgeMessageBase,
  RosbridgeSetStatusLevelMessage,
} from "../types/protocol.ts";
import {
  isRosbridgeActionFeedbackMessage,
  isRosbridgeActionResultMessage,
  isRosbridgeCallServiceMessage,
  isRosbridgeCancelActionGoalMessage,
  isRosbridgePublishMessage,
  isRosbridgeSendActionGoalMessage,
  isRosbridgeServiceResponseMessage,
  isRosbridgeStatusMessage,
} from "../types/protocol.ts";

import Topic, { type TopicOptions } from "./Topic.ts";
import Service, { type ServiceOptions } from "./Service.ts";
import Param, { type ParamOptions } from "./Param.ts";
import Action, { type ActionOptions } from "./Action.ts";
import TFClient, { type TFClientOptions } from "../tf/TFClient.ts";
import ROS2TFClient, { type ROS2TFClientOptions } from "../tf/ROS2TFClient.ts";
import ActionClient, {
  type ActionClientOptions,
} from "../actionlib/ActionClient.ts";
import SimpleActionServer, {
  type SimpleActionServerOptions,
} from "../actionlib/SimpleActionServer.ts";
import { EventEmitter } from "eventemitter3";
import type { rosapi } from "../types/rosapi.ts";
import type {
  ITransport,
  ITransportFactory,
  TransportEvent,
} from "./transport/Transport.ts";
import { WebSocketTransportFactory } from "./transport/WebSocketTransportFactory.ts";

export interface TypeDefDict {
  [key: string]: string | string[] | TypeDefDict | TypeDefDict[];
}

/**
 * Manages connection to the rosbridge server and all interactions with ROS.
 *
 * Emits the following events:
 *  * 'connection'  - Connected to the rosbridge server.
 *  * 'close' - Disconnected to the rosbridge server.
 *  * 'error' - There was an error with ROS.
 *  * &#60;topicName&#62; - A message came from rosbridge with the given topic name.
 *  * &#60;serviceID&#62; - A service response came from rosbridge with the given ID.
 */
export default class Ros extends EventEmitter<
  {
    connection: [TransportEvent];
    close: [TransportEvent];
    error: [TransportEvent];
    // Any dynamically-named event should correspond to a rosbridge protocol message
  } & Record<string, [RosbridgeMessage]>
> {
  // private write, public read via getter method
  #isConnected: boolean;

  private transport?: ITransport;
  private transportFactory: ITransportFactory;

  constructor({
    url,
    transportFactory = WebSocketTransportFactory,
  }: {
    /**
     * The rosbridge server URL. Can be specified later with `connect`.
     * If specified, then will immediately try to connect to the server.
     */
    url?: string;
    /**
     * The factory to use to create a transport.
     * Defaults to a WebSocket transport factory.
     */
    transportFactory?: ITransportFactory;
  } = {}) {
    super();

    this.#isConnected = false;
    this.transportFactory = transportFactory;

    if (url) {
      this.connect(url).catch(console.error);
    }
  }

  public get isConnected(): boolean {
    return this.#isConnected;
  }

  public async connect(url: string): Promise<void> {
    if (this.transport && !this.transport.isClosed()) {
      return; // Already connected
    }

    const transport = await this.transportFactory(url);
    this.transport = transport;

    transport.on("open", (event: TransportEvent) => {
      this.#isConnected = true;
      this.emit("connection", event);
    });

    transport.on("close", (event: TransportEvent) => {
      this.#isConnected = false;
      this.emit("close", event);
    });

    transport.on("error", (event: TransportEvent) => {
      this.emit("error", event);
    });

    transport.on("message", (message: RosbridgeMessage) => {
      this.handleMessage(message);
    });
  }

  public close() {
    this.transport?.close();
  }

  private handleMessage(message: RosbridgeMessageBase) {
    if (isRosbridgePublishMessage(message)) {
      this.emit(message.topic, message);
    } else if (isRosbridgeServiceResponseMessage(message)) {
      if (message.id) {
        this.emit(message.id, message);
      } else {
        console.error("Received service response without ID");
      }
    } else if (isRosbridgeCallServiceMessage(message)) {
      this.emit(message.service, message);
    } else if (isRosbridgeSendActionGoalMessage(message)) {
      this.emit(message.action, message);
    } else if (isRosbridgeCancelActionGoalMessage(message)) {
      this.emit(message.id, message);
    } else if (isRosbridgeActionFeedbackMessage(message)) {
      this.emit(message.id, message);
    } else if (isRosbridgeActionResultMessage(message)) {
      this.emit(message.id, message);
    } else if (isRosbridgeStatusMessage(message)) {
      if (message.id) {
        this.emit(`status:${message.id}`, message);
      } else {
        this.emit("status", message);
      }
    }
  }

  /**
   * Send an authorization request to the server.
   *
   * @param mac - MAC (hash) string given by the trusted source.
   * @param client - IP of the client.
   * @param dest - IP of the destination.
   * @param rand - Random string given by the trusted source.
   * @param t - Time of the authorization request.
   * @param level - User level as a string given by the client.
   * @param end - End time of the client's session.
   */
  public authenticate(
    mac: string,
    client: string,
    dest: string,
    rand: string,
    t: number,
    level: string,
    end: number,
  ) {
    // send the request
    this.callOnConnection({
      op: "auth",
      mac: mac,
      client: client,
      dest: dest,
      rand: rand,
      t: t,
      level: level,
      end: end,
    });
  }

  /**
   * Sends the message to the transport.
   * If not connected, queues the message to send once reconnected.
   */
  public callOnConnection(message: RosbridgeMessage) {
    if (this.isConnected) {
      this.transport?.send(message);
    } else {
      this.once("connection", () => {
        this.transport?.send(message);
      });
    }
  }

  /**
   * Send a set_level request to the server.
   *
   * @param level - Status level (none, error, warning, info).
   * @param [id] - Operation ID to change status level on.
   */
  public setStatusLevel(
    level: RosbridgeSetStatusLevelMessage["level"],
    id?: string,
  ) {
    const levelMsg: RosbridgeSetStatusLevelMessage = {
      op: "set_level",
      level,
      id,
    };
    this.callOnConnection(levelMsg);
  }

  /**
   * Call a rosapi service and return its response.
   *
   * @param name - The name of the rosapi service, like `rosapi/topics`.
   * @param serviceType - The type of the rosapi service, like `rosapi/Topics`.
   * @param request - The service request to send.
   */
  private callRosapiServiceAsync<TResponse>(
    name: string,
    serviceType: string,
    request: unknown,
  ): Promise<TResponse> {
    const client = new Service<unknown, TResponse>({
      ros: this,
      name,
      serviceType,
    });
    return client.callServiceAsync(request);
  }

  /**
   * Retrieve a list of action servers in ROS as an array of string.
   * Returns a Promise that is rejected if the `rosapi/action_servers` service call fails.
   */
  public async getActionServersAsync(): Promise<string[]> {
    const result =
      await this.callRosapiServiceAsync<rosapi.GetActionServersResponse>(
        "rosapi/action_servers",
        "rosapi/GetActionServers",
        {} satisfies rosapi.GetActionServersRequest,
      );
    return result.action_servers;
  }

  /**
   * Retrieve a list of action servers in ROS as an array of string.
   * @see getActionServersAsync
   *
   * @param callback - Function with the following params:
   * @param [failedCallback] - The callback function when the service call failed with params:
   */
  public getActionServers(
    callback: (actionservers: string[]) => void,
    failedCallback: (error: string) => void = console.error,
  ) {
    this.getActionServersAsync().then(callback, failedCallback);
  }

  /**
   * Retrieve a list of topics in ROS as an array.
   * Returns a Promise that is rejected if the `rosapi/topics` service call fails.
   */
  public async getTopicsAsync(): Promise<rosapi.TopicsResponse> {
    return this.callRosapiServiceAsync<rosapi.TopicsResponse>(
      "rosapi/topics",
      "rosapi/Topics",
      {} satisfies rosapi.TopicsRequest,
    );
  }

  /**
   * Retrieve a list of topics in ROS as an array.
   * @see getTopicsAsync
   *
   * @param callback - Function with the following params:
   * @param [failedCallback] - The callback function when the service call failed with params:
   */
  public getTopics(
    callback: (result: rosapi.TopicsResponse) => void,
    failedCallback: (error: string) => void = console.error,
  ) {
    this.getTopicsAsync().then(callback, failedCallback);
  }

  /**
   * Retrieve a list of topics in ROS as an array of a specific type.
   * Returns a Promise that is rejected if the `rosapi/topics_for_type` service call fails.
   *
   * @param topicType - The topic type to find.
   */
  public async getTopicsForTypeAsync(topicType: string): Promise<string[]> {
    const result =
      await this.callRosapiServiceAsync<rosapi.TopicsForTypeResponse>(
        "rosapi/topics_for_type",
        "rosapi/TopicsForType",
        { type: topicType } satisfies rosapi.TopicsForTypeRequest,
      );
    return result.topics;
  }

  /**
   * Retrieve a list of topics in ROS as an array of a specific type.
   * @see getTopicsForTypeAsync
   *
   * @param topicType - The topic type to find.
   * @param callback - Function with the following params:
   * @param [failedCallback] - The callback function when the service call failed with params:
   */
  public getTopicsForType(
    topicType: string,
    callback: (topics: string[]) => void,
    failedCallback: (error: string) => void = console.error,
  ) {
    this.getTopicsForTypeAsync(topicType).then(callback, failedCallback);
  }

  /**
   * Retrieve a list of active service names in ROS.
   * Returns a Promise that is rejected if the `rosapi/services` service call fails.
   */
  public async getServicesAsync(): Promise<string[]> {
    const result = await this.callRosapiServiceAsync<rosapi.ServicesResponse>(
      "rosapi/services",
      "rosapi/Services",
      {} satisfies rosapi.ServicesRequest,
    );
    return result.services;
  }

  /**
   * Retrieve a list of active service names in ROS.
   * @see getServicesAsync
   *
   * @param callback - Function with the following params:
   * @param [failedCallback] - The callback function when the service call failed with params:
   */
  public getServices(
    callback: (services: string[]) => void,
    failedCallback: (error: string) => void = console.error,
  ) {
    this.getServicesAsync().then(callback, failedCallback);
  }

  /**
   * Retrieve a list of services in ROS as an array as specific type.
   * Returns a Promise that is rejected if the `rosapi/services_for_type` service call fails.
   *
   * @param serviceType - The service type to find.
   */
  public async getServicesForTypeAsync(serviceType: string): Promise<string[]> {
    const result =
      await this.callRosapiServiceAsync<rosapi.ServicesForTypeResponse>(
        "rosapi/services_for_type",
        "rosapi/ServicesForType",
        {
          type: serviceType,
        } satisfies rosapi.ServicesForTypeRequest,
      );
    return result.services;
  }

  /**
   * Retrieve a list of services in ROS as an array as specific type.
   * @see getServicesForTypeAsync
   *
   * @param serviceType - The service type to find.
   * @param callback - Function with the following params:
   * @param [failedCallback] - The callback function when the service call failed with params:
   */
  public getServicesForType(
    serviceType: string,
    callback: (services: string[]) => void,
    failedCallback: (error: string) => void = console.error,
  ) {
    this.getServicesForTypeAsync(serviceType).then(callback, failedCallback);
  }

  /**
   * Retrieve the details of a ROS service request.
   * Returns a Promise that is rejected if the `rosapi/service_request_details` service call fails.
   *
   * @param type - The type of the service.
   */
  public async getServiceRequestDetailsAsync(
    type: string,
  ): Promise<rosapi.ServiceRequestDetailsResponse> {
    return this.callRosapiServiceAsync<rosapi.ServiceRequestDetailsResponse>(
      "rosapi/service_request_details",
      "rosapi/ServiceRequestDetails",
      {
        type,
      } satisfies rosapi.ServiceRequestDetailsRequest,
    );
  }

  /**
   * Retrieve the details of a ROS service request.
   * @see getServiceRequestDetailsAsync
   *
   * @param type - The type of the service.
   * @param callback - Function with the following params:
   * @param [failedCallback] - The callback function when the service call failed with params:
   */
  public getServiceRequestDetails(
    type: string,
    callback: (result: rosapi.ServiceRequestDetailsResponse) => void,
    failedCallback: (error: string) => void = console.error,
  ) {
    this.getServiceRequestDetailsAsync(type).then(callback, failedCallback);
  }

  /**
   * Retrieve the details of a ROS service response.
   * Returns a Promise that is rejected if the `rosapi/service_response_details` service call fails.
   *
   * @param type - The type of the service.
   */
  public async getServiceResponseDetailsAsync(
    type: string,
  ): Promise<rosapi.ServiceResponseDetailsResponse> {
    return this.callRosapiServiceAsync<rosapi.ServiceResponseDetailsResponse>(
      "rosapi/service_response_details",
      "rosapi/ServiceResponseDetails",
      {
        type,
      } satisfies rosapi.ServiceResponseDetailsRequest,
    );
  }

  /**
   * Retrieve the details of a ROS service response.
   * @see getServiceResponseDetailsAsync
   *
   * @param type - The type of the service.
   * @param callback - Function with the following params:
   * @param [failedCallback] - The callback function when the service call failed with params:
   */
  public getServiceResponseDetails(
    type: string,
    callback: (result: rosapi.ServiceResponseDetailsResponse) => void,
    failedCallback: (error: string) => void = console.error,
  ) {
    this.getServiceResponseDetailsAsync(type).then(callback, failedCallback);
  }

  /**
   * Retrieve a list of active node names in ROS.
   * Returns a Promise that is rejected if the `rosapi/nodes` service call fails.
   */
  public async getNodesAsync(): Promise<string[]> {
    const result = await this.callRosapiServiceAsync<rosapi.NodesResponse>(
      "rosapi/nodes",
      "rosapi/Nodes",
      {} satisfies rosapi.NodesRequest,
    );
    return result.nodes;
  }

  /**
   * Retrieve a list of active node names in ROS.
   * @see getNodesAsync
   *
   * @param callback - Function with the following params:
   * @param [failedCallback] - The callback function when the service call failed with params:
   */
  public getNodes(
    callback: (result: string[]) => void,
    failedCallback: (error: string) => void = console.error,
  ) {
    this.getNodesAsync().then(callback, failedCallback);
  }

  /**
   * Retrieve a list of subscribed topics, publishing topics and services of a specific node.
   * Returns a Promise that is rejected if the `rosapi/node_details` service call fails.
   *
   * @param node - Name of the node.
   */
  public async getNodeDetailsAsync(
    node: string,
  ): Promise<rosapi.NodeDetailsResponse> {
    return this.callRosapiServiceAsync<rosapi.NodeDetailsResponse>(
      "rosapi/node_details",
      "rosapi/NodeDetails",
      { node } satisfies rosapi.NodeDetailsRequest,
    );
  }

  /**
   * Retrieve a list of subscribed topics, publishing topics and services of a specific node.
   * @see getNodeDetailsAsync
   *
   * @param node - Name of the node.
   * @param callback - Function with the following params:
   * @param [failedCallback] - The callback function when the service call failed with params:
   */
  public getNodeDetails(
    node: string,
    callback: (result: rosapi.NodeDetailsResponse) => void,
    failedCallback: (error: string) => void = console.error,
  ) {
    this.getNodeDetailsAsync(node).then(callback, failedCallback);
  }

  /**
   * Retrieve a list of parameter names from the ROS Parameter Server.
   * Returns a Promise that is rejected if the `rosapi/get_param_names` service call fails.
   */
  public async getParamsAsync(): Promise<string[]> {
    const result =
      await this.callRosapiServiceAsync<rosapi.GetParamNamesResponse>(
        "rosapi/get_param_names",
        "rosapi/GetParamNames",
        {} satisfies rosapi.GetParamNamesRequest,
      );
    return result.names;
  }

  /**
   * Retrieve a list of parameter names from the ROS Parameter Server.
   * @see getParamsAsync
   *
   * @param callback - Function with the following params:
   * @param [failedCallback] - The callback function when the service call failed with params:
   */
  public getParams(
    callback: (names: string[]) => void,
    failedCallback: (error: string) => void = console.error,
  ) {
    this.getParamsAsync().then(callback, failedCallback);
  }

  /**
   * Retrieve the type of a ROS topic.
   * Returns a Promise that is rejected if the `rosapi/topic_type` service call fails.
   *
   * @param topic - Name of the topic.
   */
  public async getTopicTypeAsync(topic: string): Promise<string> {
    const result = await this.callRosapiServiceAsync<rosapi.TopicTypeResponse>(
      "rosapi/topic_type",
      "rosapi/TopicType",
      { topic } satisfies rosapi.TopicTypeRequest,
    );
    return result.type;
  }

  /**
   * Retrieve the type of a ROS topic.
   * @see getTopicTypeAsync
   *
   * @param topic - Name of the topic.
   * @param callback - Function with the following params:
   * @param [failedCallback] - The callback function when the service call failed with params:
   */
  public getTopicType(
    topic: string,
    callback: (type: string) => void,
    failedCallback: (error: string) => void = console.error,
  ) {
    this.getTopicTypeAsync(topic).then(callback, failedCallback);
  }

  /**
   * Retrieve the type of a ROS service.
   * Returns a Promise that is rejected if the `rosapi/service_type` service call fails.
   *
   * @param service - Name of the service.
   */
  public async getServiceTypeAsync(service: string): Promise<string> {
    const result =
      await this.callRosapiServiceAsync<rosapi.ServiceTypeResponse>(
        "rosapi/service_type",
        "rosapi/ServiceType",
        { service } satisfies rosapi.ServiceTypeRequest,
      );
    return result.type;
  }

  /**
   * Retrieve the type of a ROS service.
   * @see getServiceTypeAsync
   *
   * @param service - Name of the service.
   * @param callback - Function with the following params:
   * @param [failedCallback] - The callback function when the service call failed with params:
   */
  public getServiceType(
    service: string,
    callback: (type: string) => void,
    failedCallback: (error: string) => void = console.error,
  ) {
    this.getServiceTypeAsync(service).then(callback, failedCallback);
  }

  /**
   * Retrieve the details of a ROS message.
   * Returns a Promise that is rejected if the `rosapi/message_details` service call fails.
   *
   * @param message - The name of the message type.
   */
  public async getMessageDetailsAsync(
    message: string,
  ): Promise<rosapi.TypeDef[]> {
    const result =
      await this.callRosapiServiceAsync<rosapi.MessageDetailsResponse>(
        "rosapi/message_details",
        "rosapi/MessageDetails",
        { type: message } satisfies rosapi.MessageDetailsRequest,
      );
    return result.typedefs;
  }

  /**
   * Retrieve the details of a ROS message.
   * @see getMessageDetailsAsync
   *
   * @param message - The name of the message type.
   * @param callback - Function with the following params:
   * @param [failedCallback] - The callback function when the service call failed with params:
   */
  public getMessageDetails(
    message: string,
    callback: (typedefs: rosapi.TypeDef[]) => void,
    failedCallback: (error: string) => void = console.error,
  ) {
    this.getMessageDetailsAsync(message).then(callback, failedCallback);
  }
  /**
   * Decode a typedef array into a dictionary like `rosmsg show foo/bar`.
   *
   * @param defs - Array of type_def dictionary.
   */
  public decodeTypeDefs(defs: rosapi.TypeDef[]) {
    const decodeTypeDefsRec = (
      theType: rosapi.TypeDef,
      hints: rosapi.TypeDef[],
    ) => {
      // calls itself recursively to resolve type definition using hints.
      const typeDefDict: TypeDefDict = {};
      for (let i = 0; i < theType.fieldnames.length; i++) {
        const arrayLen = theType.fieldarraylen[i];
        const fieldName = theType.fieldnames[i];
        const fieldType = theType.fieldtypes[i];
        if (fieldName === undefined || fieldType === undefined) {
          throw new Error(
            "Received mismatched type definition vector lengths!",
          );
        }
        if (!fieldType.includes("/")) {
          // check the fieldType includes '/' or not
          if (arrayLen === -1) {
            typeDefDict[fieldName] = fieldType;
          } else {
            typeDefDict[fieldName] = [fieldType];
          }
        } else {
          // lookup the name
          let sub: rosapi.TypeDef | undefined = undefined;
          for (const hint of hints) {
            if (hint.type === fieldType) {
              sub = hint;
              break;
            }
          }
          if (sub) {
            const subResult = decodeTypeDefsRec(sub, hints);
            if (arrayLen === -1) {
              typeDefDict[fieldName] = subResult; // add this decoding result to dictionary
            } else {
              typeDefDict[fieldName] = [subResult];
            }
          } else {
            this.emit("error", `Cannot find ${fieldType} in decodeTypeDefs`);
          }
        }
      }
      return typeDefDict;
    };

    if (defs[0]) {
      return decodeTypeDefsRec(defs[0], defs);
    } else {
      return {};
    }
  }

  /**
   * Retrieve a list of topics and their associated type definitions.
   * Returns a Promise that is rejected if the `rosapi/topics_and_raw_types` service call fails.
   */
  public async getTopicsAndRawTypesAsync(): Promise<rosapi.TopicsAndRawTypesResponse> {
    return this.callRosapiServiceAsync<rosapi.TopicsAndRawTypesResponse>(
      "rosapi/topics_and_raw_types",
      "rosapi/TopicsAndRawTypes",
      {} satisfies rosapi.TopicsAndRawTypesRequest,
    );
  }

  /**
   * @callback getTopicsAndRawTypesCallback
   * @param {Object} result - The result object with the following params:
   * @param {string[]} result.topics - Array of topic names.
   * @param {string[]} result.types - Array of message type names.
   * @param {string[]} result.typedefs_full_text - Array of full definitions of message types, similar to `gendeps --cat`.
   */
  /**
   * @callback getTopicsAndRawTypesFailedCallback
   * @param {string} error - The error message reported by ROS.
   */
  /**
   * Retrieve a list of topics and their associated type definitions.
   * @see getTopicsAndRawTypesAsync
   *
   * @param callback - Function with the following params:
   * @param [failedCallback] - The callback function when the service call failed with params:
   */
  public getTopicsAndRawTypes(
    callback: (result: rosapi.TopicsAndRawTypesResponse) => void,
    failedCallback: (error: string) => void = console.error,
  ) {
    this.getTopicsAndRawTypesAsync().then(callback, failedCallback);
  }

  public Topic<T>(options: TopicOptions) {
    return new Topic<T>({ ros: this, ...options });
  }

  public Param<T>(options: ParamOptions) {
    return new Param<T>({ ros: this, ...options });
  }

  public Service<TRequest, TResponse>(options: ServiceOptions) {
    return new Service<TRequest, TResponse>({ ros: this, ...options });
  }

  public Action<TGoal, TFeedback, TResult>(options: ActionOptions) {
    return new Action<TGoal, TFeedback, TResult>({ ros: this, ...options });
  }

  public TFClient(options: TFClientOptions) {
    return new TFClient({ ros: this, ...options });
  }

  public ROS2TFClient(options: ROS2TFClientOptions) {
    return new ROS2TFClient({ ros: this, ...options });
  }

  public ActionClient<TGoal, TFeedback, TResult>(options: ActionClientOptions) {
    return new ActionClient<TGoal, TFeedback, TResult>({
      ros: this,
      ...options,
    });
  }

  public SimpleActionServer<TGoal, TFeedback, TResult>(
    options: SimpleActionServerOptions,
  ) {
    return new SimpleActionServer<TGoal, TFeedback, TResult>({
      ros: this,
      ...options,
    });
  }
}
