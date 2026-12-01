import * as faceapi from '@vladmandic/face-api';

const MODEL_URI = '/models';
let modelLoadPromise = null;

export async function loadFaceModels() {
  if (!modelLoadPromise) {
    modelLoadPromise = Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URI),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URI),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URI),
    ]).catch((err) => {
      modelLoadPromise = null;
      throw err;
    });
  }

  await modelLoadPromise;
}

export async function extractFaceDescriptor(canvas) {
  await loadFaceModels();

  const options = new faceapi.TinyFaceDetectorOptions({
    inputSize: 416,
    scoreThreshold: 0.45,
  });

  const detections = await faceapi
    .detectAllFaces(canvas, options)
    .withFaceLandmarks()
    .withFaceDescriptors();

  if (!detections || detections.length === 0) {
    throw new Error(
      'Wajah tidak terdeteksi dengan jelas. Pastikan wajah menghadap kamera dengan pencahayaan cukup.'
    );
  }

  if (detections.length > 1) {
    throw new Error(
      'Terdeteksi lebih dari satu wajah di kamera. Pastikan hanya satu orang berada di depan kamera.'
    );
  }

  const primary = detections[0];
  const vector = Array.from(primary.descriptor).map((val) => Number(val).toFixed(5));

  return {
    signature: `gapjoten-face-128:${vector.join(',')}`,
    confidence: Math.round((primary.detection?.score || 0) * 100),
  };
}
