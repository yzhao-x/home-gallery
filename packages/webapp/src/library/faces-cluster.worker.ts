/// <reference lib="webworker" />
import { clusterDescriptors } from './faces'

const worker = self as unknown as DedicatedWorkerGlobalScope

worker.onmessage = (event: MessageEvent<{ descriptors: number[][], threshold?: number }>) => {
  const groups = clusterDescriptors(event.data.descriptors || [], event.data.threshold ?? 0.58)
  worker.postMessage(groups)
}
