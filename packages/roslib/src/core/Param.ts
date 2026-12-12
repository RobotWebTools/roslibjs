/**
 * @fileOverview
 * @author Brandon Alexander - baalexander@gmail.com
 */

import type { rosapi } from "../types/rosapi.ts";
import type Ros from "./Ros.ts";
import Service from "./Service.ts";

export interface ParamOptions {
  /**
   * The name of the parameter.
   * For ROS1, this should be the fully qualified name of the parameter, like /robot/max_vel_x.
   * For ROS2, this should be a node name and the parameter name, separated by a colon, like my_node:my_param.
   */
  name: string;
}

/**
 * A ROS parameter.
 */
export default class Param<T = unknown> {
  ros: Ros;
  name: string;
  /**
   * @param options - Param configuration.
   */
  constructor({ ros, name }: ParamOptions & { ros: Ros }) {
    this.ros = ros;
    this.name = name;
  }
  /**
   * Call a rosapi parameter service. Returns a rejected Promise if the call fails
   * or the response reports that the operation was unsuccessful.
   *
   * @param name - The name of the rosapi service, like `rosapi/get_param`.
   * @param serviceType - The type of the rosapi service, like `rosapi/GetParam`.
   * @param request - The service request to send.
   */
  private async callParamServiceAsync<TResponse extends object>(
    name: string,
    serviceType: string,
    request: unknown,
  ): Promise<TResponse> {
    const paramClient = new Service<unknown, TResponse>({
      ros: this.ros,
      name,
      serviceType,
    });
    const result = await paramClient.callServiceAsync(request);
    // Only ROS 2 Jazzy and newer report whether the operation was successful
    if ("successful" in result && !result.successful) {
      throw new Error("reason" in result ? String(result.reason) : "");
    }
    return result;
  }
  /**
   * Fetch the value of the param. Returns the value in the form of a Promise.
   * Returns a rejected Promise if the service call failed or the parameter retrieval was unsuccessful.
   */
  async getAsync(): Promise<T> {
    const result = await this.callParamServiceAsync<rosapi.GetParamResponse>(
      "rosapi/get_param",
      "rosapi/GetParam",
      { name: this.name } satisfies rosapi.GetParamRequest,
    );
    return JSON.parse(result.value) as T;
  }
  /**
   * Fetch the value of the param.
   * @see getAsync
   *
   * @param callback - The callback function.
   * @param [failedCallback] - The callback function when the service call failed or the parameter retrieval was unsuccessful.
   */
  get(
    callback: (value: T) => void,
    failedCallback: (error: string) => void = console.error,
  ) {
    this.getAsync().then(callback, failedCallback);
  }
  /**
   * Set the value of the param in ROS. Returns the service response in the form of a Promise.
   * Returns a rejected Promise if the service call failed or the parameter setting was unsuccessful.
   *
   * @param value - The value to set param to.
   */
  async setAsync(value: T): Promise<rosapi.SetParamResponse> {
    return this.callParamServiceAsync<rosapi.SetParamResponse>(
      "rosapi/set_param",
      "rosapi/SetParam",
      {
        name: this.name,
        value: JSON.stringify(value),
      } satisfies rosapi.SetParamRequest,
    );
  }
  /**
   * Set the value of the param in ROS.
   * @see setAsync
   *
   * @param value - The value to set param to.
   * @param [callback] - The callback function.
   * @param [failedCallback] - The callback function when the service call failed or the parameter setting was unsuccessful.
   */
  set(
    value: T,
    callback?: (message: rosapi.SetParamResponse) => void,
    failedCallback: (error: string) => void = console.error,
  ) {
    this.setAsync(value).then(callback, failedCallback);
  }
  /**
   * Delete this parameter on the ROS server. Returns the service response in the form of a Promise.
   * Returns a rejected Promise if the service call failed or the parameter deletion was unsuccessful.
   */
  async deleteAsync(): Promise<rosapi.DeleteParamResponse> {
    return this.callParamServiceAsync<rosapi.DeleteParamResponse>(
      "rosapi/delete_param",
      "rosapi/DeleteParam",
      { name: this.name } satisfies rosapi.DeleteParamRequest,
    );
  }
  /**
   * Delete this parameter on the ROS server.
   * @see deleteAsync
   *
   * @param callback - The callback function.
   * @param [failedCallback] - The callback function when the service call failed or the parameter deletion was unsuccessful.
   */
  delete(
    callback: (message: rosapi.DeleteParamResponse) => void,
    failedCallback: (error: string) => void = console.error,
  ) {
    this.deleteAsync().then(callback, failedCallback);
  }
}
