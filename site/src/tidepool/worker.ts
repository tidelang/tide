// Tidepool's Web Worker: the background thread each program runs in. It
// passes messages between the page and the interpreter; all of the logic
// is in hosts/browser.ts, where the tests can reach it.
import { WorkerHost, type ToWorker } from "../../../hosts/browser.js";

const host = new WorkerHost((message) => postMessage(message));
addEventListener("message", (event: MessageEvent<ToWorker>) => void host.receive(event.data));
