import Foundation
import Vision
import AppKit

func loadCG(_ path: String) -> CGImage? {
  guard let image = NSImage(contentsOfFile: path),
        let tiff = image.tiffRepresentation,
        let bitmap = NSBitmapImageRep(data: tiff) else {
    return nil
  }
  return bitmap.cgImage
}

func analyze(_ path: String, ocr: Bool) -> [String: Any] {
  guard let cg = loadCG(path) else {
    return ["error": "load"]
  }
  let handler = VNImageRequestHandler(cgImage: cg, options: [:])
  var scenes: [[String: Any]] = []
  let classify = VNClassifyImageRequest()
  do {
    try handler.perform([classify])
    scenes = (classify.results ?? [])
      .filter { $0.confidence >= 0.12 }
      .prefix(15)
      .map { ["id": $0.identifier, "score": Double($0.confidence)] }
  } catch {
    scenes = []
  }
  var text = ""
  if ocr {
    let request = VNRecognizeTextRequest()
    request.recognitionLanguages = ["zh-Hans", "zh-Hant", "en-US"]
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true
    do {
      try handler.perform([request])
      text = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: " ")
    } catch {
      text = ""
    }
  }
  return ["scenes": scenes, "text": text]
}

while let line = readLine() {
  let parts = line.split(separator: "\t", maxSplits: 1).map(String.init)
  guard let path = parts.first, !path.isEmpty else {
    print("{\"error\":\"path\"}")
    fflush(stdout)
    continue
  }
  let ocr = parts.count > 1 && parts[1] == "ocr"
  let result = analyze(path, ocr: ocr)
  if let data = try? JSONSerialization.data(withJSONObject: result),
     let json = String(data: data, encoding: .utf8) {
    print(json)
  } else {
    print("{\"error\":\"encode\"}")
  }
  fflush(stdout)
}
