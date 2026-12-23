import fs from 'fs/promises'
import path from 'path'
import os from 'os'

const MODELS = {
  yunet: {
    file: 'face_detection_yunet_2026may.onnx',
    url: 'https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2026may.onnx',
    min: 10000,
    required: true
  },
  sface: {
    file: 'face_recognition_sface_2021dec.onnx',
    url: 'https://github.com/opencv/opencv_zoo/raw/main/models/face_recognition_sface/face_recognition_sface_2021dec.onnx',
    min: 10000,
    required: true
  },
  nimaAesthetic: {
    file: 'nima_mobilenet_aesthetic.onnx',
    url: 'https://huggingface.co/cromsc/nima-mobilenet-aesthetic/resolve/main/nima_mobilenet_aesthetic.onnx',
    min: 1000000
  },
  nimaTechnical: {
    file: 'nima_mobilenet_technical.onnx',
    url: 'https://huggingface.co/hugglyberry/upscale-and-refine-models/resolve/main/nima-mobilenet-quality.onnx',
    min: 1000000
  },
  faceLandmarker: {
    file: 'face_landmarker.task',
    url: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
    min: 1000000
  }
}

export const modelDir = () => path.join(os.homedir(), '.cache', 'home-gallery', 'models')

const download = async (file, model) => {
  const response = await fetch(model.url)
  if (!response.ok) {
    throw new Error(`下载 ${model.file} 失败：${response.status}`)
  }
  const bytes = Buffer.from(await response.arrayBuffer())
  if (bytes.length < model.min) {
    throw new Error(`下载 ${model.file} 不完整：${bytes.length}`)
  }
  await fs.writeFile(file, bytes)
}

export async function ensureModels() {
  const dir = modelDir()
  await fs.mkdir(dir, { recursive: true })
  const paths = {}
  for (const [name, model] of Object.entries(MODELS)) {
    const file = path.join(dir, model.file)
    const stat = await fs.stat(file).catch(() => null)
    if (!stat || stat.size < model.min) {
      try {
        await download(file, model)
      } catch (err) {
        if (model.required) {
          throw err
        }
        console.error(err)
        continue
      }
    }
    paths[name] = file
  }
  return paths
}
