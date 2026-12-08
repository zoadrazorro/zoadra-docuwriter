// Zoadra Docuwriter — Native macOS Touch ID Biometric Gate
// Uses Apple's LocalAuthentication framework with biometrics-only policy:
//   - .deviceOwnerAuthenticationWithBiometrics (strictly fingerprint, no password fallback)
//   - localizedFallbackTitle = "" (hides password fallback button)
//   - touchIDAuthenticationAllowableReuseDuration = 0 (requires a fresh touch every commit)
//
// Usage:
//   touchid-auth --check
//   touchid-auth --reason "Sign commit for My Novel"

import Foundation
import LocalAuthentication

func emit(_ obj: [String: Any], exitCode: Int32) -> Never {
  if let data = try? JSONSerialization.data(withJSONObject: obj, options: []),
     let str = String(data: data, encoding: .utf8) {
    print(str)
  }
  exit(exitCode)
}

func biometryLabel(_ type: LABiometryType) -> String {
  switch type {
  case .touchID: return "touchID"
  case .faceID: return "faceID"
  case .opticID: return "opticID"
  default: return "none"
  }
}

let args = CommandLine.arguments
let checkOnly = args.contains("--check")
let allowPasscode = args.contains("--allow-passcode")
var reason = "Confirm physical author presence to sign this manuscript commit"
if let idx = args.firstIndex(of: "--reason"), idx + 1 < args.count {
  reason = args[idx + 1]
}

let policy: LAPolicy = allowPasscode ? .deviceOwnerAuthentication : .deviceOwnerAuthenticationWithBiometrics
let ctx = LAContext()
if !allowPasscode {
  ctx.localizedFallbackTitle = ""
}
ctx.localizedCancelTitle = "Cancel Commit"
ctx.touchIDAuthenticationAllowableReuseDuration = 0

var authError: NSError?
let canEval = ctx.canEvaluatePolicy(policy, error: &authError)

if checkOnly {
  if canEval {
    emit([
      "available": true,
      "biometry": biometryLabel(ctx.biometryType),
    ], exitCode: 0)
  } else {
    emit([
      "available": false,
      "biometry": biometryLabel(ctx.biometryType),
      "error": authError?.localizedDescription ?? "Biometric authentication unavailable",
    ], exitCode: 0)
  }
}

guard canEval else {
  emit([
    "ok": false,
    "biometry": biometryLabel(ctx.biometryType),
    "error": authError?.localizedDescription ?? "Touch ID is not available or not enrolled on this Mac.",
  ], exitCode: 1)
}

let sem = DispatchSemaphore(value: 0)
var success = false
var failureMsg = ""

ctx.evaluatePolicy(policy, localizedReason: reason) { ok, err in
  success = ok
  if let err = err {
    failureMsg = err.localizedDescription
  }
  sem.signal()
}

let waitResult = sem.wait(timeout: .now() + .seconds(60))
if waitResult == .timedOut {
  ctx.invalidate()
  emit([
    "ok": false,
    "error": "Touch ID prompt timed out after 60 seconds.",
  ], exitCode: 1)
}

if success {
  emit([
    "ok": true,
    "biometry": biometryLabel(ctx.biometryType),
    "method": allowPasscode ? "passcode" : "touchID",
  ], exitCode: 0)
} else {
  emit([
    "ok": false,
    "biometry": biometryLabel(ctx.biometryType),
    "error": failureMsg.isEmpty ? "Touch ID verification cancelled or failed." : failureMsg,
  ], exitCode: 1)
}
