import JSZip from 'jszip';

export type SupportedSdkPlatform = 'web' | 'android' | 'ios' | 'flutter' | 'react-native';

export async function buildSdkPackageZip(
  platform: SupportedSdkPlatform,
  version = '2.4.0'
): Promise<{ filename: string; buffer: Buffer }> {
  const zip = new JSZip();

  if (platform === 'web') {
    const root = zip.folder(`incorrupt-faceauth-web-${version}`)!;
    root.file(
      'package.json',
      JSON.stringify(
        {
          name: '@incorrupt/faceauth-web',
          version,
          type: 'module',
          main: './src/index.ts',
          dependencies: {
            '@mediapipe/tasks-vision': '^1.2.3',
          },
        },
        null,
        2
      )
    );
    root.file(
      'src/index.ts',
      `import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';

export type VoiceLanguage = 'en' | 'hi' | 'hinglish';

export interface FaceAuthConfig {
  apiBaseUrl: string;
  apiKey: string;
  licenseKey: string;
  appIdentifier?: string;
  voiceLanguage?: VoiceLanguage;
  deviceFingerprint?: string;
}

// Non-interrupting FIFO speech queue ensuring every prompt completes naturally
export class VoiceGuide {
  private queue: Array<{ text: string; resolve: () => void }> = [];
  private speaking = false;

  constructor(private language: VoiceLanguage = 'en', private enabled = true, private volume = 0.95, private rate = 1.0) {}

  speak(text: string): Promise<void> {
    if (!this.enabled || typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.queue.push({ text: text.trim(), resolve });
      if (!this.speaking) {
        this.drainQueue();
      }
    });
  }

  private drainQueue() {
    const next = this.queue.shift();
    if (!next) {
      this.speaking = false;
      return;
    }
    this.speaking = true;
    const u = new SpeechSynthesisUtterance(next.text);
    u.lang = this.language === 'hi' ? 'hi-IN' : this.language === 'hinglish' ? 'en-IN' : 'en-US';
    u.volume = this.volume;
    u.rate = this.rate;

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      next.resolve();
      setTimeout(() => this.drainQueue(), 120);
    };
    const fallback = setTimeout(finish, Math.max(4000, Math.min(18000, next.text.length * 110)));
    u.onend = () => { clearTimeout(fallback); finish(); };
    u.onerror = () => { clearTimeout(fallback); finish(); };
    window.speechSynthesis.speak(u);
  }

  stop() {
    while (this.queue.length) this.queue.shift()?.resolve();
    this.speaking = false;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  }
}

export class IncorruptFaceAuthWeb {
  private config: FaceAuthConfig;
  private landmarker: FaceLandmarker | null = null;
  public readonly voice: VoiceGuide;

  constructor(config: FaceAuthConfig) {
    this.config = config;
    this.voice = new VoiceGuide(config.voiceLanguage || 'en');
  }

  private baseHeaders(): Record<string, string> {
    const h: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-API-Key': this.config.apiKey,
      'X-License-Key': this.config.licenseKey,
      'X-SDK-Platform': 'web',
    };
    if (this.config.appIdentifier) h['X-App-Identifier'] = this.config.appIdentifier;
    return h;
  }

  async initialize(): Promise<Record<string, unknown>> {
    const res = await fetch(\`\${this.config.apiBaseUrl}/api/v1/sdk/init\`, {
      method: 'POST',
      headers: this.baseHeaders(),
      body: JSON.stringify({
        sdkVersion: '${version}',
        deviceFingerprint: this.config.deviceFingerprint || navigator.userAgent.slice(0, 64),
        platform: 'web',
        appIdentifier: this.config.appIdentifier || window.location.hostname,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.errorCode || 'INIT_FAILED');

    const fileset = await FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm'
    );
    this.landmarker = await FaceLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath:
          'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
        delegate: 'CPU',
      },
      outputFaceBlendshapes: true,
      runningMode: 'VIDEO',
      numFaces: 3,
    });
    return data;
  }

  async startCamera(video: HTMLVideoElement, preferredDeviceId?: string): Promise<MediaStream> {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: preferredDeviceId
        ? { deviceId: { exact: preferredDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
        : { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    video.srcObject = stream;
    await video.play();
    return stream;
  }

  stopCamera(stream: MediaStream | null) {
    stream?.getTracks().forEach((t) => t.stop());
    this.voice.stop();
  }

  async captureLocation(): Promise<{
    latitude?: number;
    longitude?: number;
    accuracyMeters?: number;
    timestampMs?: number;
    permissionStatus: 'granted' | 'denied' | 'unavailable';
  }> {
    if (!navigator.geolocation) return { permissionStatus: 'unavailable' };
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          resolve({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracyMeters: pos.coords.accuracy,
            timestampMs: pos.timestamp,
            permissionStatus: 'granted',
          }),
        (err) => resolve({ permissionStatus: err.code === 1 ? 'denied' : 'unavailable' }),
        { enableHighAccuracy: true, timeout: 8000 }
      );
    });
  }

  async validateLicense(offlineEntitlementToken?: string) {
    const res = await fetch(\`\${this.config.apiBaseUrl}/api/v1/sdk/license/validate\`, {
      method: 'POST',
      headers: this.baseHeaders(),
      body: JSON.stringify({
        platform: 'web',
        appIdentifier: this.config.appIdentifier || window.location.hostname,
        offlineEntitlementToken,
      }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.errorCode || json.message || 'LICENSE_INVALID');
    return json;
  }

  async submitBiometric(endpoint: 'enroll' | 'verify' | 'login' | 'liveness' | 'duplicate-check', payload: Record<string, unknown>) {
    const res = await fetch(\`\${this.config.apiBaseUrl}/api/v1/sdk/face/\${endpoint}\`, {
      method: 'POST',
      headers: this.baseHeaders(),
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.errorCode || json.message || 'AUTH_FAILED');
    return json;
  }

  async deleteTemplate(externalUserId: string) {
    const res = await fetch(\`\${this.config.apiBaseUrl}/api/v1/sdk/face/template/\${encodeURIComponent(externalUserId)}\`, {
      method: 'DELETE',
      headers: this.baseHeaders(),
    });
    return res.json();
  }
}
`
    );
    root.file(
      'sample/App.ts',
      `import { IncorruptFaceAuthWeb } from '../src/index';

export async function runDemo(videoEl: HTMLVideoElement) {
  const sdk = new IncorruptFaceAuthWeb({
    apiBaseUrl: window.location.origin,
    apiKey: 'inc_dev_YOUR_KEY',
    licenseKey: 'INC-FREE-YOUR_LICENSE',
    appIdentifier: window.location.hostname,
    voiceLanguage: 'en',
  });
  const init = await sdk.initialize();
  const stream = await sdk.startCamera(videoEl);
  await sdk.voice.speak('Please look straight at the camera.');
  const gps = await sdk.captureLocation();
  console.log('Initialized policy & GPS:', init, gps);
  sdk.stopCamera(stream);
}
`
    );
    root.file(
      'README.md',
      `# INCORRUPT FaceAuth Web SDK v${version}

- Non-interrupting sequential Voice Guidance queue (EN / HI / Hinglish)
- Single Active Application Binding (\`X-App-Identifier\`) & live \`validateLicense()\` entitlement verification
- Supports 128-dim to 512-dim hybrid normalized embeddings + MediaPipe 478-landmark Face Detection & Layered Liveness
- 1:N Duplicate Face Detection (\`/api/v1/sdk/face/duplicate-check\`)
- Auto GPS verification
`
    );
    return { filename: `incorrupt-faceauth-web-${version}.zip`, buffer: await zip.generateAsync({ type: 'nodebuffer' }) };
  }

  if (platform === 'android') {
    const root = zip.folder(`incorrupt-faceauth-android-${version}`)!;
    root.file(
      'build.gradle.kts',
      `plugins {
  id("com.android.library")
  id("org.jetbrains.kotlin.android")
}
android {
  namespace = "com.incorrupt.faceauth"
  compileSdk = 35
  defaultConfig { minSdk = 24 }
}
dependencies {
  implementation("androidx.camera:camera-camera2:1.4.1")
  implementation("androidx.camera:camera-lifecycle:1.4.1")
  implementation("androidx.camera:camera-view:1.4.1")
  implementation("com.google.mlkit:face-detection:16.1.7")
  implementation("com.google.android.gms:play-services-location:21.3.0")
  implementation("com.squareup.okhttp3:okhttp:4.12.0")
}
`
    );
    root.file(
      'src/main/kotlin/com/incorrupt/faceauth/IncorruptFaceAuth.kt',
      `package com.incorrupt.faceauth

import android.annotation.SuppressLint
import android.content.Context
import android.location.Location
import android.os.Build
import android.speech.tts.TextToSpeech
import com.google.android.gms.location.LocationServices
import com.google.mlkit.vision.face.Face
import com.google.mlkit.vision.face.FaceDetection
import com.google.mlkit.vision.face.FaceDetectorOptions
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import kotlin.math.sqrt

data class FaceAuthConfig(
  val apiBaseUrl: String,
  val apiKey: String,
  val licenseKey: String,
  val appIdentifier: String? = null,
  val certFingerprint: String? = null,
  val voiceLanguage: String = "en",
  val sdkVersion: String = "${version}"
)

enum class FaceAuthErrorCode {
  INVALID_API_KEY, API_KEY_REVOKED, LICENSE_EXPIRED, LICENSE_REVOKED,
  APPLICATION_ALREADY_BOUND, APPLICATION_BINDING_MISMATCH, APPLICATION_NOT_AUTHORIZED,
  DUPLICATE_FACE_DETECTED, NO_FACE_DETECTED, MULTI_FACE_DETECTED, LOW_LIGHT, POOR_CAMERA_QUALITY,
  PHOTO_SPOOF_SUSPECTED, SCREEN_REPLAY_SUSPECTED, VIDEO_REPLAY_SUSPECTED,
  ACTIVE_CHALLENGE_FAILED, GPS_PERMISSION_DENIED, GPS_MOCK_LOCATION_DETECTED,
  GPS_OUTSIDE_GEOFENCE, FACE_MISMATCH, CONSENT_REQUIRED
}

class IncorruptFaceAuth(
  private val context: Context,
  private val config: FaceAuthConfig
) : TextToSpeech.OnInitListener {
  private val http = OkHttpClient()
  private var tts: TextToSpeech? = TextToSpeech(context, this)
  private var ttsReady = false

  private val detector = FaceDetection.getClient(
    FaceDetectorOptions.Builder()
      .setPerformanceMode(FaceDetectorOptions.PERFORMANCE_MODE_ACCURATE)
      .setLandmarkMode(FaceDetectorOptions.LANDMARK_MODE_ALL)
      .setContourMode(FaceDetectorOptions.CONTOUR_MODE_ALL)
      .setClassificationMode(FaceDetectorOptions.CLASSIFICATION_MODE_ALL)
      .enableTracking()
      .build()
  )

  override fun onInit(status: Int) {
    if (status == TextToSpeech.SUCCESS) {
      val locale = when (config.voiceLanguage) {
        "hi" -> Locale("hi", "IN")
        "hinglish" -> Locale("en", "IN")
        else -> Locale.US
      }
      tts?.language = locale
      ttsReady = true
    }
  }

  // Uses QUEUE_ADD so sequential guidance prompts never interrupt mid-sentence
  fun speakGuidance(text: String) {
    if (ttsReady && text.isNotBlank()) {
      tts?.speak(text, TextToSpeech.QUEUE_ADD, null, "incorrupt_\${System.currentTimeMillis()}")
    }
  }

  fun stopGuidance() {
    tts?.stop()
  }

  fun initialize(): JSONObject {
    val body = JSONObject().apply {
      put("sdkVersion", config.sdkVersion)
      put("platform", "android")
      put("appIdentifier", config.appIdentifier ?: context.packageName)
      put("osVersion", Build.VERSION.RELEASE ?: "unknown")
      put("deviceFingerprint", "\${Build.MANUFACTURER}-\${Build.MODEL}")
    }
    return request("POST", "/api/v1/sdk/init", body)
  }

  fun extractNormalizedEmbedding(face: Face): List<Double> {
    val box = face.boundingBox
    val w = box.width().coerceAtLeast(1).toDouble()
    val h = box.height().coerceAtLeast(1).toDouble()
    val raw = mutableListOf<Double>()
    for (lm in face.allLandmarks) {
      raw.add((lm.position.x - box.left) / w)
      raw.add((lm.position.y - box.top) / h)
    }
    for (contour in face.allContours) {
      for (pt in contour.points) {
        raw.add((pt.x - box.left) / w)
        raw.add((pt.y - box.top) / h)
      }
    }
    raw.add((face.headEulerAngleY / 45.0).toDouble())
    raw.add((face.headEulerAngleX / 45.0).toDouble())
    raw.add((face.headEulerAngleZ / 45.0).toDouble())
    while (raw.size < 128) raw.add(0.0)
    val clipped = raw.take(256)
    val norm = sqrt(clipped.sumOf { it * it }).coerceAtLeast(1e-6)
    return clipped.map { it / norm }
  }

  fun isMockLocation(location: Location): Boolean {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) location.isMock else @Suppress("DEPRECATION") location.isFromMockProvider
  }

  @SuppressLint("MissingPermission")
  fun fetchLocation(onResult: (JSONObject?) -> Unit) {
    LocationServices.getFusedLocationProviderClient(context).lastLocation
      .addOnSuccessListener { loc ->
        if (loc == null) onResult(JSONObject().apply { put("permissionStatus", "unavailable") })
        else onResult(JSONObject().apply {
          put("latitude", loc.latitude)
          put("longitude", loc.longitude)
          put("accuracyMeters", loc.accuracy.toDouble())
          put("timestampMs", loc.time)
          put("isMockProvider", isMockLocation(loc))
          put("permissionStatus", "granted")
        })
      }
      .addOnFailureListener {
        onResult(JSONObject().apply { put("permissionStatus", "denied") })
      }
  }

  fun checkDuplicate(embedding: List<Double>, externalUserId: String? = null, scope: String = "all"): JSONObject {
    val payload = JSONObject().apply {
      put("embedding", JSONArray(embedding))
      if (!externalUserId.isNullOrBlank()) put("externalUserId", externalUserId)
      put("scope", scope)
    }
    return request("POST", "/api/v1/sdk/face/duplicate-check", payload)
  }

  fun checkLiveness(liveness: JSONObject, quality: JSONObject): JSONObject {
    val payload = JSONObject().apply {
      put("liveness", liveness)
      put("quality", quality)
    }
    return request("POST", "/api/v1/sdk/face/liveness", payload)
  }

  fun enrollFace(externalUserId: String, consentAccepted: Boolean, embedding: List<Double>, quality: JSONObject, liveness: JSONObject, gps: JSONObject?): JSONObject {
    val payload = JSONObject().apply {
      put("externalUserId", externalUserId)
      put("consentAccepted", consentAccepted)
      put("embedding", JSONArray(embedding))
      put("quality", quality)
      put("liveness", liveness)
      if (gps != null) put("gps", gps)
    }
    return request("POST", "/api/v1/sdk/face/enroll", payload)
  }

  fun verifyFace(externalUserId: String, embedding: List<Double>, quality: JSONObject, liveness: JSONObject, gps: JSONObject?): JSONObject {
    val payload = JSONObject().apply {
      put("externalUserId", externalUserId)
      put("embedding", JSONArray(embedding))
      put("quality", quality)
      put("liveness", liveness)
      if (gps != null) put("gps", gps)
    }
    val res = request("POST", "/api/v1/sdk/face/verify", payload)
    if (res.optBoolean("verified", false)) {
      speakGuidance("Congratulations! Face verification successful.")
    } else {
      speakGuidance("Face verification failed. " + res.optString("errorCode", "Please try again"))
    }
    return res
  }

  fun deleteTemplate(externalUserId: String): JSONObject {
    return request("DELETE", "/api/v1/sdk/face/template/\$externalUserId", null)
  }

  fun shutdown() {
    tts?.stop()
    tts?.shutdown()
    detector.close()
  }

  private fun request(method: String, path: String, json: JSONObject?): JSONObject {
    val builder = Request.Builder()
      .url("\${config.apiBaseUrl}\$path")
      .addHeader("X-API-Key", config.apiKey)
      .addHeader("X-License-Key", config.licenseKey)
      .addHeader("X-SDK-Platform", "android")
      .addHeader("X-App-Identifier", config.appIdentifier ?: context.packageName)
    if (!config.certFingerprint.isNullOrBlank()) {
      builder.addHeader("X-App-Cert-Fingerprint", config.certFingerprint)
    }
    val req = when (method) {
      "DELETE" -> builder.delete().build()
      else -> builder.post((json?.toString() ?: "{}").toRequestBody("application/json".toMediaType())).build()
    }
    http.newCall(req).execute().use { resp ->
      return JSONObject(resp.body?.string() ?: "{}")
    }
  }
}
`
    );
    root.file(
      'sample/MainActivity.kt',
      `package com.incorrupt.faceauth.sample\n\nimport android.os.Bundle\nimport androidx.appcompat.app.AppCompatActivity\nimport com.incorrupt.faceauth.*\nimport kotlin.concurrent.thread\n\nclass MainActivity : AppCompatActivity() {\n  private lateinit var sdk: IncorruptFaceAuth\n  override fun onCreate(savedInstanceState: Bundle?) {\n    super.onCreate(savedInstanceState)\n    sdk = IncorruptFaceAuth(this, FaceAuthConfig("https://YOUR_API_HOST", "inc_dev_KEY", "INC-FREE-LICENSE", packageName))\n    thread { val initResp = sdk.initialize(); println(initResp.toString()) }\n  }\n  override fun onDestroy() { super.onDestroy(); sdk.shutdown() }\n}\n`
    );
    root.file(
      'README.md',
      `# INCORRUPT FaceAuth Android SDK v${version}

Requires Android Gradle dependencies in \`build.gradle.kts\` (\`camera-camera2\`, \`mlkit:face-detection\`, \`play-services-location\`, \`okhttp\`). Uses \`TextToSpeech.QUEUE_ADD\` for uninterrupted multilingual prompts and sends \`X-App-Identifier\` / \`X-App-Cert-Fingerprint\` headers for single-bound application enforcement.
`
    );
    return { filename: `incorrupt-faceauth-android-${version}.zip`, buffer: await zip.generateAsync({ type: 'nodebuffer' }) };
  }

  if (platform === 'ios') {
    const root = zip.folder(`incorrupt-faceauth-ios-${version}`)!;
    root.file(
      'Package.swift',
      `// swift-tools-version: 5.9\nimport PackageDescription\nlet package = Package(\n  name: "IncorruptFaceAuth",\n  platforms: [.iOS(.v15)],\n  products: [.library(name: "IncorruptFaceAuth", targets: ["IncorruptFaceAuth"])],\n  targets: [.target(name: "IncorruptFaceAuth")]\n)\n`
    );
    root.file(
      'Sources/IncorruptFaceAuth/IncorruptFaceAuth.swift',
      `import Foundation
import AVFoundation
import Vision
import CoreLocation

public struct FaceAuthConfig {
  public let apiBaseURL: URL
  public let apiKey: String
  public let licenseKey: String
  public let appIdentifier: String
  public let voiceLanguage: String
  public let sdkVersion: String = "${version}"
  public init(apiBaseURL: URL, apiKey: String, licenseKey: String, appIdentifier: String = Bundle.main.bundleIdentifier ?? "", voiceLanguage: String = "en") {
    self.apiBaseURL = apiBaseURL; self.apiKey = apiKey; self.licenseKey = licenseKey; self.appIdentifier = appIdentifier; self.voiceLanguage = voiceLanguage
  }
}

public final class IncorruptFaceAuthClient: NSObject {
  private let config: FaceAuthConfig
  private let session = URLSession(configuration: .ephemeral)
  private let synthesizer = AVSpeechSynthesizer()

  public init(config: FaceAuthConfig) {
    self.config = config
  }

  // AVSpeechSynthesizer naturally queues utterances sequentially when not cancelled
  public func speakGuidance(_ text: String) {
    guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
    let utterance = AVSpeechUtterance(string: text)
    let langCode = config.voiceLanguage == "hi" ? "hi-IN" : (config.voiceLanguage == "hinglish" ? "en-IN" : "en-US")
    utterance.voice = AVSpeechSynthesisVoice(language: langCode)
    synthesizer.speak(utterance)
  }

  public func stopGuidance() {
    synthesizer.stopSpeaking(at: .immediate)
  }

  public func initialize() async throws -> [String: Any] {
    return try await request(method: "POST", path: "/api/v1/sdk/init", body: [
      "sdkVersion": config.sdkVersion,
      "platform": "ios",
      "appIdentifier": config.appIdentifier,
      "deviceFingerprint": UUID().uuidString
    ])
  }

  public func extractNormalizedEmbedding(from observation: VNFaceObservation) -> [Double] {
    var vec: [Double] = []
    if let landmarks = observation.landmarks?.allPoints {
      for pt in landmarks.normalizedPoints {
        vec.append(Double(pt.x))
        vec.append(Double(pt.y))
      }
    }
    while vec.count < 128 { vec.append(0.0) }
    let clipped = Array(vec.prefix(256))
    let norm = max(1e-6, sqrt(clipped.reduce(0) { $0 + $1 * $1 }))
    return clipped.map { $0 / norm }
  }

  public func checkDuplicate(embedding: [Double], externalUserId: String? = nil, scope: String = "all") async throws -> [String: Any] {
    var payload: [String: Any] = ["embedding": embedding, "scope": scope]
    if let externalUserId { payload["externalUserId"] = externalUserId }
    return try await request(method: "POST", path: "/api/v1/sdk/face/duplicate-check", body: payload)
  }

  public func checkLiveness(liveness: [String: Any], quality: [String: Any]) async throws -> [String: Any] {
    return try await request(method: "POST", path: "/api/v1/sdk/face/liveness", body: ["liveness": liveness, "quality": quality])
  }

  public func enroll(externalUserId: String, consentAccepted: Bool, embedding: [Double], quality: [String: Any], liveness: [String: Any], gps: [String: Any]?) async throws -> [String: Any] {
    var payload: [String: Any] = [
      "externalUserId": externalUserId,
      "consentAccepted": consentAccepted,
      "embedding": embedding,
      "quality": quality,
      "liveness": liveness
    ]
    if let gps { payload["gps"] = gps }
    return try await request(method: "POST", path: "/api/v1/sdk/face/enroll", body: payload)
  }

  public func verify(externalUserId: String, embedding: [Double], quality: [String: Any], liveness: [String: Any], gps: [String: Any]?) async throws -> [String: Any] {
    var payload: [String: Any] = [
      "externalUserId": externalUserId,
      "embedding": embedding,
      "quality": quality,
      "liveness": liveness
    ]
    if let gps { payload["gps"] = gps }
    let res = try await request(method: "POST", path: "/api/v1/sdk/face/verify", body: payload)
    if (res["verified"] as? Bool) == true {
      speakGuidance("Congratulations! Face verification successful.")
    } else {
      speakGuidance("Face verification failed.")
    }
    return res
  }

  public func deleteTemplate(externalUserId: String) async throws -> [String: Any] {
    return try await request(method: "DELETE", path: "/api/v1/sdk/face/template/\\(externalUserId)", body: nil)
  }

  private func request(method: String, path: String, body: [String: Any]?) async throws -> [String: Any] {
    var req = URLRequest(url: config.apiBaseURL.appendingPathComponent(path))
    req.httpMethod = method
    req.setValue("application/json", forHTTPHeaderField: "Content-Type")
    req.setValue(config.apiKey, forHTTPHeaderField: "X-API-Key")
    req.setValue(config.licenseKey, forHTTPHeaderField: "X-License-Key")
    req.setValue("ios", forHTTPHeaderField: "X-SDK-Platform")
    if !config.appIdentifier.isEmpty {
      req.setValue(config.appIdentifier, forHTTPHeaderField: "X-App-Identifier")
    }
    if let body { req.httpBody = try JSONSerialization.data(withJSONObject: body) }
    let (data, _) = try await session.data(for: req)
    return (try JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
  }
}
`
    );
    root.file(
      'sample/SampleViewController.swift',
      `import UIKit\nimport IncorruptFaceAuth\n\nfinal class SampleViewController: UIViewController {\n  override func viewDidLoad() {\n    super.viewDidLoad()\n    let client = IncorruptFaceAuthClient(config: FaceAuthConfig(apiBaseURL: URL(string: "https://YOUR_API_HOST")!, apiKey: "inc_dev_KEY", licenseKey: "INC-FREE-LICENSE", voiceLanguage: "en"))\n    Task { _ = try? await client.initialize() }\n  }\n}\n`
    );
    root.file(
      'README.md',
      `# INCORRUPT FaceAuth iOS SDK v${version}

Uses Apple \`AVFoundation\`, \`Vision\`, \`AVSpeechSynthesizer\` (sequential queued guidance), and \`CoreLocation\`. Declare \`NSCameraUsageDescription\` and \`NSLocationWhenInUseUsageDescription\` in \`Info.plist\`.
`
    );
    return { filename: `incorrupt-faceauth-ios-${version}.zip`, buffer: await zip.generateAsync({ type: 'nodebuffer' }) };
  }

  if (platform === 'flutter') {
    const root = zip.folder(`incorrupt-faceauth-flutter-${version}`)!;
    root.file(
      'pubspec.yaml',
      `name: incorrupt_faceauth\ndescription: Official INCORRUPT FaceAuth Flutter Plugin with native Android CameraX and iOS Vision bridges, queued Voice Guidance, single-app binding, and 1:N duplicate face detection.\nversion: ${version}\nenvironment:\n  sdk: ">=3.2.0 <4.0.0"\n  flutter: ">=3.16.0"\nflutter:\n  plugin:\n    platforms:\n      android:\n        package: com.incorrupt.faceauth.flutter\n        pluginClass: IncorruptFaceAuthPlugin\n      ios:\n        pluginClass: IncorruptFaceAuthPlugin\n`
    );
    root.file(
      'lib/incorrupt_faceauth.dart',
      `import 'package:flutter/services.dart';

class IncorruptFaceAuth {
  static const MethodChannel _channel = MethodChannel('com.incorrupt.faceauth/methods');
  static const EventChannel _events = EventChannel('com.incorrupt.faceauth/events');

  Stream<dynamic> get guidanceEvents => _events.receiveBroadcastStream();

  Future<Map<dynamic, dynamic>> initialize({
    required String apiBaseUrl,
    required String apiKey,
    required String licenseKey,
    String? appIdentifier,
    String voiceLanguage = 'en',
  }) async {
    return await _channel.invokeMethod('initialize', {
      'apiBaseUrl': apiBaseUrl,
      'apiKey': apiKey,
      'licenseKey': licenseKey,
      'appIdentifier': appIdentifier,
      'voiceLanguage': voiceLanguage,
      'sdkVersion': '${version}',
    });
  }

  Future<Map<dynamic, dynamic>> checkDuplicate({
    required List<double> embedding,
    String? externalUserId,
    String scope = 'all',
  }) async {
    return await _channel.invokeMethod('checkDuplicate', {
      'embedding': embedding,
      'externalUserId': externalUserId,
      'scope': scope,
    });
  }

  Future<Map<dynamic, dynamic>> enroll({
    required String externalUserId,
    required bool consentAccepted,
    String voiceLanguage = 'en',
    String livenessMode = 'layered',
    List<String> requiredChallenges = const ['look_straight', 'turn_left', 'turn_right', 'blink', 'return_center'],
    bool includeGps = true,
  }) async {
    return await _channel.invokeMethod('enroll', {
      'externalUserId': externalUserId,
      'consentAccepted': consentAccepted,
      'voiceLanguage': voiceLanguage,
      'livenessMode': livenessMode,
      'requiredChallenges': requiredChallenges,
      'includeGps': includeGps,
    });
  }

  Future<Map<dynamic, dynamic>> verify({
    required String externalUserId,
    String voiceLanguage = 'en',
    String livenessMode = 'layered',
    List<String> requiredChallenges = const ['look_straight', 'turn_left', 'turn_right', 'blink', 'return_center'],
    bool includeGps = true,
  }) async {
    return await _channel.invokeMethod('verify', {
      'externalUserId': externalUserId,
      'voiceLanguage': voiceLanguage,
      'livenessMode': livenessMode,
      'requiredChallenges': requiredChallenges,
      'includeGps': includeGps,
    });
  }

  Future<Map<dynamic, dynamic>> deleteTemplate(String externalUserId) async {
    return await _channel.invokeMethod('deleteTemplate', {'externalUserId': externalUserId});
  }
}
`
    );
    root.file(
      'example/main.dart',
      `import 'package:incorrupt_faceauth/incorrupt_faceauth.dart';\n\nFuture<void> runFaceAuthDemo() async {\n  final sdk = IncorruptFaceAuth();\n  await sdk.initialize(apiBaseUrl: 'https://YOUR_API_HOST', apiKey: 'inc_dev_KEY', licenseKey: 'INC-FREE-LICENSE', appIdentifier: 'com.company.app', voiceLanguage: 'hinglish');\n  final result = await sdk.verify(externalUserId: 'emp_101', voiceLanguage: 'hinglish', livenessMode: 'layered', includeGps: true);\n  print(result);\n}\n`
    );
    root.file(
      'README.md',
      `# INCORRUPT FaceAuth Flutter SDK v${version}

Typed MethodChannel & EventChannel interface bridging native Android (\`IncorruptFaceAuth.kt\`) and iOS (\`IncorruptFaceAuth.swift\`) biometric modules. Native platform runner configuration is required when building Android/iOS binaries.
`
    );
    return { filename: `incorrupt-faceauth-flutter-${version}.zip`, buffer: await zip.generateAsync({ type: 'nodebuffer' }) };
  }

  // react-native
  const root = zip.folder(`incorrupt-faceauth-react-native-${version}`)!;
  root.file(
    'package.json',
    JSON.stringify(
      {
        name: '@incorrupt/react-native-faceauth',
        version,
        main: './src/index.ts',
        peerDependencies: { react: '*', 'react-native': '*' },
      },
      null,
      2
    )
  );
  root.file(
    'src/index.ts',
    `import { NativeModules, Platform } from 'react-native';

const { IncorruptFaceAuthModule } = NativeModules;

export interface FaceAuthInitOptions {
  apiBaseUrl: string;
  apiKey: string;
  licenseKey: string;
  appIdentifier?: string;
  voiceLanguage?: 'en' | 'hi' | 'hinglish';
}

export const IncorruptFaceAuth = {
  initialize(options: FaceAuthInitOptions): Promise<Record<string, unknown>> {
    if (!IncorruptFaceAuthModule) {
      return Promise.reject(new Error(\`Native IncorruptFaceAuthModule missing on \${Platform.OS}\`));
    }
    return IncorruptFaceAuthModule.initialize({ ...options, sdkVersion: '${version}' });
  },
  checkDuplicate(params: { embedding: number[]; externalUserId?: string; scope?: 'all' | 'same_client' | 'cross_client' }) {
    return IncorruptFaceAuthModule.checkDuplicate(params);
  },
  enroll(params: { externalUserId: string; consentAccepted: boolean; voiceLanguage?: string; livenessMode?: string; requiredChallenges?: string[]; includeGps?: boolean }) {
    return IncorruptFaceAuthModule.enroll(params);
  },
  verify(params: { externalUserId: string; voiceLanguage?: string; livenessMode?: string; requiredChallenges?: string[]; includeGps?: boolean }) {
    return IncorruptFaceAuthModule.verify(params);
  },
  deleteTemplate(externalUserId: string) {
    return IncorruptFaceAuthModule.deleteTemplate(externalUserId);
  },
};
`
  );
  root.file(
    'example/App.tsx',
    `import { IncorruptFaceAuth } from '../src/index';\n\nexport async function verifyEmployee() {\n  await IncorruptFaceAuth.initialize({\n    apiBaseUrl: 'https://YOUR_API_HOST',\n    apiKey: 'inc_dev_KEY',\n    licenseKey: 'INC-FREE-LICENSE',\n    appIdentifier: 'com.company.app',\n    voiceLanguage: 'en',\n  });\n  return IncorruptFaceAuth.verify({ externalUserId: 'emp_101', voiceLanguage: 'en', livenessMode: 'layered', includeGps: true });\n}\n`
  );
  root.file(
    'README.md',
    `# INCORRUPT FaceAuth React Native SDK v${version}

Supports native Android & iOS biometric pipelines with queued Voice Guidance, Single Active Application Binding, 1:N Duplicate Face Detection, and GPS geofencing. Native module linking is required in Xcode / Gradle projects.
`
  );
  return {
    filename: `incorrupt-faceauth-react-native-${version}.zip`,
    buffer: await zip.generateAsync({ type: 'nodebuffer' }),
  };
}
